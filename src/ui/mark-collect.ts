// 브라우저 글 선택 → 쪽마다 글자 표시(3단계 과제 16). 개체 층이 자기 쪽 요소와 지금 값(GestureCtx)을 여기 등록하고(registerMarkPage),
// 글 골라 칠하기(mark-select.ts)와 표시 막대(MarkBar)가 선택 범위를 넘기면 쪽마다:
//  1) 그 쪽 글자층(.textLayer)과 겹치는 범위만 잘라(그 쪽 글자층 밖의 시작·끝은 글자층 처음·끝으로)
//  2) 글자층 안의 글 마디(Text)마다 겹친 부분의 화면 사각형(Range.getClientRects)을 모은다 — 요소 상자(선택 보조 칸 endOfContent 등)는
//     넣지 않는다. 공백뿐인 조각은 뺀다
//  3) 조각마다 보이는 글 각을 단다(과제 16 수정 1회차 I1 — glyphAngle: 글자층의 data-main-rotation + span 의 --rotate, 설치본
//     pdfjs-dist 6.5.438 TextLayer 가 남기는 값). 기운 글(90 의 배수가 아님)은 글자 상자 높이도 단다(span 높이 × span 변환의 세로 배율)
//  4) 개체 층 기준 px 로 옮겨 marksFromPages(글 방향 틀에서 같은 각·같은 줄 합침·쪽 공간 변환·0.5 단위 미만 버림)에 넘긴다.
// 쪽이 그려지지 않았으면(content-visibility 로 건너뛴 쪽의 글자층이 없음) 그 쪽은 빠진다 — 선택이 그 쪽을 지날 수 없다.
import type { PageId } from "../core/doc-state.ts";
import type { GlyphRect } from "../core/mark-geometry.ts";
import type { MarkObject, MarkStyle } from "../core/objects.ts";
import type { GestureCtx } from "./object-gesture.ts";
import { marksFromPages, type PageRects } from "./mark-tool.ts";

interface Entry {
  readonly host: HTMLElement;
  readonly ctx: () => GestureCtx | null;
}

const pages = new Set<Entry>();

/** 쪽 요소와 지금 값을 등록한다. 돌려준 함수로 뗀다 */
export function registerMarkPage(host: HTMLElement, ctx: () => GestureCtx | null): () => void {
  const e: Entry = { host, ctx };
  pages.add(e);
  return () => void pages.delete(e);
}

/** 그 요소를 품은 등록된 쪽(없으면 null) */
export function markPageOf(node: Node | null): { host: HTMLElement; ctx: GestureCtx } | null {
  for (const e of pages) {
    const ctx = e.ctx();
    if (ctx !== null && node !== null && e.host.contains(node)) return { host: e.host, ctx };
  }
  return null;
}

/** 범위가 한 쪽의 글자층 안에만 있으면 그 쪽(표시 막대 — 한 쪽 선택일 때만 뜬다) */
export function singleMarkPage(range: Range): { host: HTMLElement; ctx: GestureCtx } | null {
  const a = markPageOf(range.startContainer), b = markPageOf(range.endContainer);
  if (a === null || b === null || a.host !== b.host) return null;
  const layer = a.host.querySelector(".textLayer");
  return layer !== null && layer.contains(range.startContainer) && layer.contains(range.endContainer) ? a : null;
}

/** "30deg"·"-15.5deg" → 도(없거나 읽지 못하면 0) */
export function parseDeg(v: string): number {
  const m = /^\s*(-?[\d.]+(?:e-?\d+)?)deg\s*$/i.exec(v);
  const n = m === null ? 0 : Number(m[1]);
  return Number.isFinite(n) ? n : 0;
}

/** 글자층 span 의 보이는 각(화면 시계 방향, 도) = 글자층의 쪽 그리는 회전 + span 의 --rotate */
export function glyphAngle(mainRotation: string | null, spanRotate: string): number {
  return (Number(mainRotation ?? "0") || 0) + parseDeg(spanRotate);
}

/** CSS transform 행렬 "matrix(a, b, c, d, e, f)" 의 세로 배율 √(c²+d²)(없으면 1) */
export function matrixYScale(transform: string): number {
  const m = /^matrix\(([^)]+)\)$/.exec(transform.trim());
  if (m === null) return 1;
  const v = m[1]!.split(",").map(Number);
  const k = Math.hypot(v[2] ?? 0, v[3] ?? 1);
  return Number.isFinite(k) && k > 0 ? k : 1;
}

/** 범위 중 그 글자층 안의 글 마디 조각의 화면 사각형(client px)과 보이는 글 각 */
function textRects(range: Range, layer: Element): GlyphRect[] {
  const doc = layer.ownerDocument;
  const main = layer.getAttribute("data-main-rotation");
  const walker = doc.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  const out: GlyphRect[] = [];
  for (let n = walker.nextNode(); n !== null; n = walker.nextNode()) {
    if (!range.intersectsNode(n)) continue;
    const text = n as Text;
    const piece = doc.createRange();
    piece.selectNodeContents(text);
    if (range.compareBoundaryPoints(Range.START_TO_START, piece) > 0) piece.setStart(range.startContainer, range.startOffset);
    if (range.compareBoundaryPoints(Range.END_TO_END, piece) < 0) piece.setEnd(range.endContainer, range.endOffset);
    if (piece.collapsed || piece.toString().trim() === "") continue;
    const span = text.parentElement;
    const angle = glyphAngle(main, span?.style.getPropertyValue("--rotate") ?? "");
    // 기운 글만: 글자 상자 높이(span 의 CSS 높이 × span 변환의 세로 배율 — rotate·scaleX 뒤의 scale(min-font-size-inv))
    const glyphHeight = angle % 90 === 0 || span === null ? undefined : span.offsetHeight * matrixYScale(doc.defaultView?.getComputedStyle(span).transform ?? "");
    // 새 객체로 담는다 — DOMRect 의 height 는 쓰기 가능한 접근자라 덧붙이면 사각형이 바뀐다(브라우저 확인에서 찾음)
    for (const r of piece.getClientRects()) out.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, angle, glyphHeight });
  }
  return out;
}

/** 선택 범위 → 쪽마다 글자 표시 하나(문서 차례) */
export function collectMarks(range: Range, style: MarkStyle, color: string): { page: PageId; obj: MarkObject }[] {
  const found: PageRects[] = [];
  let order: readonly PageId[] = [];
  for (const e of pages) {
    const ctx = e.ctx();
    const layer = e.host.querySelector(".textLayer");
    if (ctx === null || layer === null || !range.intersectsNode(layer)) continue;
    order = ctx.host.store.getState().doc?.history.present.order ?? order;
    const origin = ctx.layer.getBoundingClientRect();
    const rects: GlyphRect[] = textRects(range, layer).map((r) => ({
      ...r, left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top,
    }));
    found.push({ page: ctx.page, rects, geometry: ctx.geometry, scale: ctx.scale });
  }
  return marksFromPages(found, order, style, color);
}

/** 지금 선택(접혔거나 없으면 null) */
export function currentRange(): Range | null {
  const sel = window.getSelection();
  return sel === null || sel.isCollapsed || sel.rangeCount === 0 ? null : sel.getRangeAt(0);
}
