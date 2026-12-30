// 찾기 창 [찾은 곳 가리기 표시]의 쪽 걸음(5단계 B3 과제 14 — 계획 D21·D7): 결과 문서의 쪽마다 찾기 창 접기(findHay)로 질의의 모든 자리를 찾고,
// 곳마다 엔진 판정 상자의 합집합 사각형(줄마다 — pageHits)을 쪽 공간으로 낸다. 쪽은 rebuilt.kept[i] ↔ state.order[i] 로만 짚는다(D1·사전 검토 C2).
// 쪽당 영역 상한은 그 쪽의 기존 영역(적용 여부와 무관)과 나눠 쓰고, 넘는 곳은 capped 로 센다. 쪽 상자 밖이거나 정규형 사각형으로 만들 수 없는 곳은
// unplaced 로 센다 — 둘 다 pageHits(remnant-page-hits.ts → remnant-rect.ts)가 계획 요청과 같은 규칙으로 정한다(고침 1).
// 읽지 못한 쪽과 일부만 읽은 쪽(incomplete)은 unreadPages 로 센다(GC17 — "없음"으로 보이지 않는다). 질의·쪽 글은 엔진 메모리에만(GC29).
import { PDFDict, type PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import type { DocState, PageId } from "../core/doc-state.ts";
import { pageRoomOf, type PageRoom } from "../core/redact-fresh-rects.ts";
import { EngineError } from "./errors.ts";
import type { CMapLoader } from "./line-cmap.ts";
import { createFontReader } from "./line-font.ts";
import type { RedactFindPage, RedactFindResult } from "./protocol-remnant.ts";
import { findHay } from "./remnant-hay.ts";
import { pageHits } from "./remnant-page-hits.ts";
import { readPageGlyphs, type PageGlyphs } from "./remnant-page-glyphs.ts";

/** 접은 글에서 needle 의 자리들 — 찾기 창(find.ts findInPrepared)과 같이 겹치는 일치는 건너뛴다 */
function spansOf(text: string, needle: string): [number, number][] {
  const out: [number, number][] = [];
  for (let k = text.indexOf(needle); k >= 0; k = text.indexOf(needle, k + needle.length)) out.push([k, k + needle.length]);
  return out;
}

interface Tally { pages: RedactFindPage[]; matches: number; capped: number; unplaced: number; unreadPages: number }

/** 쪽 하나: 곳마다 사각형 — 자르기·넓힘·상한·자리 못 정함은 계획 요청과 같은 pageHits 한 곳(고침 1 — 검토 C1) */
function findOnPage(pg: PageGlyphs, page: PageId, needle: string, room: PageRoom, acc: Tally): void {
  const hay = findHay(pg);
  const hit = pageHits(pg, hay, spansOf(hay.text, needle), page, room);
  acc.matches += hit.hits;
  acc.capped += hit.capped;
  acc.unplaced += hit.unplaced;
  if (hit.rects.length > 0) acc.pages.push({ page, rects: hit.rects });
}

/** 결과 문서의 쪽마다 찾는다. tick 은 쪽 하나를 마칠 때마다(진행 한 칸·그만두기) */
export async function findPages(
  pdf: PDFDocument, kept: readonly PDFRef[], state: DocState, needle: string, loadCMap: CMapLoader, tick: () => Promise<void>,
): Promise<RedactFindResult> {
  if (kept.length !== state.order.length) throw new EngineError("internal", "결과 문서의 쪽 수가 쪽 차례와 다릅니다"); // C2 — 짝이 어긋나면 닫힌 실패
  const reader = createFontReader(pdf.context, loadCMap);
  const acc: Tally = { pages: [], matches: 0, capped: 0, unplaced: 0, unreadPages: 0 };
  for (let i = 0; i < kept.length; i++) {
    const page = state.order[i]!;
    const pg = await readPageGlyphs(pdf, pdf.context.lookup(kept[i]!, PDFDict), reader);
    if (pg === "unreadable" || pg.incomplete) acc.unreadPages++;
    if (pg !== "unreadable") findOnPage(pg, page, needle, pageRoomOf(state, page), acc); // 이미 있는 같은 사각형은 자리를 쓰지 않는다(T16)
    await tick();
  }
  return acc;
}
