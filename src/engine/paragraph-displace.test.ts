// 범인 문단 가리기(5단계 D 과제 9 검토 I1 — 계획 D7)와 줄 편집 결과의 차례(검토 I3)
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PageModel } from "./line-apply.ts";
import { groupLines } from "./line-group.ts";
import { applyWithParagraphs } from "./paragraph-apply.ts";
import type { ParagraphInput } from "./paragraph-plan.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, Z: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const input = (m: PageModel, lines: number[], text: string): ParagraphInput => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text });
const edit = (m: PageModel, line: number, text: string) => ({ line, print: m.lines[line]!.print, text });
const FREE = { paint: [], annots: [] };
const why = (o: { ok: boolean; reason?: string }) => (o.ok ? "ok" : o.reason!);
// 줄 0("AAA BBB")·줄 1("ZZZ")이 한 TJ, 줄 2 "CCC" — 그 아래 다른 블록에 줄 3 "BBB AAA"·줄 4 "CC"
export const SHARED = "BT /F1 10 Tf 100 700 Td [(AAA BBB) -30000 (ZZZ)] TJ 0 -12 Td (CCC) Tj ET BT /F1 10 Tf 100 600 Td (BBB AAA) Tj 0 -12 Td (CC) Tj ET";

test("범인 문단만 conflict 로 빼고 그 뒤의 죄 없는 문단은 받는다(검토 I1)", async () => {
  const m = await doc(SHARED);
  assert.deepEqual(m.lines.map((l) => l.text), ["AAA BBB", "ZZZ", "CCC", "BBB AAA", "CC"]);
  const r = applyWithParagraphs(m, [edit(m, 1, "ZZA")], [input(m, [0, 2], "AAA BB CCC"), input(m, [3, 4], "BBB AAA BB")], FREE);
  assert.deepEqual(r.paragraphs.map(why), ["conflict", "ok"]);
  assert.deepEqual(r.result.outcomes.map(why), ["ok"]);
  assert.deepEqual(groupLines(r.result.after, m.deps.rotate).map((l) => l.text), ["AAA BBB", "ZZA", "CCC", "BBB AAA", "BB"]);
});

test("범인이 앞이 아니어도 가린다: 죄 없는 문단이 먼저 와도 그대로 받는다", async () => {
  const m = await doc(SHARED);
  const r = applyWithParagraphs(m, [edit(m, 1, "ZZA")], [input(m, [3, 4], "BBB AAA BB"), input(m, [0, 2], "AAA BB CCC")], FREE);
  assert.deepEqual(r.paragraphs.map(why), ["ok", "conflict"]);
});

test("줄 편집 결과는 받은 차례 그대로다 — 문단 줄 뒤의 거절되는 줄 편집이 먼저 와도(검토 I3)", async () => {
  const m = await doc("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj 0 -40 Td (BBB AAA) Tj 0 -12 Td (CC) Tj ET BT /F1 10 Tf 300 700 Td (ABC) Tj ET");
  // 줄 4 에 없는 글자(X — 찍힌 글자 집합에 없다)를 넣어 거절, 줄 0 은 받는다. 문단 [2,3] 은 그 사이 줄이다
  const r = applyWithParagraphs(m, [edit(m, 4, "ABX"), edit(m, 0, "AAA BB")], [input(m, [2, 3], "BBB AAA BB")], FREE);
  assert.deepEqual(r.result.outcomes.map(why), ["glyph-missing", "ok"]);
  assert.deepEqual(r.paragraphs.map(why), ["ok"]);
});
