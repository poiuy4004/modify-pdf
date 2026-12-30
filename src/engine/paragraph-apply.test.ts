// src/engine/paragraph-apply.test.ts
// 줄 편집과 문단 편집의 함께 계산(5단계 D 과제 9 — 계획 D7·D35·D37, GC16·GC19)
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PageModel } from "./line-apply.ts";
import { groupLines } from "./line-group.ts";
import { applyWithParagraphs } from "./paragraph-apply.ts";
import type { ParagraphInput } from "./paragraph-plan.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const input = (m: PageModel, lines: number[], text: string): ParagraphInput => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text });
const FREE = { paint: [], annots: [] };
const TWO = "BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj 0 -40 Td (BBB AAA) Tj 0 -12 Td (CC) Tj ET BT /F1 10 Tf 300 700 Td (ABC) Tj ET";

test("문단 둘과 줄 편집 하나를 함께 계산하면 모두 받아진다", async () => {
  const m = await doc(TWO);
  const line = { line: 4, print: m.lines[4]!.print, text: "CBA" };
  const r = applyWithParagraphs(m, [line], [input(m, [0, 1], "AAA BBB AA"), input(m, [2, 3], "BBB AAA BB")], FREE);
  assert.deepEqual(r.result.outcomes.map((o) => o.ok), [true]);
  assert.deepEqual(r.paragraphs.map((p) => p.ok), [true, true]);
  assert.deepEqual(groupLines(r.result.after, m.deps.rotate).map((l) => l.text).sort(), ["AA", "AAA BBB", "BB", "BBB AAA", "CBA"].sort());
});

test("문단이 없으면 줄 편집만의 계산과 바이트까지 같다(GC16)", async () => {
  const m = await doc(TWO);
  const line = { line: 4, print: m.lines[4]!.print, text: "CBA" };
  const { applyLineFormats } = await import("./line-format-apply.ts");
  const { relayoutLine } = await import("./line-apply.ts");
  assert.deepEqual(applyWithParagraphs(m, [line], [], FREE).result.content, applyLineFormats(m, [line], relayoutLine).content);
});

test("문단의 줄에 줄 편집이 걸려 있으면 그 문단은 taken, 줄 편집은 그대로 받는다", async () => {
  const m = await doc(TWO);
  const r = applyWithParagraphs(m, [{ line: 1, print: m.lines[1]!.print, text: "CC" }], [input(m, [0, 1], "AAA BBB AA")], FREE);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "taken", line: 1 }]);
  assert.equal(r.result.outcomes[0]!.ok, true);
});

test("두 문단이 한 줄을 함께 쓰면 뒤 문단이 taken", async () => {
  const m = await doc("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC AA) Tj 0 -12 Td (BBB) Tj ET");
  const r = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA BBB CC"), input(m, [1, 2], "CCC BB")], FREE);
  assert.deepEqual(r.paragraphs.map((p) => (p.ok ? "ok" : p.reason)), ["ok", "taken"]);
});

test("지우기를 4단계가 거절하면 erase-refused 와 그 줄·까닭, 다른 문단은 그대로 받는다", async () => {
  // 둘째 문단의 지울 줄이 ' 연산자 줄(quote-op)이다 — 스크래치에서 planLineEdit(줄 3, "") 가 quote-op 으로 거절함을 확인했다
  const m = await doc("BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj 0 -40 Td (BBB AAA) Tj (CC) ' ET");
  const r = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA BBB AA"), input(m, [2, 3], "BBB AAA BB")], FREE);
  assert.equal(r.paragraphs[0]!.ok, true);
  const second = r.paragraphs[1]!;
  assert.ok(!second.ok && second.reason === "erase-refused" && second.line === 3 && second.lineReason === "quote-op", JSON.stringify(second));
  // 빠진 문단의 줄은 하나도 지워지지 않았다(통째로 — 변이 P-k)
  assert.ok(groupLines(r.result.after, m.deps.rotate).some((l) => l.text === "BBB AAA"));
});

test("그대로인 문단은 unchanged 로 받고 내용을 바꾸지 않는다", async () => {
  const m = await doc(TWO);
  const r = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA BBB CCC")], FREE);
  assert.ok(r.paragraphs[0]!.ok && r.paragraphs[0]!.unchanged);
  assert.equal(r.result.content, m.content);
});

test("까닭을 가른다(D37): 도장 확인이 어긋나면 verify, 지우기 계획의 거절만 erase-refused — line 은 원본 줄 번호", async () => {
  // 찍기 명령 뒤·ET 앞에 cm 이 있어 ET 자리의 CTM 이 본뜬 글자 때와 다르다 → 찍은 글자의 원점이 어긋나 도장 확인이 거절한다
  const m = await doc("BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj 2 0 0 2 0 0 cm ET");
  const r = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA BBB AA")], FREE);
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "verify", line: 1 }]);
  assert.equal(r.result.content, m.content);
});

test("적용된 가리기 영역에 걸친 줄이 낀 문단은 blocked(redacted)로 빠지고 줄 편집은 그대로 받는다(D35)", async () => {
  const m = await doc(TWO);
  const r = applyWithParagraphs(m, [{ line: 4, print: m.lines[4]!.print, text: "CBA" }], [input(m, [0, 1], "AAA BBB AA")], { ...FREE, redacted: new Set([1]) });
  assert.deepEqual(r.paragraphs, [{ ok: false, reason: "blocked", line: 1, block: "redacted" }]);
  assert.equal(r.result.outcomes[0]!.ok, true);
});

test("새 줄 상자가 적용된 가리기 영역에 닿으면 줄이 걸치지 않아도 blocked(redacted) — 저장 길에서 잘리지 않게(D35)", async () => {
  const m = await doc(TWO);
  const box = m.lines[1]!.box;
  const area = [box[2] + 1, box[1], box[2] + 60, box[3]] as const; // 둘째 줄 오른쪽 빈 자리
  const far = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA BBB AA")], { ...FREE, areas: [[500, 100, 520, 120]] });
  assert.equal(far.paragraphs[0]!.ok, true);
  const near = applyWithParagraphs(m, [], [input(m, [0, 1], "AAA CCC BBB AA")], { ...FREE, areas: [area] });
  assert.deepEqual(near.paragraphs, [{ ok: false, reason: "blocked", line: 0, block: "redacted" }]);
});
