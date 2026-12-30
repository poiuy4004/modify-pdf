// 흉내 굵게(4단계 B 과제 4 — 계획 D7, 검사 F5): 글자 채움에 같은 색 획을 더한다(스펙 5.4). BT 안에서는 q/Q 를 쓸 수 없어 줄 뒤에 원래 획 상태를
// 되적는다. 줄 앞: 획 색(새 색이 있으면 그 색, 없으면 첫 글자 채움과 같은 색) `{w} w 1 j [] 0 d 2 Tr`. 줄 안: 채움 명령 뒤마다 그 채움과 같은 획
// 명령(새 색이 없을 때만), Tf·Tm·BT 뒤마다 그 뒤 글자 크기의 w. 줄 뒤: 끝 글자의 원래 획 색·w·j·d·Tr(원문 그대로).
// 받는 글: 렌더 모드 0, 획 상태를 모두 안다(paint.unknown 이 아님 — 모르면 되적을 수 없다), 획 불투명도 = 채움 불투명도, Type 3 이 아님.
// Type 3 을 받지 않는 까닭(설치본 PDF.js 6.5.438 build/pdf.mjs showType3Text): Type 3 글자는 글리프 절차를 그대로 실행하고 렌더 모드는 "보이지 않음"
// 만 본다 — 2 Tr 이 획을 더하지 않고, 절차가 선을 그리면 우리가 적은 w·j 가 그 선을 바꾼다.
import type { Matrix } from "../core/coords.ts";
import type { LineRefusal } from "../core/line-info.ts";
import type { Glyph, PageRead } from "./line-glyphs.ts";
import type { Patch } from "./line-patch.ts";
import type { ColorSpaceKind } from "./line-resources.ts";
import type { FormatSpan } from "./line-format-span.ts";
import { fmt } from "./content-ops.ts";
import { BOLD_LINE_JOIN, BOLD_STROKE_EM } from "./line-limits.ts";
import { FILL_COLOR_OPS, isPatternFill, restoreStrokeOps, strokeOpsOf } from "./line-fill-color.ts";
import { tokenPatch } from "./line-keep-syntax.ts";
import { writtenSize } from "./line-format-size.ts";
import type { SpanDepths } from "./line-format-depth.ts";

/** 서식이 줄 앞·뒤에 끼울 명령과 줄 안 패치(색·굵게가 저마다 만들고 계획기가 정해진 차례로 잇는다) */
export interface FormatParts { readonly head: string; readonly back: string; readonly inside: readonly Patch[] }

/** 글자 크기(사용자 공간)를 바꾸는 줄 안 명령 — 뒤에 w 를 다시 적는다(BT 는 글자 행렬을 단위 행렬로 되돌린다 — 과제 4 수정 1) */
const SIZE_OPS: ReadonlySet<string> = new Set(["Tf", "Tm", "BT"]);

/** 획 굵기(사용자 공간 — w 의 단위): BOLD_STROKE_EM × |Tf 크기| × √|det(Tm 의 2×2)| */
export function boldWidth(sizeText: number, tm: Matrix): number {
  return BOLD_STROKE_EM * Math.abs(sizeText) * Math.sqrt(Math.abs(tm[0] * tm[3] - tm[1] * tm[2]));
}

/** 글자 크기 — 크기 서식(배율 scale)이 함께 있으면 실제로 쓴 크기(writtenSize 를 다시 읽은 값 — D7·사전 검토 M9) */
export const sizeAfter = (size: number, scale: number | undefined): number => (scale === undefined ? size : writtenSize(size, scale).value);

/** 글자 g 에 적을 획 굵기 원문(fmt — 새 값). 0 으로 반올림되면 null(0 w 는 가장 가는 선이라 글자 크기에 비례하지 않는다) */
export function boldWidthText(read: PageRead, g: Glyph, scale?: number): string | null {
  const show = read.shows[g.show];
  if (show === undefined) return null;
  const text = fmt(boldWidth(sizeAfter(g.state.size, scale), show.tm));
  return Number(text) > 0 ? text : null;
}

/**
 * 찍기 명령이 [from, to) 에서 시작하는 첫 줄 글자를 찾는 함수(없으면 undefined) — 줄 안 명령 뒤에 처음 찍히는 글자. 줄 글자의 찍기 시작 자리는
 * 내용 차례라 늘어나므로 이분 탐색한다(과제 12a 수정 1 — 검토 I2: 블록이 많은 줄에서 명령마다 처음부터 훑지 않는다)
 */
