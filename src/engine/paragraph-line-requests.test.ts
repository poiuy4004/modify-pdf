// 줄 요청 넷(line-info·line-judge·line-replace·image-judge)이 싣는 paragraphs·redactions(5단계 D 과제 10 — 계획 D35·F4, GC16·GC19)와 문단 요청의 취소.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PARAGRAPH_CHARS } from "../core/paragraph-limits.ts";
import { computeLines } from "./line-requests.ts";
import type { EngineResponse } from "./protocol.ts";
import { MALFORMED_REQUEST_TEXT } from "./session.ts";
import { okOf, openTwo, para, REDACT_LINE_1, twoShelf } from "./test-support/paragraph-session.ts";

type Line = { line: number; text: string; block: string | null; box: number[]; verdict: unknown; paragraph?: number };
type Info = { lines: Line[]; block: string | null; paragraphs?: { lines: number[]; flow: { text: string }[] }[] };
const isMalformed = (r: EngineResponse): boolean => !r.ok && r.error.code === "internal" && r.error.message === MALFORMED_REQUEST_TEXT;
// 줄 0("AAA BBB")·줄 1("ZZZ")이 한 TJ, 줄 2 "CCC" — 문단 [0,2] 는 줄 1 의 편집과 부딪힌다(paragraph-displace.test.ts 의 SHARED)
const SHARED = "BT /F1 10 Tf 100 700 Td [(AAA BBB) -30000 (ZZZ)] TJ 0 -12 Td (CCC) Tj ET BT /F1 10 Tf 100 600 Td (BBB AAA) Tj 0 -12 Td (CC) Tj ET";

test("line-info: paragraphs 를 실으면 문단에 든 줄에 paragraph 가, 쪽에 paragraphs 가 온다. 싣지 않으면 키가 없다(GC16)", async () => {
  const { ask, model } = await openTwo();
  const base = { type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] };
  const info = okOf<Info>(await ask({ ...base, paragraphs: [para(model, [0, 1], "AAA BBB AA")] }));
  assert.deepEqual(info.lines.map((l) => l.paragraph), [0, 0, undefined, undefined, undefined]);
  assert.deepEqual(info.paragraphs!.map((p) => [p.lines, p.flow.map((f) => f.text)]), [[[0, 1], ["AAA BBB", "AA"]]]);
  const plain = await ask(base);
  assert.ok(!JSON.stringify(plain).includes("paragraph"));
  assert.deepEqual(okOf(plain), okOf(await ask({ ...base, paragraphs: [] })), "빈 목록도 지금과 같다");
  const same = okOf<Info>(await ask({ ...base, paragraphs: [para(model, [0, 1], "AAA BBB CCC")] }));
  assert.ok(!JSON.stringify(same).includes("paragraph"), "그대로인 문단은 달지 않는다");
});

test("고친 문단을 가리면 줄 정보에 그 문단의 글이 없다(D35)", async () => {
  const { ask, model } = await openTwo();
  const info = okOf<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [], paragraphs: [para(model, [0, 1], "AAA BBB AA")], redactions: [REDACT_LINE_1] }));
  assert.equal(Object.hasOwn(info, "paragraphs"), false);
  assert.deepEqual([info.lines[1]!.block, info.lines[1]!.text], ["redacted", ""]);
  assert.equal(Object.hasOwn(info.lines[0]!, "paragraph"), false);
  assert.ok(!JSON.stringify(info).includes('"AA"'));
});

test("문단 도장이 든 결과로 지은 줄 정보: 문단 줄은 원본 글, 문단 밖 줄(같은 쪽의 줄 편집 포함)은 문단이 없을 때와 같다", async () => {
  const { ask, model } = await openTwo();
  const edits = [{ line: 2, print: model.lines[2]!.print, text: "ABC CBA" }, { line: 4, print: model.lines[4]!.print, text: "CBA" }];
  const base = { type: "line-info", sourceId: "a", index: 0, rotation: 0, edits };
  const withP = okOf<Info>(await ask({ ...base, paragraphs: [para(model, [0, 1], "AAA BBB AA")] }));
  const without = okOf<Info>(await ask(base));
  assert.deepEqual(withP.lines.slice(2), without.lines.slice(2));
  assert.deepEqual(withP.lines.slice(0, 2).map((l) => [l.text, l.verdict]), [["AAA BBB", null], ["CCC", null]]);
  assert.deepEqual(without.lines.slice(0, 2), withP.lines.slice(0, 2).map(({ paragraph: _, ...l }) => l));
});

