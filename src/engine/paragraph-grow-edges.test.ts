// src/engine/paragraph-grow-edges.test.ts
// 과제 8 검토 반영: 이웃 글·위젯 겹침 알림(I1 — 바탕만 뺀다), 늘어난 줄의 x(I2), 같은 기준선 부딪힘의 경계(m1)
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyLineEdits, relayoutLine, type PageModel } from "./line-apply.ts";
import { BASELINE_TOL_PT } from "./line-limits.ts";
import { groupLines } from "./line-group.ts";
import { collides } from "./paragraph-grow.ts";
import { planParagraph, type ParagraphInput } from "./paragraph-plan.ts";
import { shapeOf } from "./paragraph-shape.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const input = (m: PageModel, lines: number[], text: string): ParagraphInput => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text });
const FREE = { paint: [], annots: [] };
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET";
const GROW = "AAA BBB CCC AA BBB AAA CCC"; // 한 줄 는다

test("행간이 좁아 늘어난 줄이 아래 글 줄 위에 놓이면 겹침으로 알린다(I1 — 원래 문단 상자에 닿아 있던 이웃 글도 장애물)", async () => {
  // 8pt 행간: 늘어난 줄 기준선 676. 아래 글 "ABC"(기준선 673.5)의 잉크 윗변이 원래 문단 상자 아랫변(681.8)에 닿는다
  const m = await doc("BT /F1 10 Tf 8 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET BT /F1 10 Tf 100 673.5 Td (ABC) Tj ET");
  const abc = m.lines.find((l) => l.text === "ABC")!;
  const r = planParagraph(m, input(m, [0, 1, 2], GROW), FREE);
  assert.ok(r.ok && r.plan !== null && r.plan.verdict.grown === 1);
  assert.equal(r.plan.verdict.overlap, true);
  assert.deepEqual(r.plan.overlaps, [abc.ink]);
});

test("마지막 줄 상자에 0.5pt 걸쳐 아래로 내려가는 위젯도 겹침으로 알린다(I1)", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], GROW), { paint: [], annots: [[90, 655, 300, 674.3]] });
  assert.ok(r.ok && r.plan !== null && r.plan.verdict.overlap);
  assert.deepEqual(r.plan.overlaps, [[90, 655, 300, 674.3]]);
});

test("문단 전체를 덮는 바탕(쪽 전체 칠)은 장애물이 아니다(D18)", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], GROW), { paint: [[0, 0, 612, 792]], annots: [] });
  assert.ok(r.ok && r.plan !== null && r.plan.verdict.grown === 1 && !r.plan.verdict.overlap && r.plan.overlaps.length === 0);
});

test("들여쓴 첫 줄 문단을 늘리면 늘어난 줄은 본문 왼쪽(100)에, 첫 줄은 들여쓴 자리(120)에 있다(I2)", async () => {
  const m = await doc("BT /F1 10 Tf 12 TL 120 700 Td (AAA BBB) Tj -20 -12 Td (CCC AA) Tj T* (BBB) Tj ET");
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA BBB AAA CCC BBB AAA CCC"), FREE);
  assert.ok(r.ok && r.plan !== null && r.plan.verdict.grown >= 1);
  const flow = r.plan.flow, n = flow.length;
  assert.equal(flow[0]!.box[0], 120);
  assert.equal(flow[n - 1]!.box[0], 100); // 늘어난 마지막 줄
  const applied = applyLineEdits(m, r.plan.edits, relayoutLine);
  assert.ok(applied.outcomes.every((o) => o.ok));
  const last = groupLines(applied.after, m.deps.rotate).find((l) => l.text === flow[n - 1]!.text)!;
  assert.equal(applied.after.glyphs[last.first]!.x, 100);
});

test("collides 경계: 기준선 차가 허용 안(0.4·꼭 0.5)이면 부딪힘, 0.6 이면 아니다(m1)", async () => {
  const m = await doc(`${PARA} BT /F1 10 Tf 100 600 Td (ABC) Tj ET`);
  const s = shapeOf(m, [0, 1, 2]);
  assert.ok(s.ok);
  const at = (y: number) => collides(m, s.shape, [{ x: 100, y, width: 18 }]);
  assert.equal(at(600.4), true);
  assert.equal(at(600 - BASELINE_TOL_PT), true);
  assert.equal(at(600.6), false);
  assert.equal(at(599.4), false);
});

test("collides: 같은 기준선이라도 가로로 1.5em 넘게 떨어지면 부딪힘이 아니다, 그 안이면 부딪힘(m1)", async () => {
  const m = await doc(`${PARA} BT /F1 10 Tf 300 600 Td (ABC) Tj ET`); // 다른 글 x 300~318, 틈 문턱 15pt
  const s = shapeOf(m, [0, 1, 2]);
  assert.ok(s.ok);
  assert.equal(collides(m, s.shape, [{ x: 100, y: 600, width: 42 }]), false); // 끝 142 — 285 보다 왼쪽
  assert.equal(collides(m, s.shape, [{ x: 276, y: 600, width: 10 }]), true); // 끝 286 — 285 를 넘는다
  assert.equal(collides(m, s.shape, [{ x: 334, y: 600, width: 10 }]), false); // 시작 334 — 318 + 15 = 333 보다 오른쪽
  assert.equal(collides(m, s.shape, [{ x: 332, y: 600, width: 10 }]), true);
});
