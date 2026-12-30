// 그림 편집 계획(5단계 A 과제 3 — 계획 D3·D13·D14, 개정 1 C2·C3·D13′): 쪽의 그림 편집을 원본 쪽 내용(이은 바이트) 기준 패치로 바꾼다.
// 옮기기·크기·돌림: `Do` 앞에 `\nq\nX cm\n`(갈기면 그 뒤 `F cm\n`), 뒤에 `\nQ` — X = CTM·D·CTM⁻¹, 그러면 새 CTM = F·X·CTM = F·CTM·D(D3).
// 앞 끼움은 줄바꿈으로 시작한다(`cm/Im0 Do` 처럼 공백 없이 붙은 내용 — C3). 끼움은 `Do` 의 첫 피연산자 앞이라 다른 피연산자가 `q` 에 붙지 않는다.
// 갈기: 이름 자리(마지막 피연산자의 원문 바이트)를 `/MPRp<k>` 로 — 앞 끼움과 이름 바꿈은 한 패치(같은 자리 끼움의 차례에 기대지 않는다).
// k 는 그 쪽 /XObject 에 없고 이 계획에서 앞서 주지 않은 가장 작은 수(D13′). delta 없는 갈기는 F 만, F 도 항등이면 이름만 바꾼다.
// 지우기: [첫 피연산자, `Do` 끝) 을 비운다. 숫자는 전체 정밀도(exactMatrixOp — fmt 의 1e-4 반올림을 쓰지 않는다, C2).
// 끝에 패치를 적용한 내용을 같은 걸음(drawSpans)으로 다시 훑어 남은 그리기의 수·이름·차례가 계획과 같은지 본다(C3 — 다르면 거절).
import { PDFName, type PDFContext, type PDFDict } from "@cantoo/pdf-lib";
import type { Matrix } from "../core/coords.ts";
import type { ImageDrawInfo, ImageRefusal } from "../core/image-draw-info.ts";
import type { ImageEdit } from "../core/image-edits.ts";
import { IMAGE_MATRIX_EPS } from "../core/image-edit-limits.ts";
import { conjugate, effectiveMatrix, fitOf, isIdentity } from "../core/image-matrix.ts";
import type { AssetId } from "../core/objects.ts";
import { subdict } from "./build-resource-graph.ts";
import { exact } from "./content-ops.ts";
import { drawSpans, insideBox, type DrawSpan } from "./image-draws.ts";
import { applyPatches, type Patch } from "./line-patch.ts";

/** 계획에 넘기는 쪽: 선반 문서의 문맥, 원본 쪽 내용(이은 바이트), 쪽 자원(상속 포함 — 개정 1 D2′) */
export interface ImagePageSource {
  readonly ctx: PDFContext;
  readonly content: Uint8Array;
  readonly resources: PDFDict | undefined;
}

/** 계획: 원본 바이트 기준 패치, 그 쪽이 더 그리지 않는 원래 이름(D14), 갈기마다 새 이름과 자산(D13) */
export interface ImagePlan {
  readonly patches: readonly Patch[];
  readonly dropNames: readonly string[];
  readonly replacements: readonly { readonly draw: number; readonly name: string; readonly asset: AssetId }[];
}
export type ImagePlanResult = ImagePlan | { readonly refused: ImageRefusal; readonly draw: number };

/** "a b c d e f cm" — 반올림하지 않고 전체 정밀도로, |x| < 1e-12 는 0(C2). 유한하지 않으면 EngineError(object-unwritable — exact) */
export function exactMatrixOp(m: Matrix): string {
  return `${m.map((x) => exact(Math.abs(x) < 1e-12 ? 0 : x)).join(" ")} cm`;
}

const isTranslation = (d: Matrix): boolean =>
  Math.abs(d[0] - 1) <= IMAGE_MATRIX_EPS && Math.abs(d[1]) <= IMAGE_MATRIX_EPS && Math.abs(d[2]) <= IMAGE_MATRIX_EPS && Math.abs(d[3] - 1) <= IMAGE_MATRIX_EPS;

/** 편집 하나의 거절 까닭(D6·D11). 없으면 null. 클립 판정은 delta 가 있을 때만(갈기만이면 맞춤이 원래 사각형의 상자 안이다) */
function refusalOf(draw: ImageDrawInfo | undefined, edit: ImageEdit): ImageRefusal | null {
  if (draw === undefined || draw.draw !== edit.draw || draw.print !== edit.print) return "print";
  if (edit.removed === true) return null;
  if (edit.replacement !== undefined && !draw.abilities.replace) return "replace";
  if (edit.delta === undefined) return null;
  const t = draw.abilities.transform;
  if (t === "none" || (t === "move-only" && !isTranslation(edit.delta))) return "transform";
  if (draw.clip.kind === "rect" && !insideBox(effectiveMatrix(draw.ctm, edit), draw.clip.box)) return "outside-clip";
  return null;
}

