import { test } from "node:test";
import assert from "node:assert/strict";
import { revealShift } from "./panel-reveal-geometry.ts";

const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

test("오른쪽에 뜬 패널(좁은 창): 가린 만큼 + 틈 16px 가로로 민다, 겹치지 않으면 null — 기존 규칙", () => {
  assert.deepEqual(revealShift(box(300, 100, 400, 150), box(380, 0, 620, 800), "side"), { axis: "x", amount: 36 });
  assert.equal(revealShift(box(100, 100, 200, 150), box(380, 0, 620, 800), "side"), null);
  assert.equal(revealShift(box(300, 900, 400, 950), box(380, 0, 620, 800), "side"), null);
});

test("아래에 뜬 패널(아주 좁은 창 — 최종 검토 B.M5): 가린 만큼 + 틈 16px 세로로 민다, 겹치지 않으면 null", () => {
  assert.deepEqual(revealShift(box(100, 500, 200, 560), box(200, 520, 620, 800), "sheet"), { axis: "y", amount: 56 });
  assert.equal(revealShift(box(100, 100, 200, 160), box(200, 520, 620, 800), "sheet"), null);
});
