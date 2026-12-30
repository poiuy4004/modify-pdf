import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMatrix, type PageGeometry } from "../core/coords.ts";
import type { LineBlock, LineInfo } from "../core/line-info.ts";
import { layerMatrix } from "../core/object-layer-geometry.ts";
import { LINE_HIT_MIN_PX, hitMinPt, layerToPdf, lineAt, lineButtonStyle, lineMatrix, lineRect } from "./line-hit.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";

const line = (n: number, box: [number, number, number, number], block: LineBlock | null = null): LineInfo =>
  lineInfoOf({ line: n, print: "0".repeat(16), text: "x", box, order: n, block, size: 10, fontName: "F", verdict: null, overAnnots: false });

test("점이 든 줄을 찾고 0.5pt 여유를 둔다", () => {
  const lines = [line(0, [100, 700, 200, 711]), line(1, [100, 680, 200, 691])];
  assert.equal(lineAt(lines, 150, 705)!.line, 0);
  assert.equal(lineAt(lines, 150, 685)!.line, 1);
  assert.equal(lineAt(lines, 200.4, 705)!.line, 0);
  assert.equal(lineAt(lines, 200.6, 705), null);
  assert.equal(lineAt(lines, 150, 695.5), null);
});

test("겹치면 상자가 작은 줄", () => {
  const lines = [line(0, [0, 0, 500, 50]), line(1, [100, 10, 200, 21])];
  assert.equal(lineAt(lines, 150, 15)!.line, 1);
  assert.equal(lineAt(lines, 300, 15)!.line, 0);
});

// 자간을 넓혀 찍은 줄(interleaved — 표본에 238개)은 같은 기준선에서 다른 줄의 상자와 겹친다. 넓이 차가 작으면(10% 안) "작은 상자"는
// 우연이라 고칠 수 있는 줄을 먼저 고른다(조정자 판정 — 과제 12)
test("같은 기준선에서 상자가 겹치고 넓이가 비슷하면 고칠 수 있는 줄을 먼저", () => {
  const spread = line(0, [100, 700, 290, 711], "interleaved"); // 넓이 2090
  const body = line(1, [150, 700, 345, 711]); // 넓이 2145 — 2.6% 더 크다
  assert.equal(lineAt([spread, body], 200, 705)!.line, 1);
  assert.equal(lineAt([body, spread], 200, 705)!.line, 1);
  // 한쪽에만 든 자리는 그 줄
  assert.equal(lineAt([spread, body], 120, 705)!.line, 0);
});

test("넓이 차가 크면 고칠 수 없는 줄이라도 작은 상자", () => {
  const small = line(0, [100, 700, 200, 711], "rotated"); // 1100
  const big = line(1, [100, 700, 300, 711]); // 2200
  assert.equal(lineAt([small, big], 150, 705)!.line, 0);
});

test("둘 다 고칠 수 없거나 둘 다 고칠 수 있으면 작은 상자", () => {
  const a = line(0, [100, 700, 290, 711]);
  const b = line(1, [150, 700, 345, 711]);
  assert.equal(lineAt([b, a], 200, 705)!.line, 0);
  const c = line(2, [100, 700, 290, 711], "invisible");
  const d = line(3, [150, 700, 345, 711], "invisible");
  assert.equal(lineAt([d, c], 200, 705)!.line, 2);
});

test("lineMatrix: PDF 사용자 좌표 → 층 px(쪽 상자의 원점이 0 이 아니어도 개체 층과 같은 자리)", () => {
  const g: PageGeometry = { box: [10, 20, 622, 812], rotation: 0, userUnit: 1 };
  const m = lineMatrix(g, 1);
  const layer = layerMatrix(g, 1);
  // 개체 층의 쪽 공간 점 (x, y) = PDF 사용자 공간 (x + 10, y + 20)
  const a = applyMatrix(m, { x: 110, y: 720 });
  const b = applyMatrix(layer, { x: 100, y: 700 });
  assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9);
});

test("lineRect: 돌린 쪽에서도 줄 상자를 덮는 층 px 사각형", () => {
  const g: PageGeometry = { box: [0, 0, 600, 800], rotation: 90, userUnit: 1 };
  const r = lineRect(lineMatrix(g, 1), [100, 700, 200, 711]);
  assert.ok(r.width > 0 && r.height > 0);
  // 90도: 가로로 긴 줄이 화면에서 세로로 길다
  assert.ok(r.height > r.width);
});

test("layerToPdf 는 lineMatrix 를 되돌린다(돌린 쪽 포함)", () => {
  for (const rotation of [0, 90, 180, 270] as const) {
    const m = lineMatrix({ box: [10, 20, 622, 812], rotation, userUnit: 1 }, 1.5);
    const back = layerToPdf(m, applyMatrix(m, { x: 123, y: 456 }));
    assert.ok(Math.abs(back.x - 123) < 1e-9 && Math.abs(back.y - 456) < 1e-9);
  }
});

