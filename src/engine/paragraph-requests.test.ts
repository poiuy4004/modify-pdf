// 문단 요청(5단계 D 과제 10): paragraph-candidate·paragraph-judge 와 꼴 검사(MALFORMED — stamp 키·상한), 가린 줄(D35), 빈 글(D36).
// 줄 요청에 실은 paragraphs 는 paragraph-line-requests.test.ts 가 본다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PARAGRAPH_CHARS, PARAGRAPH_EDITS_LIMIT, PARAGRAPH_MAX_LINES } from "../core/paragraph-limits.ts";
import type { EngineResponse } from "./protocol.ts";
import { MALFORMED_REQUEST_TEXT } from "./session.ts";
import { paragraphDisplaces } from "./paragraph-requests.ts";
import type { Computed } from "./line-requests.ts";
import { okOf, openTwo, para, REDACT_LINE_1 } from "./test-support/paragraph-session.ts";

const isMalformed = (r: EngineResponse): boolean => !r.ok && r.error.code === "internal" && r.error.message === MALFORMED_REQUEST_TEXT;

test("paragraph-candidate: 누른 줄의 사슬을 답한다, 혼자인 줄은 shape, 없는 줄은 shape, 막힌 줄은 blocked 와 까닭", async () => {
  const { ask } = await openTwo();
  const cand = async (line: number, body: Record<string, unknown> = {}) => okOf(await ask({ type: "paragraph-candidate", sourceId: "a", index: 0, line, ...body }));
  assert.deepEqual(await cand(0), { chain: [0, 1], refusal: null });
  assert.deepEqual(await cand(4), { chain: [4], refusal: "shape" });
  assert.deepEqual(await cand(99), { chain: [], refusal: "shape" });
  const blocked = await openTwo("BT /F1 10 Tf 3 Tr 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj ET");
  assert.deepEqual(okOf(await blocked.ask({ type: "paragraph-candidate", sourceId: "a", index: 0, line: 0 })), { chain: [], refusal: "blocked", block: "invisible" });
  // 줄 번호 꼴이 틀리면 MALFORMED
  assert.ok(isMalformed(await ask({ type: "paragraph-candidate", sourceId: "a", index: 0, line: -1 })));
  assert.ok(isMalformed(await ask({ type: "paragraph-candidate", sourceId: "a", index: 0, line: 0, redactions: "x" })));
});

test("paragraph-judge: 받아지면 판정·다시 나눈 줄·상자, 그대로면 unchanged", async () => {
  const { ask, model } = await openTwo();
  const judge = async (text: string) => okOf<{ ok: boolean; unchanged?: boolean; verdict?: { lines: number }; flow?: { text: string }[] }>(
    await ask({ type: "paragraph-judge", sourceId: "a", index: 0, edit: para(model, [0, 1], text), others: [], lines: [] }));
  const r = await judge("AAA BBB AA");
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.verdict!.lines, 2);
  assert.deepEqual(r.flow!.map((l) => l.text), ["AAA BBB", "AA"]);
  assert.equal(r.unchanged, false);
  const same = await judge("AAA BBB CCC");
  assert.deepEqual([same.ok, same.unchanged], [true, true]);
});

test("paragraph-judge: 이미 받은 줄 편집의 줄을 쓰면 taken, 다른 문단과 함께여도 받아진다", async () => {
  const { ask, model } = await openTwo();
  const line1 = { line: 1, print: model.lines[1]!.print, text: "CC" };
  assert.deepEqual(okOf(await ask({ type: "paragraph-judge", sourceId: "a", index: 0, edit: para(model, [0, 1], "AAA BBB AA"), others: [], lines: [line1] })), { ok: false, reason: "taken", line: 1 });
  const both = okOf<{ ok: boolean }>(await ask({ type: "paragraph-judge", sourceId: "a", index: 0, edit: para(model, [0, 1], "AAA BBB AA"), others: [para(model, [2, 3], "ABC ABC A")], lines: [] }));
  assert.equal(both.ok, true, JSON.stringify(both));
});

