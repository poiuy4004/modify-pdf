// 문단 후보 사슬의 규칙별 시험(과제 1 검토 반영): 같은 상태·가로 겹침·긴 쪽 고르기·plainLine 거르기·줄 수 상한을 하나씩 가른다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PARAGRAPH_MAX_LINES } from "../core/paragraph-limits.ts";
import { chainAt } from "./paragraph-chain.ts";
import { sameState } from "./paragraph-shape.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const model = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }), F2: simpleFont(c, { widths: W, embedded: true }) })));

test("chainAt: 앞 문단 끝 줄 + 들여 쓴 첫 줄 — 눌린 줄이 첫 줄이면 아래로 늘린 긴 쪽(위로만 보면 [1, 2])", async () => {
  const m = await model("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (BBB AAA) Tj 20 -12 Td (CCC AAA) Tj -20 -12 Td (AAA CCC) Tj 0 -12 Td (BBB) Tj ET");
  assert.deepEqual(chainAt(m, 2), [2, 3, 4]);
  assert.deepEqual(chainAt(m, 4), [2, 3, 4]);
});

test("chainAt: 위·아래 길이가 같으면 위로 늘린 쪽", async () => {
  // 줄 1 은 들여 썼다: 위로 [0, 1], 아래로 [1, 2] — 둘 다 2줄
  const m = await model("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 20 -12 Td (BBB AAA) Tj -20 -12 Td (CCC AAA) Tj ET");
  assert.deepEqual(chainAt(m, 1), [0, 1]);
});

test("chainAt/sameState: 사이에 낀 다른 크기 줄은 건너뛰고, 그 줄은 같은 상태가 아니다", async () => {
  const m = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj 0 -6 Td /F1 5 Tf (B) Tj /F1 10 Tf 0 -6 Td (CCC) Tj 0 -12 Td (AAA) Tj ET");
  assert.deepEqual(chainAt(m, 0), [0, 2, 3]);
  const g = (i: number) => m.read.glyphs[m.lines[i]!.first]!;
  assert.equal(sameState(m, g(0), g(2)), true);
  assert.equal(sameState(m, g(0), g(1)), false);
});

test("sameState: Tf 크기만 다른 글자(유효 크기는 같다)·잘라내기 세대가 다른 글자는 다르다", async () => {
  const size = await model("BT /F1 10 Tf 2 0 0 2 100 700 Tm (A) Tj ET BT /F1 20 Tf 1 0 0 1 100 676 Tm (B) Tj ET");
  assert.equal(sameState(size, size.read.glyphs[0]!, size.read.glyphs[1]!), false);
  const clip = await model("BT /F1 10 Tf 100 700 Td (A) Tj ET 0 0 600 800 re W n BT /F1 10 Tf 100 688 Td (B) Tj ET");
  assert.equal(sameState(clip, clip.read.glyphs[0]!, clip.read.glyphs[1]!), false);
});

test("chainAt: 가로로 겹치지 않는 다른 열의 줄은 이웃이 아니다", async () => {
  // 줄 1 은 x=300 의 다른 열(같은 상태·간격 12) — 겹치지 않으므로 왼쪽 열의 0 과 2 가 이어진다
  const m = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj 200 -12 Td (BBB) Tj -200 -12 Td (CCC) Tj ET");
  assert.deepEqual(m.lines.map((l) => l.text), ["AAA", "BBB", "CCC"]);
  assert.deepEqual(chainAt(m, 0), [0, 2]);
});

test("chainAt: 문단에 들 수 없는 줄(한 줄 안에서 상태가 섞인 줄)은 후보가 없고, 이웃으로도 쓰이지 않는다", async () => {
  const m = await model("BT /F1 10 Tf 0 g 100 700 Td (AAA) Tj 0 -12 Td (AA) Tj 1 0 0 rg (B) Tj 0 g 0 -12 Td (CCC) Tj ET");
  assert.deepEqual(chainAt(m, 1), []);
  assert.deepEqual(chainAt(m, 0), [0, 2]);
});

test("chainAt: 없는 줄 번호는 []", async () => {
  const m = await model("BT /F1 10 Tf 100 700 Td (AAA) Tj ET");
  assert.deepEqual(chainAt(m, 5), []);
});

test("chainAt: 줄 수 상한(200)에서 멈춘다", async () => {
  const rows = Array.from({ length: PARAGRAPH_MAX_LINES + 5 }, () => "(AAA) Tj T*").join(" ");
  const m = await model(`BT /F1 2 Tf 3 TL 100 700 Td ${rows} ET`);
  assert.equal(m.lines.length, PARAGRAPH_MAX_LINES + 5);
  assert.equal(chainAt(m, 0).length, PARAGRAPH_MAX_LINES);
});
