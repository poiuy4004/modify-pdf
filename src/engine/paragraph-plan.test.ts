// src/engine/paragraph-plan.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLineEdits, relayoutLine, type PageModel } from "./line-apply.ts";
import { groupLines } from "./line-group.ts";
import { planParagraph, type ParagraphInput } from "./paragraph-plan.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET BT /F1 10 Tf 100 600 Td (ABC) Tj ET";
const NONE = { paint: [], annots: [] };
const input = (m: PageModel, lines: number[], text: string): ParagraphInput => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text });

test("글이 원래 이은 글과 같으면 계획이 없다(unchanged)", async () => {
  const m = await doc(PARA);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB"), NONE), { ok: true, plan: null });
});

test("가운데 낱말을 바꾸면 바뀐 줄만 지우고 찍는다 — 같은 줄은 편집에 없다(D1)", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC BB BBB"), NONE);
  assert.ok(r.ok && r.plan !== null);
  assert.deepEqual(r.plan.flow.map((l) => l.text), ["AAA BBB", "CC BB", "BBB"]);
  // 줄 0·2 는 글이 같다 → 줄 1 만 지운다. 도장은 마지막 줄(2)의 그대로인 편집이 싣는다
  assert.deepEqual(r.plan.edits.map((e) => [e.line, e.text, e.stamp !== undefined]), [[1, "", false], [2, "BBB", true]]);
  assert.deepEqual(r.plan.verdict, { lines: 3, grown: 0, overlap: false });
  const applied = applyLineEdits(m, r.plan.edits, relayoutLine);
  assert.ok(applied.outcomes.every((o) => o.ok));
  assert.deepEqual(groupLines(applied.after, m.deps.rotate).map((l) => l.text).sort(), ["AAA BBB", "ABC", "BBB", "CC BB"].sort());
});

test("글이 줄어 줄 수가 줄면 남는 원본 줄을 지운다", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC"), NONE);
  assert.ok(r.ok && r.plan !== null);
  assert.deepEqual(r.plan.flow.map((l) => l.text), ["AAA BBB", "CCC"]);
  assert.deepEqual(r.plan.edits.map((e) => [e.line, e.text, e.stamp !== undefined]), [[1, "", false], [2, "", true]]);
  assert.equal(r.plan.verdict.lines, 2);
  // 지워진 마지막 줄의 편집이 도장을 실어도 4단계 길이 받아 적용한다
  const applied = applyLineEdits(m, r.plan.edits, relayoutLine);
  assert.ok(applied.outcomes.every((o) => o.ok));
  assert.deepEqual(groupLines(applied.after, m.deps.rotate).map((l) => l.text).sort(), ["AAA BBB", "ABC", "CCC"].sort());
});

test("찍는 줄의 판정 상자는 원본 줄의 왼쪽 끝·기준선 자리다, 문단 상자는 옛 ∪ 새", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC BB BBB"), NONE);
  assert.ok(r.ok && r.plan !== null);
  const [x0, y0, x1, y1] = r.plan.flow[1]!.box;
  assert.deepEqual([x0, x1], [100, 130]);
  assert.ok(y0 < 688 && 688 < y1);
  assert.deepEqual([r.plan.box[0], r.plan.box[2]], [100, 142]);
});

test("거절: 지문 다름·꼴이 아님·없는 글자·빈 글 — 줄 수가 넘으면 늘린다(과제 8 — D17)", async () => {
  const m = await doc(PARA);
  assert.deepEqual(planParagraph(m, { ...input(m, [0, 1, 2], "AAA"), prints: ["0".repeat(16), "0".repeat(16), "0".repeat(16)] }, NONE), { ok: false, reason: "print-mismatch" });
  assert.deepEqual(planParagraph(m, input(m, [0, 3], "AAA"), NONE), { ok: false, reason: "shape" });
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], ""), NONE), { ok: false, reason: "empty" });
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA 가"), NONE), { ok: false, reason: "glyph-missing", char: "가" });
  const grown = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AAA BBB CCC AAA BBB"), NONE); // 쪽 여유가 있다 — 한 줄 늘어 받는다
  assert.ok(grown.ok && grown.plan !== null && grown.plan.verdict.grown === 1);
});

test("거절: 양쪽 맞춤으로 보이는 문단은 justified", async () => {
  const just = await doc("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC AAA) Tj 0 -12 Td (BBB CCC) Tj 0 -12 Td (AA) Tj ET");
  assert.deepEqual(planParagraph(just, input(just, [0, 1, 2, 3], "AAA"), NONE), { ok: false, reason: "justified" });
});

test("거절: 적용된 가리기 영역에 걸친 줄이 낀 문단은 blocked(redacted) — D35", async () => {
  const m = await doc(PARA);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC"), { ...NONE, redacted: new Set([1]) }), { ok: false, reason: "blocked", line: 1, block: "redacted" });
});