function glyphFinder(read: PageRead, glyphs: readonly Glyph[]): (from: number, to: number) => Glyph | undefined {
  const starts = glyphs.map((g) => read.shows[g.show]!.start);
  return (from, to) => {
    let lo = 0, hi = starts.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (starts[mid]! < from) lo = mid + 1;
      else hi = mid;
    }
    return lo < starts.length && starts[lo]! < to ? glyphs[lo] : undefined;
  };
}

/** 명령 i 마다 뒤에서 처음 오는 「set 의 명령 또는 다시 들어가는 q」의 색인(없으면 ops.length) — 뒤에서 앞으로 한 번 훑는다 */
function nextStops(ops: FormatSpan["ops"], set: ReadonlySet<string>, reentry: ReadonlySet<number>): Int32Array {
  const out = new Int32Array(ops.length);
  let next = ops.length;
  for (let i = ops.length - 1; i >= 0; i--) {
    out[i] = next;
    if (set.has(ops[i]!.op) || reentry.has(i)) next = i;
  }
  return out;
}

/**
 * 줄 글자 찍기마다의 CTM 이 첫 찍기의 CTM 과 닮음(균등 배율·회전·반사)으로만 다른가 — CTMᵢ·CTM₀⁻¹ 의 2×2 가 [a b; −b a] 또는 [a b; b −a]
 * (상대 오차 1e-6). 아니면 사용자 공간의 둥근 펜이 블록마다 다른 타원이 되어 w 하나로 글자 대비 굵기를 맞출 수 없다(과제 12a 수정 1 — 검토 I1).
 * 기울임도 거절한다 — 설치본 PDF.js 는 펜을 글자 공간에서 변환해 같게 그리지만, 다른 렌더러는 확인하지 못했다
 */
function similarCtms(read: PageRead, glyphs: readonly Glyph[]): boolean {
  const [a0, b0, c0, d0] = read.shows[glyphs[0]!.show]!.ctm;
  const det = a0 * d0 - b0 * c0;
  if (det === 0 || !Number.isFinite(det)) return false;
  const inv = [d0 / det, -b0 / det, -c0 / det, a0 / det] as const;
  let last = -1;
  for (const g of glyphs) {
    if (g.show === last) continue;
    last = g.show;
    const [a, b, c, d] = read.shows[g.show]!.ctm;
    // 행 벡터 꼴(x' = a·x + c·y): M = CTMᵢ·CTM₀⁻¹
    const m0 = a * inv[0] + b * inv[2], m1 = a * inv[1] + b * inv[3], m2 = c * inv[0] + d * inv[2], m3 = c * inv[1] + d * inv[3];
    const tol = 1e-6 * Math.max(Math.abs(m0), Math.abs(m1), Math.abs(m2), Math.abs(m3));
    if (tol === 0) return false; // CTMᵢ 가 영 행렬 — 그 글자는 그려지지 않지만 모르는 꼴은 거절한다(과제 12a 수정 2)
    const near = (x: number, y: number) => Math.abs(x - y) <= tol;
    if (!((near(m0, m3) && near(m1, -m2)) || (near(m0, -m3) && near(m1, m2)))) return false;
  }
  return true;
}

/** 받을 수 있는 줄인가(F5). 아니면 까닭 */
function refusalOf(read: PageRead, glyphs: readonly Glyph[], kindOf: (name: string) => ColorSpaceKind): LineRefusal | null {
  if (glyphs.some((g) => g.font.kind === "type3" || g.state.mode !== 0)) return "format-mode";
  if (!similarCtms(read, glyphs)) return "format-mode";
  if (glyphs.some((g) => g.paint.unknown)) return "format-ops";
  if (glyphs.some((g) => g.paint.strokeAlpha !== g.paint.fillAlpha)) return "format-mode";
  if (glyphs.some((g) => isPatternFill(g.state.fill, kindOf))) return "format-color";
  return null;
}

/**
 * 줄 안: 채움 명령 뒤(새 색이 없을 때) 같은 색 획, Tf·Tm·BT 뒤 그 크기의 w. 다음 같은 갈래 명령(또는 다시 들어가는 q) 전에 찍히는 줄 글자가 없으면
 * 적지 않는다. 깊이 −1(형제 블록 사이 — 바깥 상태)의 명령 뒤에는 끼우지 않는다(과제 12a)
 */