const encode = (s: string): Uint8Array => new TextEncoder().encode(s);
function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** 편집 하나의 패치(원본 기준). name = 갈기의 새 이름(갈기가 아니면 null) */
function editPatches(content: Uint8Array, span: DrawSpan, draw: ImageDrawInfo, edit: ImageEdit, name: string | null): Patch[] {
  if (edit.removed === true) return [{ start: span.start, end: span.end, bytes: new Uint8Array(0) }];
  const x = edit.delta !== undefined ? conjugate(edit.delta, draw.ctm) : null;
  const fit = fitOf(draw.ctm, edit); // 편집에 고정한 fitRotation 으로(최종 검토 I1) — 갈기가 아니면 항등
  const f = !isIdentity(fit) ? fit : null;
  const wrap = x !== null || f !== null;
  const head = wrap ? `\nq\n${x !== null ? `${exactMatrixOp(x)}\n` : ""}${f !== null ? `${exactMatrixOp(f)}\n` : ""}` : "";
  const out: Patch[] = [];
  if (name !== null) out.push({ start: span.start, end: span.nameEnd, bytes: concat(encode(head), content.subarray(span.start, span.nameStart), encode(`/${name}`)) });
  else if (wrap) out.push({ start: span.start, end: span.start, bytes: encode(head) });
  if (wrap) out.push({ start: span.end, end: span.end, bytes: encode("\nQ") });
  return out;
}

/** 갈기 이름 짓기: `MPRp<k>` — 쪽 /XObject 에 없고 앞서 준 적 없는 가장 작은 k(0 부터) */
function namer(page: ImagePageSource): () => string {
  const xobjects = subdict(page.ctx, page.resources, "XObject");
  const given = new Set<string>();
  let k = 0;
  return () => {
    while (given.has(`MPRp${k}`) || xobjects?.has(PDFName.of(`MPRp${k}`)) === true) k++;
    const name = `MPRp${k}`;
    given.add(name);
    return name;
  };
}

/** C3: 패치를 적용한 내용을 같은 걸음으로 다시 훑은 그리기 이름들(새 이름은 자원에 없어 세지 않는다). 읽지 못하면 null */
function namesAfter(page: ImagePageSource, after: Uint8Array): string[] | null {
  try {
    return drawSpans(page.ctx, after, page.resources).map((s) => s.name);
  } catch {
    return null; // 문법 오류·q 중첩 초과(끼운 q 가 상한을 넘김) — 계획을 믿을 수 없다
  }
}

/**
 * 쪽의 그림 편집(draw 오름차순·중복 없음 — 부르는 쪽이 꼴을 본다)을 원본 기준 패치로. draws = 같은 쪽 원천의 목록(listImageDraws).
 * 쪽 회전을 받지 않는다 — 갈기 맞춤 F 는 편집의 fitRotation 으로 고정되어(최종 검토 I1) 같은 편집이면 회전과 상관없이 같은 패치다.
 * 거절이면 그 편집의 draw 와 까닭
 */
export function planImageEdits(page: ImagePageSource, draws: readonly ImageDrawInfo[], edits: readonly ImageEdit[]): ImagePlanResult {
  const spans = drawSpans(page.ctx, page.content, page.resources);
  const next = namer(page);
  const patches: Patch[] = [];
  const replacements: { draw: number; name: string; asset: AssetId }[] = [];
  for (const edit of edits) {
    const draw = draws[edit.draw];
    const why = spans.length !== draws.length ? "too-many" : refusalOf(draw, edit); // 목록이 상한에서 잘렸다
    if (why !== null) return { refused: why, draw: edit.draw };
    const name = edit.replacement !== undefined ? next() : null;
    patches.push(...editPatches(page.content, spans[edit.draw]!, draw!, edit, name));
    if (name !== null) replacements.push({ draw: edit.draw, name, asset: edit.replacement!.asset });
  }
  const gone = new Set(edits.filter((e) => e.removed === true || e.replacement !== undefined).map((e) => e.draw));
  const expected = draws.filter((d) => !gone.has(d.draw)).map((d) => d.name);
  const actual = edits.length === 0 ? expected : namesAfter(page, applyPatches(page.content, patches));
  if (actual === null || actual.length !== expected.length || actual.some((n, i) => n !== expected[i])) return { refused: "print", draw: edits[0]!.draw };
  const left = new Set(actual);
  const dropNames = [...new Set(draws.filter((d) => gone.has(d.draw) && !left.has(d.name)).map((d) => d.name))];
  return { patches, dropNames, replacements };
}
