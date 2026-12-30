// 남은 곳 찾기(스펙 6.5 — 5단계 B3 과제 5, 계획 D7) — build-remnant.ts 와 무관. 걸린 곳(접은 글의 구간) → 쪽 공간 영역 사각형.
// 구간 하나가 걸친 글자들을 줄마다 묶어 판정 상자들의 합집합 사각형을 하나씩 만들고(사용자 공간), placeHitRect(그 쪽 상자로 자르고 넓힘)로 쪽 공간에 옮긴다.
// 합치는 것은 한 곳(구간)의 같은 줄 안뿐이다(고침 1 — 검토 I2 Ruling, 계획 D7): 다른 곳·다른 줄의 사각형은 겹치거나 닿아도 경계 상자로 합치지 않는다 —
// 빽빽한 줄에서 판정 상자가 위아래로 닿아 무관한 글자까지 덮는 큰 사각형이 생기지 않게. 같은 곳이 여러 줄에 걸치면(하이픈 이음) 줄마다 하나다.
// 사각형 수가 room(그 쪽에 더 둘 수 있는 영역 수 — 상한은 사각형 수로 센다)을 넘게 하는 구간은 사각형을 싣지 않고 capped 로 센다.
// 판정 상자가 넓어 이웃 글자에 걸칠 수 있다 — 계획 위험 절 4(확인 창의 셈으로 보인다).
// 고침 1(과제 14 — 검토 C1·I1): 줄 사각형마다 placeHitRect(remnant-rect.ts — 쪽 상자로 자르고 최소 크기로 넓힘)를 거친다. 계획 요청과 찾기 창 요청이 이 한 곳을
// 함께 쓴다. 줄 사각형 가운데 자리를 정하지 못한 것(쪽 밖·정규형 불가)이 있거나, 판정 상자의 가운데가 쪽 상자 밖인 글자가 있는 곳(고침 2 — 한 줄이
// 쪽 상자에 걸친 경우)은 unplaced 로 센다(GC17 — 셈으로 보인다). 그림의 그리기는 과제 6 판정 R2 대로 잘라 싣고 세지 않는다. 그 곳의 나머지 줄
// 사각형(쪽 상자 안에 보이는 부분)은 그대로 싣는다 — 보이는 부분을 가릴 수 있게(한 곳이 여러 줄에 걸치는 경우: 하이픈 이음, 남은 곳 찾기의 mergeSpans).
// boxHits(과제 6): 같은 그림의 다른 그리기처럼 사각형 하나가 곳 하나인 경우의 같은 변환·상한(remnant-image-draws.ts 가 쓴다).
// 자리(최종 고침 — 미뤄 둔 T16): room 이 PageRoom 이면 그 쪽에 이미 있거나 이번에 실은 사각형과 같은 사각형은 자리를 쓰지 않는다(앱이 다시 더하지
// 않는다 — core/redact-fresh-rects.ts). 쪽의 글과 그림이 같은 PageRoom 을 이어 쓴다. 수로 주면 기존 사각형이 없는 빈 자리로 본다.
import type { Box } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { newKeys, type PageRoom } from "../core/redact-fresh-rects.ts";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import { placeHitRect } from "./remnant-rect.ts";
import type { RemnantPageHits } from "../core/remnant-report.ts";
import type { Hay } from "./remnant-hay.ts";
import type { PageGlyphs } from "./remnant-page-glyphs.ts";

const union = (a: Box, b: Box): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];

/** 수가 아닌 변(모든 곳 상자 — 읽기 오류의 판정)은 쪽 상자의 그 변으로 — 영역 사각형은 늘 유한하다 */
function finite(r: Box, pageBox: Box): Box {
  return r.map((v, i) => (Number.isFinite(v) ? v : pageBox[i]!)) as unknown as Box;
}

/**
 * 판정 상자의 가운데가 쪽 상자 밖인가(고침 2 — 검토 I3). 판정 상자는 FontBBox 를 품어 넓으므로 가운데로 잰다 — 가장자리 근처 글자를 헛셈하지 않게.
 * 가운데가 수가 아니면(모든 곳 상자 — 읽기 오류의 판정) 밖으로 보지 않는다(그 상자는 쪽 상자 전체로 실린다)
 */
