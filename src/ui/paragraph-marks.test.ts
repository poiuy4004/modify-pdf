// 문단 표시 계산의 시험(5단계 D 과제 14·15 — paragraph-marks.ts 의 unionRect·paragraphMarks·refusedMarks)
import assert from "node:assert/strict";
import { test } from "node:test";
import { PARAGRAPH_TEXT } from "../app/paragraph-text.ts";
import type { Matrix } from "../core/coords.ts";
import type { LineInfo } from "../core/line-info.ts";
import type { ParagraphEdit } from "../core/paragraph-edits.ts";
import type { ParagraphInfo } from "../core/paragraph-info.ts";
import { pageMarks, panelBelow, PANEL_ROOM_PX, paragraphMarks, refusedMarks, unionRect } from "./paragraph-marks.ts";

const info = (lines: number[], box: [number, number, number, number], overlap = false): ParagraphInfo =>
  ({ lines, box, flow: [], verdict: { lines: lines.length, grown: 0, overlap } });
const FLIP: Matrix = [1, 0, 0, -1, 0, 800]; // PDF y 위쪽 → 층 y 아래쪽(쪽 높이 800)

test("unionRect: 줄 사각형들을 모두 덮는 사각형(층 px), 없으면 0 크기", () => {
  assert.deepEqual(unionRect([{ left: 10, top: 20, width: 100, height: 12 }, { left: 8, top: 34, width: 60, height: 12 }]), { left: 8, top: 20, width: 102, height: 26 });
  assert.deepEqual(unionRect([{ left: 1, top: 2, width: 3, height: 4 }]), { left: 1, top: 2, width: 3, height: 4 });
  assert.deepEqual(unionRect([]), { left: 0, top: 0, width: 0, height: 0 });
});

test("paragraphMarks: 문단 상자의 왼쪽에 폭 3 의 세로줄 — 높이는 문단 상자 높이, 라벨에 문단 글은 싣지 않는다", () => {
  const [m] = paragraphMarks(FLIP, [info([4, 5, 6], [100, 600, 300, 660])]);
  assert.deepEqual(m!.bar, { left: 94, top: 140, width: 3, height: 60 });
  assert.equal(m!.first, 4);
  assert.equal(m!.label, "다시 흘린 문단(3줄)");
});

test("paragraphMarks: 겹침을 알고 적용한 문단은 라벨에 적는다", () => {
  const [m] = paragraphMarks(FLIP, [info([0, 1], [100, 600, 300, 640], true)]);
  assert.equal(m!.label, "다시 흘린 문단(2줄) · 아래 내용과 겹침");
});

test("refusedMarks: 상태에는 있는데 줄 정보의 paragraphs 에 없는 문단 편집만 — 자리는 그 줄들의 상자 합, 라벨에 글이 없다(가린 글 — D35·F3)", () => {
  const edit = (lines: number[]): ParagraphEdit => ({ lines, prints: lines.map(() => "a".repeat(16)), text: "가린 글 비밀", verdict: { lines: lines.length, grown: 0, overlap: false } });
  const line = (n: number, box: [number, number, number, number]): LineInfo => ({ line: n, box } as unknown as LineInfo);
  const lines = [line(0, [100, 700, 200, 710]), line(1, [100, 688, 180, 698]), line(4, [100, 600, 200, 610]), line(5, [100, 588, 200, 598])];
  const marks = refusedMarks(FLIP, [edit([0, 1]), edit([4, 5])], [info([4, 5], [100, 588, 200, 610])], lines);
  assert.deepEqual(marks.map((m) => m.first), [0]);
  assert.deepEqual(marks[0]!.bar, { left: 94, top: 90, width: 3, height: 22 });
  assert.equal(marks[0]!.label, PARAGRAPH_TEXT.refusedMark);
  assert.equal(marks[0]!.label, "지금은 저장할 수 없는 문단 편집입니다.");
  assert.ok(!JSON.stringify(marks).includes("비밀"));
});

test("refusedMarks: 줄 정보에 없는 줄은 건너뛰고, 자리를 하나도 찾지 못한 편집은 표시하지 않는다(쪽 밖 0 크기 막대를 두지 않는다)", () => {
  const edit = (lines: number[]): ParagraphEdit => ({ lines, prints: lines.map(() => "a".repeat(16)), text: "x", verdict: { lines: lines.length, grown: 0, overlap: false } });
  const line = { line: 8, box: [100, 700, 200, 710] } as unknown as LineInfo;
  assert.deepEqual(refusedMarks(FLIP, [edit([7, 9])], [], [line]), []);
  const [m] = refusedMarks(FLIP, [edit([7, 8])], [], [line]);
  assert.deepEqual(m!.bar, { left: 94, top: 90, width: 3, height: 10 });
});

test("pageMarks(고침 1 I2): 받아진 막대만 편집 표시 보기를 따르고, 받아지지 않는 편집의 표시([원래대로])는 설정과 상관없이 늘 낸다", () => {
  const edit = (lines: number[]): ParagraphEdit => ({ lines, prints: lines.map(() => "a".repeat(16)), text: "x", verdict: { lines: lines.length, grown: 0, overlap: false } });
  const line = (n: number, box: [number, number, number, number]): LineInfo => ({ line: n, box } as unknown as LineInfo);
  const lines = [line(0, [100, 700, 200, 710]), line(1, [100, 688, 180, 698]), line(4, [100, 600, 200, 610]), line(5, [100, 588, 200, 598])];
  const infos = [info([4, 5], [100, 588, 200, 610])], edits = [edit([0, 1]), edit([4, 5])];
  const on = pageMarks(FLIP, true, infos, edits, lines), off = pageMarks(FLIP, false, infos, edits, lines);
  assert.deepEqual(on.marks.map((m) => m.first), [4]);
  assert.deepEqual(off.marks, []);
  assert.deepEqual(on.refused.map((m) => m.first), [0]);
  assert.deepEqual(off.refused, on.refused);
});

test("panelBelow(고침 2 R-I1): 문단 위에 판이 들어갈 자리(PANEL_ROOM_PX)가 없으면 아래에 둔다 — 쪽이 overflow: clip 이라 위로 넘치면 [원래대로] 가 잘린다", () => {
  assert.equal(PANEL_ROOM_PX, 32);
  assert.equal(panelBelow({ left: 0, top: 0, width: 3, height: 20 }), true, "쪽 맨 위 문단");
  assert.equal(panelBelow({ left: 0, top: 31.9, width: 3, height: 20 }), true);
  assert.equal(panelBelow({ left: 0, top: 32, width: 3, height: 20 }), false);
  assert.equal(panelBelow({ left: 0, top: 400, width: 3, height: 20 }), false);
  // 축소 보기: 위 여백 36pt × 배율 0.5 = 18px
  const [m] = refusedMarks([0.5, 0, 0, -0.5, 0, 400], [{ lines: [0, 1], prints: ["a".repeat(16), "b".repeat(16)], text: "x", verdict: { lines: 2, grown: 0, overlap: false } }], [],
    [{ line: 0, box: [72, 744, 300, 756] } as unknown as LineInfo, { line: 1, box: [72, 730, 300, 742] } as unknown as LineInfo]);
  assert.equal(m!.bar.top, 22);
  assert.equal(panelBelow(m!.bar), true);
});
