// 5단계 B3 최종 고침(미뤄 둔 T16 자리 셈 — 판정 8): 그 쪽에 이미 있는 같은 사각형은 자리를 차지하지 않는다(앱이 다시 더하지 않으므로).
// 계획 요청(remnant-search)과 찾기 창 요청(redact-find-pages)이 같은 pageHits·boxHits 를 쓴다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rectKey } from "../core/redact-fresh-rects.ts";
import { EMPTY_REMNANTS, isRemnantReport } from "../core/remnant-report.ts";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import { boxHits } from "./remnant-page-hits.ts";
import { pageGlyphsOf, remnantDoc, remnantHitsOf } from "./test-support/remnant-docs.ts";

test("글: 첫 곳의 사각형이 이미 있으면 남은 자리 1 로 두 곳을 모두 싣는다(capped 0)", async () => {
  const pg = await pageGlyphsOf(await remnantDoc([["KIM 7731", "and KIM 7731"]]), 0);
  const all = remnantHitsOf(pg, ["kim7731"], "a:0", 10);
  assert.equal(all.rects.length, 2);
  const room = { left: 1, taken: new Set([rectKey(all.rects[0]!)]) };
  const p = remnantHitsOf(pg, ["kim7731"], "a:0", room);
  assert.deepEqual({ rects: p.rects.length, capped: p.capped }, { rects: 2, capped: 0 });
  assert.equal(room.left, 0, "새 사각형 하나만 자리를 썼다");
  assert.equal(remnantHitsOf(pg, ["kim7731"], "a:0", 1).capped, 1, "기존 사각형이 없으면 그대로");
});

test("그림: 이미 있는 사각형·같은 사각형 둘은 자리를 한 번만(또는 안) 쓴다", () => {
  const b = [10, 10, 40, 40] as const;
  const c = [50, 50, 90, 90] as const;
  const h = boxHits([b, b, c], "a:0", { left: 1, taken: new Set([rectKey(b)]) });
  // 같은 사각형은 자리를 쓰지 않지만 실린 수에는 든다 — 실린 사각형 3 ≤ 쪽당 상한이라 그대로 싣는다(재검토 N-I1)
  assert.deepEqual({ rects: h.rects.length, capped: h.capped, hits: h.hits }, { rects: 3, capped: 0, hits: 3 });
  assert.deepEqual(boxHits([b, c], "a:0", 1), { page: "a:0", rects: [b], hits: 2, capped: 1, unplaced: 0 });
});

// 글 길(pageHits)도 같은 take 를 쓴다 — 시험 문서(20pt 고정)로는 한 쪽에 사각형 200개 넘게 놓을 수 없어 그림 길로 고정한다
test("재검토 N-I1: 같은 상자 250개 — 실린 사각형은 쪽당 상한까지, 넘는 곳은 capped, 그 보고는 워커 경계 거르기를 지난다", () => {
  const b = [10, 10, 40, 40] as const;
  const h = boxHits(Array.from({ length: 250 }, () => b), "a:0", REDACT_AREAS_PER_PAGE);
  assert.ok(h.rects.length <= REDACT_AREAS_PER_PAGE, `rects ${h.rects.length}`);
  assert.equal(h.capped, 250 - h.rects.length);
  assert.ok(h.capped > 0);
  assert.equal(isRemnantReport({ ...EMPTY_REMNANTS, images: [h] }), true);
});
