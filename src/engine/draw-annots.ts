// 글자 표시(형광펜·밑줄·취소선)·메모 주석 써넣기(3단계 과제 8, 스펙 5.1·5.2). 쪽 내용이 아니라 그 쪽의 /Annots 에 더한다.
// 모든 주석은 모양 스트림(/AP /N)을 직접 그려 넣어 뷰어마다 같게 보이게 한다(뷰어가 스스로 만드는 모양에 기대지 않는다).
//  - /QuadPoints 순서는 개체 모양(core/objects.ts MarkObject)과 같다: 사각 영역마다 왼쪽 위·오른쪽 위·왼쪽 아래·오른쪽 아래(PDF 규격 글의
//    "반시계"가 아니라 Acrobat·PDF.js·poppler 가 실제로 쓰는 차례). 모양 경로는 UL → UR → LR → LL 로 돌아 닫는다(저장 차례대로 이으면
//    나비 모양이 된다). 그래서 /QuadPoints 를 읽는 뷰어의 고르기·검색과 우리 그림이 같은 사각형이다.
//  - 형광펜은 곱하기 섞기(/BM /Multiply)로 글자를 가리지 않고, 섞기를 모르는 뷰어를 위해 /ca HIGHLIGHT_ALPHA(덧붙임 A1 S4).
//  - 좌표는 쪽 공간 + 보이는 영역 원점(box[0], box[1]). 모양 스트림의 /BBox = /Rect, /Matrix 없음 → 모양 좌표 = 쪽 사용자 공간.
//  - 글쓴이(/T)는 넣지 않는다(개인정보). 날짜(/M)는 주입한 now(결정성 — 같은 입력 → 같은 바이트), 이름(/NM)은 modifypdf-{개체 번호}
//    (그 쪽에서 겹치면 -2, -3 …). 사전 /CA 는 형광펜 HIGHLIGHT_ALPHA, 나머지 1(모양을 다시 만드는 뷰어용).
//  - 암호 문서: 문자열(/Contents·/NM·/M)과 모양 스트림은 저장 때 문자열 암호화(encrypt-strings.ts)·pdf-lib 스트림 암호화가 맡는다.
//  - /Annots 는 늘 새 배열(기존 항목 + 새 주석 참조)로 바꿔 단다 — 여러 쪽이 나눠 쓰는 배열·간접 배열 객체를 고치지 않는다.
import { PDFArray, PDFDict, PDFHexString, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import type { Box, Point } from "../core/coords.ts";
import { BAR_AT, HIGHLIGHT_ALPHA, barOf } from "../core/mark-shape.ts";
import { NOTE_ICON_SIZE } from "../core/objects.ts";
import type { Color, MarkObject, MarkStyle, NoteObject, ObjectId } from "../core/objects.ts";
import { colorOps, fmt, rgbOf, round4 } from "./content-ops.ts";
import type { AnnotWriter } from "./draw-objects.ts";
import { N } from "./pdf-name.ts";

// 형광펜 불투명도·밑줄·취소선 막대 모양은 화면 덧그리기 층과 함께 쓴다(core/mark-shape.ts — 3단계 과제 12 에서 옮김)
export { HIGHLIGHT_ALPHA };
/** 메모: Print(4) | NoZoom(8) | NoRotate(16) */
export const NOTE_FLAGS = 28;
/** 글자 표시: Print */
export const MARK_FLAGS = 4;

/** 모양 스트림 안 그래픽 상태 이름(설계 결정 11 — 주석 모양 안은 MPAg) */
const GS = "MPAg0";
const SUBTYPE: Readonly<Record<MarkStyle, string>> = { highlight: "Highlight", underline: "Underline", strike: "StrikeOut" };
type P = readonly [number, number];
const ptOp = (p: P): string => `${fmt(p[0])} ${fmt(p[1])}`;
/** 닫힌 사각형 채우기: a m b l c l d l h f */
const quadFill = (a: P, b: P, c: P, d: P): string => `${ptOp(a)} m ${ptOp(b)} l ${ptOp(c)} l ${ptOp(d)} l h f`;

interface Quad { readonly UL: P; readonly UR: P; readonly LL: P; readonly LR: P }

/** 사각 영역들(쪽 공간 + offset, 1e-4 반올림 — /QuadPoints 에 적는 값 그대로). 유한하지 않으면 object-unwritable(round4) */
function quadsOf(o: MarkObject, offset: Point): Quad[] {
  const out: Quad[] = [];
  const q = o.quads.map((v, i) => round4(v + (i % 2 === 0 ? offset.x : offset.y)));
  for (let i = 0; i + 8 <= q.length; i += 8) {
    const p = (k: number): P => [q[i + k]!, q[i + k + 1]!];
    out.push({ UL: p(0), UR: p(2), LL: p(4), LR: p(6) });
  }
  return out;
}

/** 사각 영역 넓이(UL → UR → LR → LL 다각형, 신발끈 공식의 절댓값) */
function quadArea(q: Quad): number {
  const pts = [q.UL, q.UR, q.LR, q.LL];
  let a = 0;
  for (let i = 0; i < 4; i++) {
    const p = pts[i]!, n = pts[(i + 1) % 4]!;
    a += p[0] * n[1] - n[0] * p[1];
  }
  return Math.abs(a) / 2;
}

/**
 * 그릴 것이 있는 사각 영역만(수정 1회차 M2): 형광펜은 넓이가 0 인 사각, 밑줄·취소선은 막대를 정할 수 없는 사각(위·아래 변 길이가 모두 0)을
 * 뺀다. 높이 0 인 밑줄은 두께 0.5 막대가 보이므로 남는다. 남는 것이 없으면 그 글자 표시는 주석을 쓰지 않는다(createAnnotWriter)
 */
export function drawnQuads(o: MarkObject, offset: Point): Quad[] {
  return quadsOf(o, offset).filter((q) => (o.style === "highlight" ? quadArea(q) > 1e-9 : barOf(q, BAR_AT[o.style]) !== null));
}

/** 점들을 덮는 상자 — 1e-4 격자로 바깥쪽으로 맞춘다(그린 것이 /BBox 에 잘리지 않게) */
function cover(points: readonly P[]): Box {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const lo = (v: number) => Math.floor(v * 1e4 + 1e-6) / 1e4, hi = (v: number) => Math.ceil(v * 1e4 - 1e-6) / 1e4;
  return [lo(Math.min(...xs)), lo(Math.min(...ys)), hi(Math.max(...xs)), hi(Math.max(...ys))];
}

/**
 * 글자 표시의 쪽 PDF 좌표 /Rect(그리는 사각 영역과 막대를 덮는다)와 모양 연산. 그릴 것이 없는 사각은 뺀다(drawnQuads) — 모두 빠지면
 * 연산은 그래픽 상태·색뿐이고 /Rect 는 원래 점들을 덮는 상자(쓰는 쪽은 이 경우 주석을 만들지 않는다)
 */
export function markAppearance(o: MarkObject, offset: Point): { rect: Box; ops: string } {
  const drawn = drawnQuads(o, offset);
  const points: P[] = (drawn.length > 0 ? drawn : quadsOf(o, offset)).flatMap((q) => [q.UL, q.UR, q.LL, q.LR]);
  const parts = [`/${GS} gs`, colorOps(o.color, false)];
  for (const q of drawn) {
    if (o.style === "highlight") {
      parts.push(quadFill(q.UL, q.UR, q.LR, q.LL));
      continue;
    }
    const bar = barOf(q, BAR_AT[o.style]);
    if (bar === null) continue;
    // 막대는 적는 값(1e-4 반올림)으로 덮는다
    points.push(...bar.map((p): P => [round4(p[0]), round4(p[1])]));
    parts.push(quadFill(...bar));
  }
  return { rect: cover(points), ops: parts.join(" ") };
}

/** 메모 쪽지 아이콘(20×20, 왼쪽 아래 원점): 색 바탕 + 검정 테두리 + 글줄 셋 */
export function noteAppearanceOps(color: Color): string {
  return `${colorOps(color, false)} 0.5 0.5 19 19 re f 0 0 0 RG 0.75 w 0.5 0.5 19 19 re S 4 14 m 16 14 l 4 10 m 16 10 l 4 6 m 12 6 l S`;
}

/** 짝 없는 서로게이트를 U+FFFD 로(수정 1회차 M1 — 그대로 적으면 UTF-16BE 글 전체가 깨져 읽힌다). 입력 상태는 바꾸지 않는다.
 *  String.prototype.toWellFormed(ES2024)는 tsconfig lib(ES2023)에 없어 직접 바꾼다 */
export const wellFormed = (s: string): string => s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD");

/** 리터럴 문자열로 적어도 되는 글(인쇄 가능한 ASCII)은 \ ( ) 를 거르고 리터럴로, 그 밖은 UTF-16BE 16진(PDFString.of 는 거르지 않는다) */
function textString(s: string): PDFString | PDFHexString {
  return /^[\x20-\x7e]*$/.test(s) ? PDFString.of(s.replace(/[\\()]/g, (ch) => `\\${ch}`)) : PDFHexString.fromText(wellFormed(s));
}

const colorArray = (c: Color): number[] => rgbOf(c).map(round4);

/** 모양 스트림(Form XObject). 그래픽 상태는 글자 표시만 */
function appearance(c: PDFContext, bbox: Box, ops: string, gs: Readonly<Record<string, string | number>> | null): PDFObject {
  return c.register(c.stream(ops, {
    Type: "XObject", Subtype: "Form", BBox: [...bbox],
    Resources: gs === null ? {} : { ExtGState: { [GS]: { Type: "ExtGState", ...gs } } },
  }));
}

/** 한 쪽에 대해 이 써넣기가 든 것: 새로 단 /Annots 배열과 그 쪽에서 쓰인 /NM 이름(기존 주석 것 + 우리가 단 것) */
interface PageSlot { readonly annots: PDFArray; readonly names: Set<string> }

/** 주석 사전의 /NM 글(직접·간접, 리터럴·16진). 없거나 글이 아니면 null */
function nameOf(c: PDFContext, entry: PDFObject): string | null {
  const d = c.lookup(entry);
  if (!(d instanceof PDFDict)) return null;
  const nm = c.lookup(d.get(N("NM")));
  return nm instanceof PDFString || nm instanceof PDFHexString ? nm.decodeText() : null;
}

/**
 * 그 쪽 /Annots 를 새 배열로 바꿔 달고(한 써넣기에서 두 번째부터는 우리가 단 배열에 더한다) 그 쪽의 /NM 이름들을 모은다.
 * 배열이 아닌 값(망가진 /Annots)은 항목이 없는 것으로 본다
 */
function pageSlot(c: PDFContext, leaf: PDFDict, slots: WeakMap<PDFDict, PageSlot>): PageSlot {
  let slot = slots.get(leaf);
  if (slot === undefined) {
    const old = c.lookup(leaf.get(N("Annots")));
    const items = old instanceof PDFArray ? old.asArray().slice() : [];
    const names = new Set<string>();
    for (const it of items) {
      const n = nameOf(c, it);
      if (n !== null) names.add(n);
    }
    slot = { annots: c.obj(items), names };
    leaf.set(N("Annots"), slot.annots);
    slots.set(leaf, slot);
  }
  return slot;
}

/**
 * /NM 은 그 쪽 주석 가운데 하나만 가리키는 이름이다(ISO 32000 — 수정 1회차 I1). 개체 번호는 세션마다 obj-1 부터 다시 세므로, 저장한 파일을
 * 다시 열어 같은 쪽에 넣으면 겹칠 수 있다 → 겹치면 -2, -3 … 을 붙인다(그 쪽의 기존 이름과 차례로만 정해져 같은 입력 → 같은 이름)
 */
function uniqueName(names: Set<string>, base: string): string {
  let name = base;
  for (let k = 2; names.has(name); k++) name = `${base}-${k}`;
  names.add(name);
  return name;
}

/** 문서마다 이번 다시 쓰기에서 이 앱이 써넣은 주석 사전(5단계 B3 과제 11 — 계획 D18 N8: [찾은 것 지우기]는 이것을 지우지 않고 notes 로 센다) */
const WRITTEN = new WeakMap<PDFDocument, Set<PDFDict>>();

/** 이번 다시 쓰기에서 createAnnotWriter 가 그 문서에 써넣은 주석 사전. 판정은 /NM 접두사가 아니라 이 집합이다(앞서 저장한 파일의 주석은 바탕 주석) */
export function writtenAnnots(pdf: PDFDocument): ReadonlySet<PDFDict> {
  return WRITTEN.get(pdf) ?? new Set();
}

export function createAnnotWriter(pdf: PDFDocument): AnnotWriter {
  const c = pdf.context;
  const slots = new WeakMap<PDFDict, PageSlot>();
  return {
    add(target, id: ObjectId, o: MarkObject | NoteObject, now: Date) {
      const [x0, y0] = target.geometry.box;
      const offset = { x: x0, y: y0 };
      // 그릴 사각이 하나도 없는 글자 표시는 보이지 않는 주석을 남기지 않는다(M2) — 미리보기·저장이 같은 이 함수를 지난다
      if (o.kind === "mark" && drawnQuads(o, offset).length === 0) return false;
      const slot = pageSlot(c, target.leaf, slots);
      const stamp = { C: colorArray(o.color), M: PDFString.fromDate(now), NM: textString(uniqueName(slot.names, `modifypdf-${id}`)), P: target.pageRef };
      let dict: PDFDict;
      if (o.kind === "mark") {
        const { rect, ops } = markAppearance(o, offset);
        const quads = drawnQuads(o, offset).flatMap((q) => [...q.UL, ...q.UR, ...q.LL, ...q.LR]);
        const alpha = o.style === "highlight" ? HIGHLIGHT_ALPHA : 1;
        const gs: Record<string, string | number> = o.style === "highlight" ? { BM: "Multiply", ca: alpha, CA: alpha } : { ca: alpha, CA: alpha };
        // 사전 /CA(M3): 모양을 스스로 다시 만드는 뷰어가 쓴다. PDF.js·poppler 는 /AP 가 있으면 사전 /CA 를 겹쳐 걸지 않는다(실측 — 보고서)
        dict = c.obj({
          Type: "Annot", Subtype: SUBTYPE[o.style], Rect: [...rect], QuadPoints: quads, ...stamp, F: MARK_FLAGS, CA: alpha,
          AP: { N: appearance(c, rect, ops, gs) },
        });
      } else {
        // at = 아이콘의 왼쪽 위 꼭짓점 → /Rect [x, y − 20, x + 20, y]
        const x = round4(o.at.x + x0), y = round4(o.at.y + y0);
        const s = NOTE_ICON_SIZE;
        dict = c.obj({
          Type: "Annot", Subtype: "Text", Rect: [x, round4(y - s), round4(x + s), y], Contents: PDFHexString.fromText(wellFormed(o.text)), ...stamp,
          F: NOTE_FLAGS, CA: 1, Name: "Comment", Open: false, AP: { N: appearance(c, [0, 0, s, s], noteAppearanceOps(o.color), null) },
        });
      }
      WRITTEN.set(pdf, (WRITTEN.get(pdf) ?? new Set()).add(dict)); // N8 — 직접 쓴 메모·글자 표시
      slot.annots.push(c.register(dict));
      return true;
    },
  };
}
