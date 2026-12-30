// 함께 계산의 조정자 판정(5단계 D 과제 9): 문단은 통째로(도장 확인 실패면 지우기도 쓰지 않는다), 계획은 서도 적용이 거절하면 거절,
// 그대로인 마지막 줄의 도장 편집과 줄 편집의 부딪힘, 문단이 이미 받은 줄 편집을 밀어내면 conflict(D7), 겹침 장애물은 문단 전체를 덮는 바탕만 뺀다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { PageModel } from "./line-apply.ts";
import { groupLines } from "./line-group.ts";
import { applyWithParagraphs } from "./paragraph-apply.ts";
import { planParagraph, type ParagraphInput } from "./paragraph-plan.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, Z: 600, " ": 600 }, 32, 126);
const fonts = (c: Parameters<typeof simpleFont>[0]) => ({ F1: simpleFont(c, { widths: W, embedded: true }) });
const doc = async (body: string) => modelOf(await lineDoc([body], fonts));
const input = (m: PageModel, lines: number[], text: string): ParagraphInput => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text });
const FREE = { paint: [], annots: [] };
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj";
const texts = (m: PageModel, r: ReturnType<typeof applyWithParagraphs>) => groupLines(r.result.after, m.deps.rotate).map((l) => l.text);

test("통째로: ET 앞 gs 가 채움 알파를 바꿔(ca 0.2) 도장 확인이 거절되면 지우기도 쓰지 않는다 — verify, 내용은 원본 그대로", async () => {
  const pdf = await lineDoc([`${PARA} /GS1 gs ET`], fonts);
  pdf.getPage(0).node.Resources()!.set(PDFName.of("ExtGState"), pdf.context.obj({ GS1: { Type: "ExtGState", ca: 0.2 } }));
  const m = await modelOf(await PDFDocument.load(await pdf.save({ useObjectStreams: false }), { updateMetadata: false }));
  const p = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC BB BBB"), FREE);
  assert.ok(p.ok && p.plan !== null && p.plan.edits.some((e) => e.text === "" && e.stamp === undefined), "지우기 편집이 따로 있는 계획");
  const r = applyWithParagraphs(m, [], [input(m, [0, 1, 2], "AAA BBB CC BB BBB")], FREE);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "verify", line: 2 }]);
  assert.deepEqual(r.result.content, m.content);
  assert.deepEqual(texts(m, r), ["AAA BBB", "CCC AA", "BBB"]);
});

test("통째로: ET 자리에 글자 클립(Tr 7)이 걸리면 verify, 지운 줄 없이 원본 그대로", async () => {
  const m = await doc(`${PARA} 7 Tr 0 -60 Td (ABC) Tj ET`);
  const r = applyWithParagraphs(m, [], [input(m, [0, 1, 2], "AAA BBB CC BB BBB")], FREE);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "verify", line: 2 }]);
  assert.deepEqual(r.result.content, m.content);
});

for (const [name, tail] of [["기준선이 0.8pt 어긋남(ET 앞 cm)", "1 0 0 1 0 0.8 cm"], ["마지막 찍기 뒤·ET 앞 W n", "0 0 600 800 re W n"]] as const) {
  test(`계획은 서도 적용이 거절하면 거절이다: ${name} → verify`, async () => {
    const m = await doc(`BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj ${tail} ET`);
    const p = planParagraph(m, input(m, [0, 1], "AAA BBB AA"), FREE);
    assert.ok(p.ok && p.plan !== null, "계획은 선다");
    const r = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA BBB AA")], FREE);
    assert.deepEqual(r.paragraphs, [{ ok: false, reason: "verify", line: 1 }]);
    assert.deepEqual(r.result.content, m.content);
  });
}

test("그대로인 마지막 줄의 도장 편집(글이 같은 편집)과 같은 줄의 줄 편집이 부딪히면 문단은 taken, 줄 편집은 받는다", async () => {
  const m = await doc("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj ET BT /F1 10 Tf 300 700 Td (ABC) Tj ET");
  const p = planParagraph(m, input(m, [0, 1], "AAA BB CCC"), FREE);
  assert.ok(p.ok && p.plan !== null);
  assert.deepEqual(p.plan.edits.map((e) => [e.line, e.text, e.stamp !== undefined]), [[0, "", false], [1, "CCC", true]], "줄 1 은 그대로 — 도장만 싣는다");
  const r = applyWithParagraphs(m, [{ line: 1, print: m.lines[1]!.print, text: "CCA" }], [input(m, [0, 1], "AAA BB CCC")], FREE);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "taken", line: 1 }]);
  assert.equal(r.result.outcomes[0]!.ok, true);
  assert.ok(texts(m, r).includes("CCA") && texts(m, r).includes("AAA BBB"));
});

test("문단이 이미 받은 줄 편집을 밀어내면(한 TJ 를 함께 쓰는 줄) 문단을 conflict 로 빼고 줄 편집을 받는다(D7)", async () => {
  // 줄 0("AAA BBB")과 줄 1("ZZZ")이 한 TJ 다. 문단의 줄 0 지우기가 그 명령의 짜임을 바꿔 줄 1 편집이 줄 차례에서 conflict 가 된다
  const m = await doc("BT /F1 10 Tf 100 700 Td [(AAA BBB) -30000 (ZZZ)] TJ 0 -12 Td (CCC) Tj ET");
  assert.deepEqual(m.lines.map((l) => l.text), ["AAA BBB", "ZZZ", "CCC"]);
  const line = { line: 1, print: m.lines[1]!.print, text: "ZZA" };
  const r = applyWithParagraphs(m, [line], [input(m, [0, 2], "AAA BB CCC")], FREE);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "conflict" }]);
  assert.equal(r.result.outcomes[0]!.ok, true);
  assert.deepEqual(texts(m, r), ["AAA BBB", "ZZA", "CCC"]);
});

test("겹침 장애물(과제 8 판정): 원래 문단 상자 전체를 덮는 바탕은 빼고, 늘어난 줄에 일부만 닿는 칠은 겹침으로 알린다", async () => {
  const m = await doc("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj ET");
  const longer = [input(m, [0, 1], "AAA BBB CCC AAA BBB")];
  const backdrop = applyWithParagraphs(m, [], longer, { paint: [[90, 600, 200, 720]], annots: [] });
  assert.ok(backdrop.paragraphs[0]!.ok && backdrop.paragraphs[0]!.verdict.grown === 1 && !backdrop.paragraphs[0]!.verdict.overlap, JSON.stringify(backdrop.paragraphs));
  const partial = applyWithParagraphs(m, [], longer, { paint: [], annots: [[100, 672, 120, 680]] });
  const o = partial.paragraphs[0]!;
  assert.ok(o.ok && o.verdict.overlap && o.overlaps.length === 1, JSON.stringify(o));
  assert.deepEqual(o.overlaps[0], [100, 672, 120, 680]);
});
