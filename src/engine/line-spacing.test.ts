import { test } from "node:test";
import assert from "node:assert/strict";
import { pairSamples, spacingRule } from "./line-spacing.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900, " ": 300 }, 32, 126);
const model = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test("표본: TJ -50 은 v = 50(벌어짐), 1em 이상 벌어진 쌍은 뺀다", async () => {
  const m = await model("BT /F1 10 Tf 100 700 Td [(A) -50 (B) -1200 (C)] TJ ET");
  const s = pairSamples(m, new Set());
  assert.equal(s.length, 1);
  assert.deepEqual([s[0]!.left, s[0]!.right], ["A", "B"]);
  near(s[0]!.v, 50);
});

test("표본: skip 의 글자가 낀 쌍은 뺀다", async () => {
  const m = await model("BT /F1 10 Tf 100 700 Td [(A) -50 (B) -50 (C)] TJ ET");
  assert.deepEqual(pairSamples(m, new Set([1])), []);
  assert.equal(pairSamples(m, new Set([0])).length, 1);
});

// 줄 0: A→B 50, 줄 1: B→C 100, 줄 2: 글자 하나(A)
const LEVELS = "BT /F1 10 Tf 100 700 Td [(A) -50 (B)] TJ 0 -20 Td [(B) -100 (C)] TJ 0 -20 Td (A) Tj ET";

test("이어받기 차례: 같은 줄의 종류 쌍 → 쪽의 같은 글자 쌍 → 쪽의 종류 쌍 → 0", async () => {
  const m = await model(LEVELS);
  const rule = spacingRule(m, new Set());
  const g = m.read.glyphs;
  near(rule.gap(g[0]!, "C", m.lines[0]!), 50); // 줄 0 의 영문→영문
  near(rule.gap(g[2]!, "A", m.lines[1]!), 100); // 줄 1 의 영문→영문
  near(rule.gap(g[4]!, "B", m.lines[2]!), 50); // 줄 2 에 쌍이 없다 → 쪽의 A→B
  near(rule.gap(g[4]!, "C", m.lines[2]!), 75); // A→C 도 없다 → 쪽의 영문→영문 중앙값(50, 100)
  near(rule.gap(g[4]!, "1", m.lines[2]!), 0); // 영문→숫자는 어디에도 없다
});

test("이어받기: skip 의 글자(이번 편집이 건드리는 글자)는 근거에서 뺀다", async () => {
  const m = await model(LEVELS);
  near(spacingRule(m, new Set([1])).gap(m.read.glyphs[4]!, "B", m.lines[2]!), 100); // A→B 표본이 빠져 쪽의 종류 쌍(100)만
});

test("쌍 커닝 문서면 같은 글자 쌍을 같은 줄보다 먼저 본다", async () => {
  const kerned = "[(A) -10 (B) -30 (A) -20 (C) -40 (A) -50 (W)] TJ";
  const once = await model(`BT /F1 10 Tf 100 700 Td ${kerned} 0 -20 Td (AA) Tj ET`);
  const twice = await model(`BT /F1 10 Tf 100 700 Td ${kerned} 0 -20 Td ${kerned} 0 -20 Td (AA) Tj ET`);
  // 한 번만 나오면 커닝 문서가 아니다 → 같은 줄(AA, 0)
  near(spacingRule(once, new Set()).gap(once.read.glyphs[6]!, "B", once.lines[1]!), 0);
  // 다섯 쌍이 두 번씩 같은 값 → 커닝 문서 → 쪽의 A→B(10)
  near(spacingRule(twice, new Set()).gap(twice.read.glyphs[12]!, "B", twice.lines[2]!), 10);
});

test("격자: CTM 배율 0.12·원점 0.05 의 격자 줄은 가장 가까운 격자점으로, 아닌 줄은 그대로", async () => {
  // 글자 크기 100 × 0.12 = 12pt, 전진 60 단위 = 7.2pt — 모든 원점이 0.05 + 0.12n 에 있다
  const grid = await model("0.12 0 0 0.12 0.05 0 cm BT /F1 100 Tf 1000 5000 Td (AAAAAA) Tj ET");
  near(spacingRule(grid, new Set()).snap(100.05, grid.lines[0]!), 100.01);
  const plain = await model("BT /F1 10 Tf 100 700 Td (AAAAAA) Tj ET");
  near(spacingRule(plain, new Set()).snap(100.05, plain.lines[0]!), 100.05);
  const short = await model("0.12 0 0 0.12 0.05 0 cm BT /F1 100 Tf 1000 5000 Td (AAAAA) Tj ET"); // 다섯 글자는 판정하지 않는다
  near(spacingRule(short, new Set()).snap(100.05, short.lines[0]!), 100.05);
});
