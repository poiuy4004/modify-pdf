// src/engine/paragraph-grow.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLineEdits, relayoutLine, type PageModel } from "./line-apply.ts";
import { groupLines } from "./line-group.ts";
import { beyondPage, intersects, overlapsOf } from "./paragraph-grow.ts";
import { planParagraph, type ParagraphInput } from "./paragraph-plan.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const input = (m: PageModel, lines: number[], text: string): ParagraphInput => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text });
const FREE = { paint: [], annots: [] };
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET";

test("줄이 늘면 같은 간격으로 아래에 찍는다(9.1 D ④) — 기준선 664·652", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC BBB AAA"), FREE);
  assert.ok(r.ok && r.plan !== null);
  assert.deepEqual(r.plan.flow.map((l) => l.text), ["AAA BBB", "CCC AA", "BBB AAA", "CCC BBB", "AAA"]);
  assert.deepEqual(r.plan.verdict, { lines: 5, grown: 2, overlap: false });
  const applied = applyLineEdits(m, r.plan.edits, relayoutLine);
  assert.ok(applied.outcomes.every((o) => o.ok));
  const lines = groupLines(applied.after, m.deps.rotate);
  const y = (text: string): number => applied.after.glyphs[lines.find((l) => l.text === text)!.first]!.y;
  assert.ok(Math.abs(y("CCC BBB") - 664) < 0.1 && Math.abs(y("AAA") - 652) < 0.1);
  assert.equal(applied.after.glyphs[lines.find((l) => l.text === "CCC BBB")!.first]!.x, 100);
});

test("늘어난 줄이 문단 밖 줄과 겹치면 overlap 과 그 상자(D17) — 밀어내지 않는다", async () => {
  const m = await doc(`${PARA} BT /F1 10 Tf 100 660 Td (ABC) Tj ET`); // 늘어난 줄(기준선 664)보다 4pt 아래 — 다른 줄로 읽히지만 상자가 겹친다
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC BBB"), FREE);
  assert.ok(r.ok && r.plan !== null);
  assert.equal(r.plan.verdict.overlap, true);
  assert.equal(r.plan.overlaps.length, 1);
  assert.ok(applyLineEdits(m, r.plan.edits, relayoutLine).outcomes.every((o) => o.ok)); // 겹쳐도 계획은 선다 — 적용은 사용자가 정한다
});

test("늘어난 줄이 문단 밖 글 줄과 같은 기준선에 놓이면 collides 로 거절한다(D32)", async () => {
  const m = await doc(`${PARA} BT /F1 10 Tf 100 664 Td (ABC) Tj ET`);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC BBB"), FREE), { ok: false, reason: "collides" });
});

test("원래 문단 상자와 이미 겹쳐 있던 칠·주석은 장애물이 아니다(D18), 아래의 칠·주석은 겹침이다", async () => {
  const m = await doc(PARA);
  const text = "AAA BBB CCC AA BBB AAA CCC";
  const under = planParagraph(m, input(m, [0, 1, 2], text), { paint: [[90, 660, 300, 720]], annots: [] }); // 문단 바탕 칠
  assert.ok(under.ok && under.plan !== null && !under.plan.verdict.overlap);
  const below = planParagraph(m, input(m, [0, 1, 2], text), { paint: [[90, 655, 300, 668]], annots: [] });
  assert.ok(below.ok && below.plan !== null && below.plan.verdict.overlap);
  const widget = planParagraph(m, input(m, [0, 1, 2], text), { paint: [], annots: [[90, 655, 300, 668]] });
  assert.ok(widget.ok && widget.plan !== null && widget.plan.verdict.overlap);
});

test("상자를 모르는 칠(모든 곳 상자)은 문단 상자와 겹치므로 장애물이 아니다(D18)", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC"), { paint: [[-Infinity, -Infinity, Infinity, Infinity]], annots: [] });
  assert.ok(r.ok && r.plan !== null && r.plan.verdict.grown === 1 && !r.plan.verdict.overlap && r.plan.overlaps.length === 0);
});

test("쪽 상자 아래로 넘으면 page-end 로 거절한다", async () => {
  const m = await doc("BT /F1 10 Tf 12 TL 100 30 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET"); // 마지막 기준선 6
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC BBB"), FREE), { ok: false, reason: "page-end" });
});

test("순수 함수: intersects·beyondPage·overlapsOf", () => {
  assert.equal(intersects([0, 0, 10, 10], [10, 0, 20, 10]), false); // 맞닿음은 겹침이 아니다
  assert.equal(intersects([0, 0, 10, 10], [9, 9, 20, 20]), true);
  assert.equal(beyondPage([10, -1, 20, 5], [0, 0, 100, 100]), true);
  assert.equal(beyondPage([10, 1, 20, 5], [0, 0, 100, 100]), false);
  assert.deepEqual(overlapsOf([[0, 0, 10, 10]], [[5, 5, 6, 6], [50, 50, 60, 60]]), [[5, 5, 6, 6]]);
});

test("원래 줄 자리에 찍는 줄이 같은 기준선의 문단 밖 글과 닿으면 overprint 로 거절한다(D37)", async () => {
  // 둘째 줄(기준선 688) 오른쪽 x 150 에 다른 글 — 둘째 줄이 길어지면(100~142) 1.5em(15pt) 안에 닿는다
  const m = await doc("BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CC) Tj T* (BBB) Tj ET BT /F1 10 Tf 150 688 Td (ABC) Tj ET");
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC AAAA BBB"), FREE), { ok: false, reason: "overprint" });
});

test("빈 글은 empty, 적용된 가리기 영역에 걸친 줄이 낀 문단은 blocked(redacted) — D35·D36", async () => {
  const m = await doc(PARA);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], ""), FREE), { ok: false, reason: "empty" });
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC"), { ...FREE, redacted: new Set([1]) }), { ok: false, reason: "blocked", line: 1, block: "redacted" });
});