test("paragraphDisplaces: 새 문단 없이 받아지던 다른 편집(줄·문단)이 함께면 거절될 때만 참", () => {
  const ok = { ok: true } as const, no = { ok: false, reason: "conflict" } as const;
  const c = (lines: readonly { ok: boolean }[], paras: readonly { ok: boolean }[]) =>
    ({ result: lines.length === 0 ? null : { outcomes: lines }, paragraphs: paras }) as unknown as Computed;
  assert.equal(paragraphDisplaces(c([], [ok, ok]), c([], [ok]), 1), false);
  assert.equal(paragraphDisplaces(c([], [no, ok]), c([], [ok]), 1), true, "문단을 밀어냄");
  assert.equal(paragraphDisplaces(c([], [no, ok]), c([], [no]), 1), false, "새 문단 없이도 거절되던 것");
  assert.equal(paragraphDisplaces(c([no], [ok]), c([ok], []), 0), true, "줄 편집을 밀어냄");
  assert.equal(paragraphDisplaces(c([no], [ok]), c([no], []), 0), false);
});

test("paragraph-judge: 꼴이 틀리면 MALFORMED(줄 하나·지문 수 다름·정리되지 않은 글·others 와 줄 겹침·수 상한·stamp 키)", async () => {
  const { ask, model } = await openTwo();
  const good = para(model, [0, 1], "AAA BBB AA");
  const send = (body: Record<string, unknown>) => ask({ type: "paragraph-judge", sourceId: "a", index: 0, edit: good, others: [], lines: [], ...body });
  const many = Array.from({ length: PARAGRAPH_EDITS_LIMIT + 1 }, (_, i) => ({ lines: [10 + 2 * i, 11 + 2 * i], prints: ["p", "p"], text: "A" }));
  const cases: Record<string, unknown>[] = [
    { edit: { ...good, lines: [0], prints: [good.prints[0]] } },
    { edit: { ...good, prints: [good.prints[0]] } },
    { edit: { ...good, text: "AAA  BBB" } },
    { edit: { ...good, text: " AAA" } },
    { others: [para(model, [1, 2], "CCC AAA")] },
    { others: many },
    { edit: { ...good, lines: Array.from({ length: PARAGRAPH_MAX_LINES + 1 }, (_, i) => i), prints: Array.from({ length: PARAGRAPH_MAX_LINES + 1 }, () => "p") } },
    { edit: { ...good, text: "A".repeat(MAX_PARAGRAPH_CHARS + 1) } },
    { edit: { ...good, stamp: { at: 0 } } },
    { others: [{ ...para(model, [2, 3], "ABC"), stamp: {} }] },
    { lines: [{ line: 4, print: model.lines[4]!.print, text: "CBA", stamp: {} }] },
    { edit: { ...good, lines: [0, 0] } },
    { others: "x" },
    { lines: undefined },
  ];
  for (const body of cases) assert.ok(isMalformed(await send(body)), JSON.stringify(body).slice(0, 120));
  assert.equal((await send({})).ok, true);
});

test("paragraph-judge: 빈 글은 던지지 않고 empty 로 거절한다(D36)", async () => {
  const { ask, model } = await openTwo();
  assert.deepEqual(okOf(await ask({ type: "paragraph-judge", sourceId: "a", index: 0, edit: para(model, [0, 1], ""), others: [], lines: [] })), { ok: false, reason: "empty" });
});

test("가린 줄이 낀 문단은 후보도 판정도 거절한다(D35)", async () => {
  const { ask, model } = await openTwo();
  const redactions = [REDACT_LINE_1];
  assert.deepEqual(okOf(await ask({ type: "paragraph-candidate", sourceId: "a", index: 0, line: 0, redactions })), { chain: [], refusal: "blocked", block: "redacted" });
  const edit = para(model, [0, 1], "AAA BBB AA");
  assert.deepEqual(okOf(await ask({ type: "paragraph-judge", sourceId: "a", index: 0, edit, others: [], lines: [], redactions })), { ok: false, reason: "blocked", line: 1, block: "redacted" });
  assert.equal(okOf<{ ok: boolean }>(await ask({ type: "paragraph-judge", sourceId: "a", index: 0, edit, others: [], lines: [] })).ok, true);
  assert.deepEqual(okOf(await ask({ type: "paragraph-candidate", sourceId: "a", index: 0, line: 0 })), { chain: [0, 1], refusal: null });
});
