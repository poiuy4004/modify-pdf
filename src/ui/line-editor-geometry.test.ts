// 4단계 A 과제 13: 입력 칸의 자리(줄 상자 → 층 px, 돌린 쪽은 함께 돈다)와 너비 — 순수 함수.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coverRect, editorPlace, editorWidth } from "./line-editor-geometry.ts";

test("돌리지 않은 쪽: 왼쪽 위 = 상자의 (x0, y1), 크기 = 상자 × 배율, 오른쪽·아래 남은 자리", () => {
  // 배율 2, 쪽 높이 100pt → 층 200px(PDF 위쪽이 층 위쪽)
  const p = editorPlace([2, 0, 0, -2, 0, 200], [10, 20, 60, 31], 300, 200);
  assert.deepEqual(p, { left: 20, top: 138, width: 100, height: 22, deg: 0, room: 280, below: 40 });
});

test("90도 돌린 쪽: 글 방향이 아래로 — 남은 자리는 아래쪽, 칸 아래(글 방향의 오른쪽 수직)는 층의 왼쪽", () => {
  // PDF x → 층 +y, PDF y → 층 +x (배율 2)
  const p = editorPlace([0, 2, 2, 0, 0, 0], [10, 20, 60, 31], 200, 300);
  assert.equal(p.deg, 90);
  assert.deepEqual([p.left, p.top, p.width, p.height], [62, 20, 100, 22]);
  assert.equal(p.room, 280);
  // 칸 아래 = 회전된 아래(층 −x): 상자 아래 변은 x = 62 − 22 = 40 → 왼쪽 끝까지 40
  assert.equal(p.below, 40);
});

test("180도: 글 방향이 왼쪽", () => {
  const p = editorPlace([-2, 0, 0, 2, 300, 0], [10, 20, 60, 31], 300, 200);
  assert.equal(p.deg, 180);
  assert.deepEqual([p.left, p.top], [280, 62]);
  assert.equal(p.room, 280);
});

test("너비: max(상자, 글 + 2em), 남은 자리를 넘지 않지만 상자보다 줄지 않는다", () => {
  assert.equal(editorWidth(100, 50, 10, 500), 100);
  assert.equal(editorWidth(100, 150, 10, 500), 170);
  assert.equal(editorWidth(100, 150, 10, 120), 120);
  assert.equal(editorWidth(100, 150, 10, 80), 100);
});

test("가리개(4단계 B 과제 12b): 칸 기준 px 로 줄 잉크 상자를 덮는다 — 잉크가 상자 왼쪽·위로 나가면 음수 자리", () => {
  // 배율 2. 상자 [10, 20, 60, 31] → 칸 왼쪽 위 (20, 138). 잉크는 왼쪽 5pt·위 3pt 더
  assert.deepEqual(coverRect([2, 0, 0, -2, 0, 200], [10, 20, 60, 31], [5, 20, 60, 34]), { left: -10, top: -6, width: 110, height: 28 });
  // 잉크 = 상자면 칸 자리 그대로
  assert.deepEqual(coverRect([2, 0, 0, -2, 0, 200], [10, 20, 60, 31], [10, 20, 60, 31]), { left: 0, top: 0, width: 100, height: 22 });
});

test("가리개: 90도 돌린 쪽에서도 칸의 돌린 틀(글 방향·그 아래) 기준", () => {
  // PDF x → 층 +y, PDF y → 층 +x. 칸 왼쪽 위 = (62, 20), 글 방향 = 층 +y, 칸 아래 = 층 −x
  // 잉크가 글 앞(PDF x 5)·글 위(PDF y 34)로 나가면: 글 방향으로 −10, 아래 방향으로 −6
  assert.deepEqual(coverRect([0, 2, 2, 0, 0, 0], [10, 20, 60, 31], [5, 20, 60, 34]), { left: -10, top: -6, width: 110, height: 28 });
});

test("가리개 색을 읽는 자리는 잉크 상자 둘레(수정 1)", async () => {
  const { coverSampleRect } = await import("./line-editor-geometry.ts");
  const { lineRect } = await import("./line-hit.ts");
  const m = [2, 0, 0, -2, 0, 200] as const;
  assert.deepEqual(coverSampleRect(m, { ink: [5, 20, 60, 34] }), lineRect(m, [5, 20, 60, 34], 0));
});