test("line-info·line-judge·line-replace·image-judge: paragraphs 의 stamp 키·넘는 글은 MALFORMED", async () => {
  const { ask, model } = await openTwo();
  const p = para(model, [0, 1], "AAA BBB AA");
  const edit = { line: 4, print: model.lines[4]!.print, text: "CBA" };
  const reqs = [
    { type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] },
    { type: "line-judge", sourceId: "a", index: 0, edit, others: [] },
    { type: "line-replace", sourceId: "a", index: 0, rotation: 0, query: "ABC", replacement: "CBA", edits: [], judge: true },
    { type: "image-judge", sourceId: "a", index: 0, lines: [], images: [{ draw: 0, print: "0123456789abcdef", removed: true }], target: 0, others: [], order: [0] },
  ];
  for (const r of reqs) {
    assert.ok(isMalformed(await ask({ ...r, paragraphs: [{ ...p, stamp: { at: 1 } }] })), r.type);
    assert.ok(isMalformed(await ask({ ...r, paragraphs: [{ ...p, text: "A".repeat(MAX_PARAGRAPH_CHARS + 1) }] })), r.type);
    assert.ok(isMalformed(await ask({ ...r, paragraphs: "x" })), r.type);
  }
  assert.ok(isMalformed(await ask({ type: "line-judge", sourceId: "a", index: 0, edit, others: [], redactions: "x" })));
  assert.ok(isMalformed(await ask({ ...reqs[3]!, redactions: [[1, 2]] })));
});

test("line-judge: paragraphs 에 든 줄의 줄 편집은 conflict, 받아진 문단을 밀어내는 줄 편집도 conflict", async () => {
  const { ask, model } = await openTwo();
  const p = para(model, [0, 1], "AAA BBB AA");
  assert.deepEqual(okOf(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 1, print: model.lines[1]!.print, text: "CC" }, others: [], paragraphs: [p] })), { ok: false, reason: "conflict" });
  const shared = await openTwo(SHARED);
  const m = shared.model;
  const zza = { line: 1, print: m.lines[1]!.print, text: "ZZA" };
  const judge = (paragraphs?: unknown) => shared.ask({ type: "line-judge", sourceId: "a", index: 0, edit: zza, others: [], ...(paragraphs !== undefined ? { paragraphs } : {}) });
  assert.equal(okOf<{ ok: boolean }>(await judge()).ok, true);
  assert.deepEqual(okOf(await judge([para(m, [0, 2], "AAA BB CCC")])), { ok: false, reason: "conflict" });
});

test("line-replace: 문단에 든 줄의 바꾸기와 받아진 문단을 밀어내는 바꾸기는 conflict", async () => {
  const { ask, model } = await openTwo(SHARED);
  const p = para(model, [0, 2], "AAA BB CCC");
  const replace = (query: string, replacement: string, paragraphs?: unknown) => ask({
    type: "line-replace", sourceId: "a", index: 0, rotation: 0, query, replacement, edits: [], judge: true, ...(paragraphs !== undefined ? { paragraphs } : {}),
  });
  type R = { places: { line: number; outcome: { ok: boolean; reason?: string } }[]; changes: unknown };
  const inPara = okOf<R>(await replace("CCC", "CBA", [p]));
  assert.deepEqual(inPara.places.map((x) => [x.line, x.outcome]), [[2, { ok: false, reason: "conflict" }]]);
  assert.deepEqual(okOf<R>(await replace("ZZZ", "ZZA")).places.map((x) => x.outcome.ok), [true]);
  assert.deepEqual(okOf<R>(await replace("ZZZ", "ZZA", [p])).places.map((x) => x.outcome), [{ ok: false, reason: "conflict" }]);
  assert.deepEqual(okOf<R>(await replace("CC", "CB", [p])).places.map((x) => [x.line, x.outcome.ok]), [[2, false], [4, true]], "문단 밖의 바꾸기는 받는다");
});

