// 찾기 강조(설계 결정 5): CSS Custom Highlight API. 글자층(text-layer.ts)의 글자 칸 안 글자 노드에 Range 를 만들어
// 전역 레지스트리 CSS.highlights 의 "find"(모든 일치)·"find-current"(현재 일치)에 넣는다. 색은 FindBar.css 의
// ::highlight(find) / ::highlight(find-current) 가 토큰으로 칠한다(글자층 글자는 투명이라 배경색만 보인다).
// 확인한 것: 설치본 TypeScript 7 의 lib.dom.d.ts — `CSS.highlights: HighlightRegistry`(Map<string, Highlight>),
// `new Highlight(...ranges)`(Set<AbstractRange>), `priority`. MDN ::highlight() — 쓸 수 있는 속성은 color·background-color·
// text-decoration·text-shadow·-webkit-text-stroke/fill 뿐이고 2026 Baseline(최신 브라우저 모두).
// 레지스트리는 문서 전체 공용이다. 쪽마다 Range 묶음을 따로 들고(pages) 두 Highlight 에 더하고 뺀다:
//  - 쪽 글자층이 그려지면 applyHighlights 로 그 쪽 것을 다시 건다(앞의 것은 뺀다).
//  - 글자층을 버리면 removeHighlights 로 반드시 뺀다 — Range 가 가리키던 노드가 DOM 에서 떨어지면 Range 가 무너진다.
//  - Range 는 글자층이 있는 쪽(화면에 보이는 쪽 ±1)에만 만든다. 일치가 10,000건이어도 Range 는 그 쪽 것뿐이다.
// 지원하지 않는 브라우저에서도 Range 는 만든다(현재 일치로 스크롤할 사각형이 필요하다). 등록만 하지 않는다.
import type { Match } from "../core/find.ts";
import type { TextLayerHandle } from "./text-layer.ts";

const ALL = "find";
const CURRENT = "find-current";

interface PageRanges {
  all: Range[];
  current: Range | null;
}

const pages = new Map<number, PageRanges>();
let registered: { all: Highlight; current: Highlight } | null = null;

export function highlightsSupported(): boolean {
  return typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight === "function";
}

function highlights(): { all: Highlight; current: Highlight } | null {
  if (!highlightsSupported()) return null;
  if (registered === null || CSS.highlights.get(ALL) !== registered.all) {
    const current = new Highlight();
    current.priority = 1; // 겹치면 현재 일치 색이 이긴다
    registered = { all: new Highlight(), current };
    CSS.highlights.set(ALL, registered.all);
    CSS.highlights.set(CURRENT, registered.current);
  }
  return registered;
}

/** 항목 i 의 글자 노드와 offset 이 맞는지 본다(빈 항목·화면에 붙지 않은 칸·PDF.js 칸 상한 밖은 없다) */
function textNode(handle: TextLayerHandle, item: number, offset: number): Text | null {
  const div = handle.textDivs[item];
  const node = div?.firstChild;
  if (div === undefined || !div.isConnected || !(node instanceof Text)) return null;
  return offset <= node.length ? node : null;
}

function makeRange(handle: TextLayerHandle, m: Match): Range | null {
  const a = textNode(handle, m.start.item, m.start.offset);
  const b = textNode(handle, m.end.item, m.end.offset);
  if (a === null || b === null) return null;
  const range = document.createRange();
  range.setStart(a, m.start.offset);
  range.setEnd(b, m.end.offset);
  return range;
}

/**
 * 쪽 하나의 강조를 다시 건다. matches 는 그 쪽의 일치, currentIndex 는 allMatches 안의 현재 일치 번호(그 쪽에 있을 때만
 * "find-current" 로 칠한다 — 겹쳐 칠하지 않게 "find" 에서는 뺀다).
 */
export function applyHighlights(input: { page: number; handle: TextLayerHandle; matches: readonly Match[]; currentIndex: number | null; allMatches: readonly Match[] }): void {
  const { page, handle, matches, currentIndex, allMatches } = input;
  removeHighlights(page);
  const currentMatch = currentIndex === null ? undefined : allMatches[currentIndex];
  const entry: PageRanges = { all: [], current: null };
  for (const m of matches) {
    const r = makeRange(handle, m);
    if (r === null) continue;
    if (m === currentMatch) entry.current = r;
    else entry.all.push(r);
  }
  pages.set(page, entry);
  const h = highlights();
  if (h === null) return;
  for (const r of entry.all) h.all.add(r);
  if (entry.current !== null) h.current.add(entry.current);
}

/** 쪽 하나의 강조를 뺀다(글자층을 버릴 때·일치가 바뀔 때) */
export function removeHighlights(page: number): void {
  const entry = pages.get(page);
  if (entry === undefined) return;
  pages.delete(page);
  if (registered === null) return;
  for (const r of entry.all) registered.all.delete(r);
  if (entry.current !== null) registered.current.delete(entry.current);
}

/** 모든 강조를 지운다(찾기를 닫을 때·문서를 닫을 때) */
export function clearHighlights(): void {
  pages.clear();
  registered?.all.clear();
  registered?.current.clear();
}

/** 이 쪽의 현재 일치 Range(스크롤해 드러낼 사각형). 없으면 null */
export function currentRangeOf(page: number): Range | null {
  return pages.get(page)?.current ?? null;
}
