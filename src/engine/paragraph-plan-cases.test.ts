// src/engine/paragraph-plan-cases.test.ts
// 문단 계획의 갈래 시험(과제 7 검토 반영): 들여쓴 첫 줄의 찍는 자리, 지문을 꼴보다 먼저, 닻은 도장이 필요할 때만,
// 옛 ∪ 새 상자, 새 글자 판정, 줄마다 같지만 이은 글과 다른 입력, 길이 상한.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PARAGRAPH_CHARS } from "../core/paragraph-limits.ts";
import { applyLineEdits, relayoutLine, type PageModel } from "./line-apply.ts";
import type { GlyphSource, NewFont } from "./line-encode.ts";
import { planParagraph, type ParagraphInput } from "./paragraph-plan.ts";
import { lineDoc, modelOf, readLineFonts, simpleFont, toUnicodeCMap, type0Font, widthsOf } from "./test-support/line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600, "-": 600, a: 600, b: 600 }, 32, 126);
const doc = async (body: string) => modelOf(await lineDoc([body], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) })));
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET BT /F1 10 Tf 100 600 Td (ABC) Tj ET";
const NONE = { paint: [], annots: [] };
const input = (m: PageModel, lines: number[], text: string): ParagraphInput => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text });

test("들여쓴 첫 줄을 바꾸면 그 줄의 왼쪽 끝(120)에 찍고 판정 상자도 거기다 — 본문 왼쪽 끝(100)이 아니다(검토 I1)", async () => {
  const m = await doc("BT /F1 10 Tf 120 700 Td (AAA BBB) Tj -20 -12 Td (CCC AA CC) Tj 0 -12 Td (BBB) Tj ET");
  const r = planParagraph(m, input(m, [0, 1, 2], "AA BBB CCC AA CC BBB"), NONE);
  assert.ok(r.ok && r.plan !== null);
  assert.deepEqual(r.plan.flow.map((l) => l.text), ["AA BBB", "CCC AA CC", "BBB"]);
  assert.deepEqual(r.plan.edits.map((e) => [e.line, e.text]), [[0, ""], [2, "BBB"]]);
  assert.equal(r.plan.flow[0]!.box[0], 120);
  assert.equal(r.plan.flow[1]!.box[0], 100);
  const stamp = r.plan.edits.at(-1)!.stamp!;
  assert.deepEqual([stamp.glyphs[0]!.x, stamp.glyphs[0]!.y], [120, 700]);
  assert.ok(applyLineEdits(m, r.plan.edits, relayoutLine).outcomes.every((o) => o.ok));
});

test("줄 번호가 밀린 낡은 요청은 꼴 거절이 아니라 print-mismatch(검토 M1)", async () => {
  const m = await doc(PARA);
  const stale = { lines: [1, 2, 3], prints: [0, 1, 2].map((n) => m.lines[n]!.print), text: "AAA" };
  assert.deepEqual(planParagraph(m, stale, NONE), { ok: false, reason: "print-mismatch" });
});

const CROSS = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj 0 -60 Td (AB) Tj ET BT /F1 10 Tf 112 616 Td (C) Tj ET";

test("닻이 없어도 지우기뿐인 계획은 받는다 — 도장 자리가 필요 없다(검토 M3)", async () => {
  const m = await doc(CROSS);
  assert.equal(m.lines[3]!.text, "ABC", "시험의 전제: 줄 3 이 마지막 문단 줄 뒤 ET 를 가로지른다");
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC AA"), NONE);
  assert.ok(r.ok && r.plan !== null);
  assert.deepEqual(r.plan.edits.map((e) => [e.line, e.text, e.stamp !== undefined]), [[2, "", false]]);
});

test("찍을 줄이 있는데 닻이 없으면 no-anchor — line 은 문단 마지막 원본 줄 번호(검토 M3·D37)", async () => {
  const m = await doc(CROSS);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "AAA BBB CC BB BBB"), NONE), { ok: false, reason: "no-anchor", line: 2 });
});

test("문단 상자는 옛 ∪ 새 — 줄이 줄면 아래 변은 지운 옛 마지막 줄의 상자다(검토 M2)", async () => {
  const m = await doc(PARA);
  const r = planParagraph(m, input(m, [0, 1, 2], "AAA BBB CCC"), NONE);
  assert.ok(r.ok && r.plan !== null);
  assert.equal(r.plan.box[1], m.lines[2]!.box[1]);
  assert.ok(r.plan.box[1] < r.plan.flow.at(-1)!.box[1]);
  assert.equal(r.plan.box[3], Math.max(m.lines[0]!.box[3], r.plan.flow[0]!.box[3]));
});

test("새 글자를 찍는 계획의 판정에 새 글자 수와 글꼴 이름이 붙는다(검토 M4)", async () => {
  const m = await doc(PARA);
  const fonts = await readLineFonts((c) => ({ N: type0Font(c, { embedded: true, toUnicode: toUnicodeCMap({ 1: "Q" }, 2) }) }));
  const KEY = "owned:sans-400" as const;
  const source: GlyphSource = { key: KEY, glyphFor: () => ({ id: 9, inked: false, space: true }) };
  const glyph = { fonts: new Map<typeof KEY, NewFont>([[KEY, { font: fonts.N!, name: "MPFg1", codeOf: new Map([[9, 1]]) }]]), source: () => source };
  const font = { key: KEY, tag: "fallback" as const, name: "대체 글꼴" };
  const r = planParagraph({ ...m, glyph }, { ...input(m, [0, 1, 2], "AAA BBB CQ QQ BBB"), font }, NONE);
  assert.ok(r.ok && r.plan !== null);
  assert.deepEqual(r.plan.verdict, { lines: 3, grown: 0, overlap: false, added: 3, fontName: "대체 글꼴" });
  // 글꼴 선택이 없으면 같은 글자는 찍을 수 없다
  assert.equal(planParagraph({ ...m, glyph }, input(m, [0, 1, 2], "AAA BBB CQ QQ BBB"), NONE).ok, false);
});

test("줄마다 글이 같으면 이은 글과 입력이 달라도 계획이 없다(검토 M4 — 하이픈을 빼고 잇는 줄)", async () => {
  const m = await doc("BT /F1 10 Tf 12 TL 100 700 Td (AAA BB-) Tj T* (ba AA) Tj ET");
  assert.deepEqual(m.lines.map((l) => l.text), ["AAA BB-", "ba AA"], "시험의 전제");
  assert.deepEqual(planParagraph(m, input(m, [0, 1], "AAA BB- ba AA"), NONE), { ok: true, plan: null });
});

test("글 상한을 넘으면 too-long(검토 M4)", async () => {
  const m = await doc(PARA);
  assert.deepEqual(planParagraph(m, input(m, [0, 1, 2], "A".repeat(MAX_PARAGRAPH_CHARS + 1)), NONE), { ok: false, reason: "too-long" });
});