test("line-judge·image-judge: 가린 문단이 있는 쪽은 redactions 를 실어야 저장과 같은 계산이다(F4 — GC19)", async () => {
  const { ask, model } = await openTwo();
  const p = para(model, [0, 1], "AAA BBB AA");
  const edit = { line: 4, print: model.lines[4]!.print, text: "CBA" };
  assert.equal(okOf<{ ok: boolean }>(await ask({ type: "line-judge", sourceId: "a", index: 0, edit, others: [], paragraphs: [p], redactions: [REDACT_LINE_1] })).ok, true);
  const lines = await twoShelf();
  const hidden = await computeLines(lines, 0, [edit], undefined, [p], [REDACT_LINE_1]);
  const open = await computeLines(lines, 0, [edit], undefined, [p], []);
  assert.deepEqual([hidden.paragraphs[0]!.ok, open.paragraphs[0]!.ok], [false, true]);
  const body = { type: "image-judge", sourceId: "a", index: 0, lines: [edit], images: [{ draw: 0, print: "0123456789abcdef", removed: true }], target: 0, others: [], order: [0], paragraphs: [p] };
  for (const extra of [{ redactions: [REDACT_LINE_1] }, {}]) assert.ok(!isMalformed(await ask({ ...body, ...extra })));
});

test("line-judge 요청: 가린 문단은 redactions 를 실으면 함께 계산에서 빠져 밀어냄이 아니다 — 싣지 않으면 conflict(F4 — 검토 I1, M11)", async () => {
  const { ask, model: m } = await openTwo(SHARED);
  const zza = { line: 1, print: m.lines[1]!.print, text: "ZZA" };
  const p = para(m, [0, 2], "AAA BB CCC");
  const judge = (more: Record<string, unknown>) => ask({ type: "line-judge", sourceId: "a", index: 0, edit: zza, others: [], paragraphs: [p], ...more });
  assert.equal(okOf<{ ok: boolean }>(await judge({ redactions: [REDACT_LINE_1] })).ok, true);
  assert.deepEqual(okOf(await judge({})), { ok: false, reason: "conflict" });
});

// 문단 도장은 ET 끝에 끼운다. "ET/Im0 Do" 의 그림을 옮기면(delta) 같은 자리(Do 앞)에 "q cm" 을 끼우므로 두 끼워 넣기가 부딪힌다(image-edit-overlap.ts clash)
const ET_IMAGE = "BT /F1 10 Tf 100 700 Td (AAA BBB) Tj 0 -12 Td (CCC) Tj ET/Im0 Do";

test("image-judge 요청: 문단의 도장과 겹치는 그림 편집은 paragraphs 를 실으면 line-overlap, 가린 문단(redactions)이면 받는다(F4 — 검토 I1, M9·M10)", async () => {
  const { ask, model } = await openTwo(ET_IMAGE, true);
  const draws = okOf<{ draws: { print: string }[] }>(await ask({ type: "image-draws", sourceId: "a", index: 0 }));
  const move = { draw: 0, print: draws.draws[0]!.print, delta: [1, 0, 0, 1, 5, 5] };
  const p = para(model, [0, 1], "AAA BBB AA");
  const judge = (more: Record<string, unknown>) => ask({ type: "image-judge", sourceId: "a", index: 0, lines: [], images: [move], target: 0, others: [], order: [0], ...more });
  assert.deepEqual(okOf(await judge({})), { ok: true, sharedElsewhere: false });
  assert.deepEqual(okOf(await judge({ paragraphs: [p] })), { ok: false, why: "line-overlap" });
  assert.deepEqual(okOf(await judge({ paragraphs: [p], redactions: [REDACT_LINE_1] })), { ok: true, sharedElsewhere: false }, "가린 문단은 도장을 찍지 않는다(D35)");
  assert.deepEqual(okOf(await judge({ paragraphs: [para(model, [0, 1], "AAA BBB CCC")] })), { ok: true, sharedElsewhere: false }, "그대로인 문단은 패치가 없다");
});

test("문단 요청도 줄 요청처럼 그만둘 수 있다: 차례를 기다리는 사이 그만두면 cancelled", async () => {
  const { send, cancel, model } = await openTwo();
  const a = send({ type: "paragraph-judge", sourceId: "a", index: 0, edit: para(model, [0, 1], "AAA BBB AA"), others: [], lines: [] });
  const b = send({ type: "paragraph-candidate", sourceId: "a", index: 0, line: 0 });
  cancel(a.id);
  cancel(b.id);
  for (const r of [await a.reply, await b.reply]) assert.equal(r.ok === false && r.error.code, "cancelled");
});