function centerOutside(b: Box, box: Box): boolean {
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  return cx < box[0] || cx > box[2] || cy < box[1] || cy > box[3];
}

/**
 * 구간 [from, to) 이 걸친 글자들(단위마다 glyphOf~glyphEnd)의 줄마다 사각형(쪽 공간, 줄 차례)과, 다 싣지 못했는가 — 자리를 정하지 못한 줄이 있거나,
 * 줄이 없거나, 판정 상자의 가운데가 쪽 상자 밖인 글자가 있다(고침 2 — 걸친 줄은 잘려 실리지만 밖의 글자는 결과 문서에 남는다, GC17)
 */
function spanRects(pg: PageGlyphs, hay: Hay, from: number, to: number): { rects: Box[]; missed: boolean } {
  const byLine = new Map<number, Box>();
  let outside = false;
  for (let k = from; k < to; k++) {
    for (let i = hay.glyphOf[k]!; i <= hay.glyphEnd[k]!; i++) {
      const g = pg.glyphs[i];
      if (g === undefined) continue;
      outside ||= centerOutside(g.box, pg.pageBox);
      const old = byLine.get(g.line);
      byLine.set(g.line, old === undefined ? g.box : union(old, g.box));
    }
  }
  const rects = [...byLine].sort((a, b) => a[0] - b[0]).map(([, r]) => placeHitRect(finite(r, pg.pageBox), pg.pageBox));
  const placed = rects.filter((r): r is Box => r !== null);
  return { rects: placed, missed: outside || placed.length < rects.length || rects.length === 0 };
}

/**
 * 사각형 하나가 곳 하나인 걸린 곳(같은 그림의 다른 그리기 — 과제 6, D11). boxes 는 이미 placeHitRect 를 거친 쪽 공간 사각형(차례대로 — 고침 1 에서
 * 글과 같은 한 곳으로 모음), room 을 넘는 곳은 싣지 않고 capped 로 센다. 자리를 못 정한 그리기는 부르는 쪽이 unlocated 로 센다(unplaced 0)
 */
export function boxHits(boxes: readonly Box[], page: PageId, room: number | PageRoom): RemnantPageHits {
  const at = roomOf(room);
  const rects: Box[] = [];
  for (const b of boxes) if (take(at, [b], rects.length)) rects.push(b);
  return { page, rects, hits: boxes.length, capped: boxes.length - rects.length, unplaced: 0 };
}

const roomOf = (room: number | PageRoom): PageRoom => (typeof room === "number" ? { left: Math.max(0, room), taken: new Set() } : room);

/**
 * rects 를 실을 자리가 있으면 자리를 쓰고(새 사각형만) 참, 없으면 거짓. carried = 이 호출에서 이미 실은 사각형 수 — 같은 사각형은 자리를 쓰지 않아도
 * 실린 수에는 들어 쪽당 상한(REDACT_AREAS_PER_PAGE)을 넘지 않는다(재검토 N-I1 — 넘으면 워커 경계 pageHitsOk 가 계획 전체를 버린다)
 */
function take(room: PageRoom, rects: readonly Box[], carried: number): boolean {
  if (carried + rects.length > REDACT_AREAS_PER_PAGE) return false;
  const fresh = newKeys(room, rects);
  if (fresh.size > room.left) return false;
  room.left -= fresh.size;
  for (const k of fresh) room.taken.add(k);
  return true;
}

/** 쪽 하나의 걸린 곳. spans 는 hay.text 기준 구간(mergeSpans 결과 — 수가 "곳" 수), room 은 그 쪽의 남은 자리(PageRoom — 쓴 만큼 줄인다, 수면 빈 자리) */
export function pageHits(pg: PageGlyphs, hay: Hay, spans: readonly (readonly [number, number])[], page: PageId, room: number | PageRoom): RemnantPageHits {
  const at = roomOf(room);
  const rects: Box[] = [];
  let capped = 0, unplaced = 0;
  for (const [from, to] of spans) {
    const more = spanRects(pg, hay, from, to);
    if (!take(at, more.rects, rects.length)) capped++; // 상한이 먼저 — 싣지 못한 곳은 capped 하나로만 센다(capped + unplaced ≤ hits)
    else {
      rects.push(...more.rects);
      if (more.missed) unplaced++;
    }
  }
  return { page, rects, hits: spans.length, capped, unplaced };
}
