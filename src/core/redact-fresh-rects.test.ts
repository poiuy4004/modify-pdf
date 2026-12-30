// 5단계 B3 최종 고침(앱 I-4 · T16): 이미 있는 같은 사각형 거르기와 쪽 자리 셈.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "./doc-state.ts";
import { REDACT_AREAS_PER_PAGE } from "./redact-limits.ts";
import { addRedactionsBulk } from "./redact-add-bulk.ts";
import { freshRects, newKeys, pageRoomOf } from "./redact-fresh-rects.ts";

const S = createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount: 1 });
const R = [10, 10, 50, 30] as const;

test("freshRects: 기존과 같은 사각형은 already, 목록 안의 같은 사각형은 하나만, 정규화되지 않는 것은 버린다", () => {
  const st = addRedactionsBulk(S, "a:0", [R], "remnant").state;
  const r = freshRects(st, "a:0", [[50, 30, 10, 10], [0, 0, 20, 20], [0, 0, 20, 20], [0, 0, 0.1, 0.1]]);
  assert.deepEqual(r, { rects: [[0, 0, 20, 20]], already: 1 });
});

test("pageRoomOf·newKeys: 기존 사각형은 자리를 차지하지 않는다", () => {
  const st = addRedactionsBulk(S, "a:0", [R], "remnant").state;
  const room = pageRoomOf(st, "a:0");
  assert.equal(room.left, REDACT_AREAS_PER_PAGE - 1);
  assert.deepEqual([...newKeys(room, [R, [0, 0, 20, 20], [0, 0, 20, 20]])], ["0,0,20,20"]);
});
