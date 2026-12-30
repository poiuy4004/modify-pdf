// 파일 끌기 덮개: 끼워 넣기 자리(썸네일 패널)가 있으면 바꿔 열기 점선 틀은 그 밖만 감싼다(과제 12 검토 Minor 7)
import { test } from "node:test";
import assert from "node:assert/strict";
import { replaceFrameEdge } from "./drop-frame.ts";

test("자리가 없으면 틀은 창 전체(바꿀 것 없음)", () => {
  assert.equal(replaceFrameEdge(null, 1200), null);
});

test("패널이 왼쪽이면 틀의 왼쪽 끝을 패널 오른쪽 끝 너머로", () => {
  assert.deepEqual(replaceFrameEdge({ left: 0, right: 280 }, 1200), { side: "left", px: 280 });
});

test("패널이 오른쪽이면 틀의 오른쪽 끝을 패널 왼쪽 끝 앞으로(창 오른쪽에서 잰 거리)", () => {
  assert.deepEqual(replaceFrameEdge({ left: 920, right: 1200 }, 1200), { side: "right", px: 280 });
});

test("패널이 창을 거의 다 차지하면(좁은 창) 틀을 줄이지 않는다 — 틀이 사라지지 않게", () => {
  assert.equal(replaceFrameEdge({ left: 0, right: 1150 }, 1200), null);
});