// 수정 1(조정자 판정 4): 폭 정보가 없는 줄(no-widths)은 상자 폭이 0 에 가깝다 — 누르기·단추 자리를 최소 12 CSS px 로 넓힌다
test("lineRect: 좁은 상자는 가운데를 지킨 채 최소 12px", () => {
  const m = lineMatrix({ box: [0, 0, 600, 800], rotation: 0, userUnit: 1 }, 1);
  const r = lineRect(m, [100, 700, 100.1, 700.2]);
  assert.ok(Math.abs(r.width - LINE_HIT_MIN_PX) < 1e-9 && Math.abs(r.height - LINE_HIT_MIN_PX) < 1e-9);
  const plain = lineRect(m, [100, 700, 100.1, 700.2], 0);
  assert.ok(Math.abs(r.left + r.width / 2 - (plain.left + plain.width / 2)) < 1e-9, "가운데 그대로");
  // 넓은 상자는 그대로
  assert.deepEqual(lineRect(m, [100, 700, 200, 720]), lineRect(m, [100, 700, 200, 720], 0));
  // 한쪽만 좁으면 그쪽만 넓힌다(11px 높이 → 12px)
  const short = lineRect(m, [100, 700, 200, 711]);
  assert.equal(short.width, 100);
  assert.equal(short.height, LINE_HIT_MIN_PX);
});

test("lineAt: 최소 크기(pt)를 주면 좁은 상자도 그 넓이로 맞춘다", () => {
  const narrow = line(0, [100, 700, 100, 711]);
  assert.equal(lineAt([narrow], 103, 705), null, "기본(0.5pt 여유)으로는 밖");
  assert.equal(lineAt([narrow], 103, 705, 9)!.line, 0, "9pt 최소 폭이면 안(가운데 ±4.5pt + 0.5pt)");
  assert.equal(lineAt([narrow], 105.1, 705, 9), null);
  // 넓은 상자는 최소 크기와 상관없이 그대로
  assert.equal(lineAt([line(1, [100, 700, 200, 711])], 150, 715, 9), null);
  // 이미 넓은 가로축도 넓히지 않는다: 가로 끝 바로 바깥(0.5pt 여유 밖)은 밖(과제 12 재검토 2 Minor 2 — 과제 16)
  assert.equal(lineAt([line(1, [100, 700, 200, 711])], 201, 705, 9), null);
  assert.equal(lineAt([line(1, [100, 700, 200, 711])], 98.9, 705, 9), null);
});

// 수정 2(재검토 I-N2): 넓힌 상자는 원래 상자에 든 줄이 없을 때만 — 축소해 본 쪽에서 이웃 줄을 덮지 않는다
test("lineAt: 원래 상자 안의 점은 그 줄(배율 1·0.5·0.25), 넓힌 상자끼리 겹치면 가운데가 가까운 줄", () => {
  const A = line(0, [100, 712, 150, 723]); // 짧은 윗줄
  const B = line(1, [100, 700, 300, 711]); // 긴 아랫줄(줄 간격 12pt, 상자 높이 11pt)
  for (const scale of [1, 0.5, 0.25]) {
    const min = hitMinPt(lineMatrix({ box: [0, 0, 600, 800], rotation: 0, userUnit: 1 }, scale));
    assert.equal(lineAt([A, B], 120, 710, min)!.line, 1, `배율 ${scale}: B 윗가장자리 1pt 아래`);
    assert.equal(lineAt([A, B], 120, 713, min)!.line, 0, `배율 ${scale}: A 안`);
    assert.equal(lineAt([A, B], 200, 711.8, min)!.line, 1, `배율 ${scale}: 사이 틈(A 는 그 x 에 없다)`);
  }
  // 두 줄 사이의 빈 띠: 원래 상자 어디에도 없고 넓힌 상자 둘 다에 든다 → 가운데가 가까운 줄
  const C = line(2, [100, 650, 300, 651]), D = line(3, [100, 640, 300, 641]);
  const min = hitMinPt(lineMatrix({ box: [0, 0, 600, 800], rotation: 0, userUnit: 1 }, 0.5));
  assert.equal(lineAt([C, D], 150, 647, min)!.line, 2);
  assert.equal(lineAt([C, D], 150, 643, min)!.line, 3);
});

test("hitMinPt: 화면 12px 를 그 배율의 pt 로(배율 0.5 → 24pt, 2 → 6pt)", () => {
  const g = { box: [0, 0, 600, 800] as [number, number, number, number], rotation: 0 as const, userUnit: 1 };
  assert.ok(Math.abs(hitMinPt(lineMatrix(g, 0.5)) - 24) < 1e-9);
  assert.ok(Math.abs(hitMinPt(lineMatrix(g, 2)) - 6) < 1e-9);
});

test("lineButtonStyle: 넓힌 단추 안에 원래 상자 자리(--line-own-*)를 단추 기준으로 준다", () => {
  const m = lineMatrix({ box: [0, 0, 600, 800], rotation: 0, userUnit: 1 }, 0.5);
  const st = lineButtonStyle(m, [100, 700, 300, 711]); // 높이 5.5px → 12px 로 넓힘
  const rect = lineRect(m, [100, 700, 300, 711]);
  assert.deepEqual({ left: st.left, top: st.top, width: st.width, height: st.height }, rect);
  assert.equal(st["--line-own-left"], "0px");
  assert.equal(st["--line-own-top"], "3.25px");
  assert.equal(st["--line-own-width"], "100px");
  assert.equal(st["--line-own-height"], "5.5px");
  const plain = lineButtonStyle(m, [100, 700, 300, 740]);
  assert.equal(plain["--line-own-top"], "0px", "넓히지 않은 단추는 원래 자리 = 단추 전체");
});