function insidePatches(content: Uint8Array, read: PageRead, span: FormatSpan, glyphs: readonly Glyph[], recolor: boolean, scale: number | undefined, depths: SpanDepths): Patch[] | LineRefusal {
  const out: Patch[] = [];
  const ops = span.ops, reentry = new Set(depths.reentries), find = glyphFinder(read, glyphs);
  const stops = new Map([[FILL_COLOR_OPS, nextStops(ops, FILL_COLOR_OPS, reentry)], [SIZE_OPS, nextStops(ops, SIZE_OPS, reentry)]]);
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]!;
    const kind = !recolor && FILL_COLOR_OPS.has(op.op) ? FILL_COLOR_OPS : SIZE_OPS.has(op.op) ? SIZE_OPS : null;
    if (kind === null || depths.after[i]! < 0) continue;
    const stop = stops.get(kind)![i]!;
    const g = find(op.end, stop < ops.length ? ops[stop]!.start : span.end);
    if (g === undefined) continue;
    const text = kind === SIZE_OPS ? boldWidthText(read, g, scale) : strokeOpsOf(g.state.fill);
    if (text === null) return kind === SIZE_OPS ? "format-mode" : "format-color";
    out.push(tokenPatch(content, op.end, op.end, ` ${kind === SIZE_OPS ? `${text} w` : text}`));
  }
  return out;
}

/** 글자 g 앞에 적을 굵게 줄 앞 명령: 획 색(새 색, 아니면 g 의 채움과 같은 색) `{w} w 1 j [] 0 d 2 Tr`. 적을 수 없으면 까닭 */
function headFor(read: PageRead, g: Glyph, rgb: string | null, scale: number | undefined): string | LineRefusal {
  const stroke = rgb !== null ? `${rgb} RG` : strokeOpsOf(g.state.fill);
  if (stroke === null) return "format-color";
  const width = boldWidthText(read, g, scale);
  return width === null ? "format-mode" : `${stroke} ${width} w ${BOLD_LINE_JOIN} j [] 0 d 2 Tr`;
}

/**
 * 굵게의 앞·뒤 명령과 줄 안 패치. rgb 는 색 서식의 새 색 피연산자(없으면 null — 획 색은 채움과 같은 색), scale 은 함께 건 크기 배율. 받을 수 없으면 까닭:
 * Type 3·모드 0 밖·획 불투명도가 채움과 다름·아주 작은 글자(획 굵기가 0 으로 반올림) → format-mode, 획 상태를 모름 → format-ops,
 * 같은 색 획을 만들 수 없는 채움(무늬·cs 만)·원래 획 색을 되적을 수 없음(CS 만) → format-color.
 * 시작 깊이로 다시 들어가는 q(형제 블록 — 과제 12a) 뒤에는 그 블록 첫 줄 글자로 셈한 줄 앞 명령을 다시 적는다. w 는 글자 행렬 배율로만 셈한다 —
 * w 는 사용자 공간 값이라 그리는 때의 CTM 으로 글자 윤곽과 함께 변환된다. 이것이 글자 대비 굵기를 블록마다 같게 두는 것은 블록 CTM 이 서로
 * 닮음 변환으로만 다를 때뿐이라(similarCtms) 아니면 format-mode(과제 12a 수정 1)
 */
export function boldParts(content: Uint8Array, read: PageRead, span: FormatSpan, rgb: string | null, kindOf: (name: string) => ColorSpaceKind, depths: SpanDepths, scale?: number): FormatParts | LineRefusal {
  const glyphs = read.glyphs.slice(span.first, span.last + 1);
  const refusal = refusalOf(read, glyphs, kindOf);
  if (refusal !== null) return refusal;
  const tail = glyphs[glyphs.length - 1]!;
  const head = headFor(read, glyphs[0]!, rgb, scale), strokeBack = restoreStrokeOps(tail.paint.stroke);
  if (head === "format-color" || head === "format-mode") return head;
  if (strokeBack === null) return "format-color"; // 색 서식의 모드 2·6 줄과 같은 까닭(과제 4 수정 1 — 검토 Minor 5)
  const inside = insidePatches(content, read, span, glyphs, rgb !== null, scale, depths);
  if (typeof inside === "string") return inside;
  const find = glyphFinder(read, glyphs);
  for (const i of depths.reentries) {
    const op = span.ops[i]!, g = find(op.end, span.end);
    if (g === undefined) continue; // 범위는 줄 글자로 끝나므로 닿지 않는다
    const again = headFor(read, g, rgb, scale);
    if (again === "format-color" || again === "format-mode") return again;
    inside.push(tokenPatch(content, op.end, op.end, ` ${again}`));
  }
  const p = tail.paint;
  return { head, back: `${strokeBack} ${p.width} w ${p.join} j ${p.dash} d ${tail.state.mode} Tr`, inside };
}
