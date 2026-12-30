// 줄 고치기 흐름을 실제 엔진 세션으로(4단계 A 최종 검토 I1): 한 찍기 명령(TJ)을 두 줄이 나눠 쓸 때 두 줄을 차례로 고치면 뒤에 고친 편집이
// conflict 로 거절되고 상태에는 먼저 받은 편집만 남는다 — 그래서 그 쪽의 미리보기·저장이 막히지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineEditsOn } from "../core/line-edits.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import { EMPTY_ASSETS } from "../engine/protocol.ts";
import { harness, SessionTransport } from "../engine/test-support/fake-transport.ts";
import { lineDoc, simpleFont, widthsOf } from "../engine/test-support/line-docs.ts";
import { createLineFlow } from "./line-flow.ts";
import { createLineInfoStore } from "./line-info-store.ts";
import { openedStore } from "./test-support/object-fixtures.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, D: 600, " ": 300 }, 32, 126);

test("두 줄이 한 TJ 를 나눠 쓸 때: 뒤 줄을 먼저 고친 뒤 앞 줄을 고치면 앞 줄이 conflict, 상태에는 뒤 줄 편집만, 미리보기·저장이 된다", async () => {
  const doc = await lineDoc([["BT /F1 10 Tf 100 700 Td [(AB) -30000 (CD)] TJ ET BT /F1 10 Tf 50 50 Td (ABCD ) Tj ET"]], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const bytes = await doc.save({ useObjectStreams: false });
  const { client } = harness({ make: () => new SessionTransport() });
  await client.open("a", bytes.slice().buffer as ArrayBuffer);
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 1 }));
  const flow = createLineFlow({ store, engine: client, infos: createLineInfoStore() });
  const present = () => store.getState().doc!.history.present;
  const page = present().order[0]!;
  const entry = await flow.load(page);
  assert.equal(entry.status, "ready");
  const lines = entry.status === "ready" ? entry.info.lines : [];
  assert.deepEqual(lines.map((l) => l.text).slice(0, 2), ["AB", "CD"]);
  const second = await flow.finish(page, lines[1]!, "C D");
  assert.equal(second.ok, true, JSON.stringify(second));
  const first = await flow.finish(page, lines[0]!, "AB C");
  assert.deepEqual(first, { ok: false, reason: "conflict" });
  assert.deepEqual(lineEditsOn(present(), page).map((e) => [e.line, e.text]), [[1, "C D"]]);
  // 미리보기·저장이 그 상태를 받는다(고치기 전에는 두 편집이 모두 상태에 있어 line-edit-refused 로 막혔다)
  await client.preview(present(), EMPTY_ASSETS);
  const built = await client.build(present(), undefined, EMPTY_ASSETS);
  assert.ok(built.bytes.byteLength > 0);
  flow.dispose();
});

test("서식이 끝까지 간다(4단계 B 과제 8 — 과제 1 Minor 5): 서식 없는 끝내기는 format 키 없이, 서식 끝내기·줄 층 서식·되돌리기 연쇄가 실제 엔진을 지나 미리보기·저장된다", async () => {
  const doc = await lineDoc([["BT /F1 10 Tf 100 700 Td (ABCD) Tj ET BT /F1 10 Tf 100 600 Td (ABCD) Tj ET BT /F1 10 Tf 100 500 Td (ABCD) Tj ET"]], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const bytes = await doc.save({ useObjectStreams: false });
  const { client } = harness({ make: () => new SessionTransport() });
  await client.open("a", bytes.slice().buffer as ArrayBuffer);
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 1 }));
  const flow = createLineFlow({ store, engine: client, infos: createLineInfoStore() });
  const present = () => store.getState().doc!.history.present;
  const page = present().order[0]!;
  const entry = await flow.load(page);
  const lines = entry.status === "ready" ? entry.info.lines : [];
  assert.equal(lines.length, 3);
  // 서식 자리에 undefined 를 명시해 넘겨도 엔진이 MALFORMED 로 던지지 않는다
  assert.equal((await flow.finish(page, lines[0]!, "ABC", undefined, undefined)).ok, true);
  assert.equal(Object.hasOwn(lineEditsOn(present(), page)[0]!, "format"), false);
  const red = await flow.finish(page, lines[1]!, "ABCD", undefined, { color: "#ff0000" });
  assert.equal(red.ok, true, JSON.stringify(red));
  const bold = await flow.format(page, lines[2]!, { bold: true });
  assert.equal(bold.ok, true, JSON.stringify(bold));
  assert.deepEqual(lineEditsOn(present(), page).map((e) => [e.line, e.text, e.format ?? null, e.verdict.tags]), [
    [0, "ABC", null, ["erased"]], [1, "ABCD", { color: "#ff0000" }, []], [2, "ABCD", { bold: true }, ["bold"]],
  ]);
  await client.preview(present(), EMPTY_ASSETS);
  assert.ok((await client.build(present(), undefined, EMPTY_ASSETS)).bytes.byteLength > 0);
  // 되돌리기 연쇄: 남는 두 편집을 실제 줄 정보로 다시 판정하고 둘 다 남긴다(한 칸)
  const past = store.getState().doc!.history.past.length;
  await flow.revert(page, 0);
  assert.deepEqual(lineEditsOn(present(), page).map((e) => e.line), [1, 2]);
  assert.equal(store.getState().doc!.history.past.length, past + 1);
  assert.equal(store.getState().lineStatus?.text, "줄을 원래대로 돌렸습니다");
  assert.ok((await client.build(present(), undefined, EMPTY_ASSETS)).bytes.byteLength > 0);
  flow.dispose();
});

test("편집을 빼는 길 모두가 실제 엔진으로 남는 편집을 다시 묶는다 — 원본대로 다시 친 줄·서식을 지운 줄, 그 뒤 저장이 된다(과제 8 수정 1 I1)", async () => {
  const doc = await lineDoc([["BT /F1 10 Tf 100 700 Td (ABCD) Tj ET BT /F1 10 Tf 100 600 Td (ABCD) Tj ET BT /F1 10 Tf 100 500 Td (ABCD) Tj ET"]], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const bytes = await doc.save({ useObjectStreams: false });
  const { client } = harness({ make: () => new SessionTransport() });
  await client.open("a", bytes.slice().buffer as ArrayBuffer);
  let infoCalls = 0;
  const engine = { ...client, lineInfo: (...a: Parameters<typeof client.lineInfo>) => (infoCalls++, client.lineInfo(...a)) };
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 1 }));
  const flow = createLineFlow({ store, engine, infos: createLineInfoStore() });
  const present = () => store.getState().doc!.history.present;
  const page = present().order[0]!;
  const entry = await flow.load(page);
  const lines = entry.status === "ready" ? entry.info.lines : [];
  assert.equal((await flow.finish(page, lines[0]!, "ABC")).ok, true);
  assert.equal((await flow.format(page, lines[1]!, { color: "#ff0000" })).ok, true);
  assert.equal((await flow.format(page, lines[2]!, { bold: true })).ok, true);
  // ① 원본대로 다시 친다 → 엔진 unchanged → 남는 두 편집을 실제 줄 정보로 다시 판정해 한 칸
  const before = infoCalls;
  const same = await flow.finish(page, lines[0]!, "ABCD");
  assert.equal(same.ok && same.unchanged, true, JSON.stringify(same));
  assert.equal(infoCalls, before + 1);
  assert.deepEqual(lineEditsOn(present(), page).map((e) => e.line), [1, 2]);
  // ② 서식만 있던 줄의 서식을 지운다 → unchanged → 남는 한 편집을 다시 판정
  const cleared = await flow.format(page, lines[1]!, undefined);
  assert.equal(cleared.ok && cleared.unchanged, true, JSON.stringify(cleared));
  assert.equal(infoCalls, before + 2);
  assert.deepEqual(lineEditsOn(present(), page).map((e) => [e.line, e.format]), [[2, { bold: true }]]);
  await client.preview(present(), EMPTY_ASSETS);
  assert.ok((await client.build(present(), undefined, EMPTY_ASSETS)).bytes.byteLength > 0, "저장이 검사 6 에 막히지 않는다");
  flow.dispose();
});

test("가리기를 적용한 뒤 화면이 받는 줄 정보 어디에도 가린 줄의 글이 없다 — 가리기 전 줄 정보를 다시 쓰지 않고, 되돌리기 연쇄의 줄 정보도 같다(5단계 B1 C2)", async () => {
  const doc = await lineDoc([["BT /F1 10 Tf 100 700 Td (ABCD) Tj ET BT /F1 10 Tf 100 600 Td (DCBA) Tj ET BT /F1 10 Tf 100 500 Td (ABCD) Tj ET"]], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const bytes = await doc.save({ useObjectStreams: false });
  const { client } = harness({ make: () => new SessionTransport() });
  await client.open("a", bytes.slice().buffer as ArrayBuffer);
  const received: LinePageInfo[] = [];
  const engine = { ...client, lineInfo: async (...a: Parameters<typeof client.lineInfo>) => { const info = await client.lineInfo(...a); received.push(info); return info; } };
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 1 }));
  const flow = createLineFlow({ store, engine, infos: createLineInfoStore() });
  const present = () => store.getState().doc!.history.present;
  const page = present().order[0]!;
  const before = await flow.load(page);
  assert.deepEqual(before.status === "ready" ? before.info.lines.map((l) => l.text) : [], ["ABCD", "DCBA", "ABCD"]);
  const lines = before.status === "ready" ? before.info.lines : [];
  assert.equal((await flow.finish(page, lines[0]!, "ABC")).ok, true);
  assert.equal((await flow.finish(page, lines[2]!, "ABC")).ok, true);
  // 가운데 줄(쪽 공간 = 사용자 공간, 상자 원점 0)을 덮는 영역을 적용한다
  const added = addRedaction(present(), page, [95, 595, 140, 612])!;
  store.dispatch({ type: "commit", next: markApplied(added.state, { [page]: [added.id] }) });
  received.length = 0;
  const after = await flow.load(page);
  assert.equal(after.status, "ready");
  assert.deepEqual(after.status === "ready" ? after.info.lines.map((l) => [l.text, l.block]) : [], [["ABC", null], ["", "redacted"], ["ABC", null]]);
  // 미리보기가 실어 오는 줄 정보도(엔진이 가리고, 앱은 적용 영역이 있는 쪽에서 넣지 않는다) — wire-app 의 preview → accept 길
  const shown = await client.preview(present(), EMPTY_ASSETS);
  assert.ok(shown.lines !== undefined);
  received.push(shown.lines);
  flow.accept(page, present(), shown.lines);
  const again = await flow.load(page);
  assert.deepEqual(again.status === "ready" ? again.info.lines.map((l) => l.text) : [], ["ABC", "", "ABC"]);
  if (again.status === "ready") received.push(again.info);
  await flow.revert(page, 0); // 남는 편집을 다시 묶는 줄 정보도 적용 영역을 싣는다
  assert.deepEqual(lineEditsOn(present(), page).map((e) => e.line), [2]);
  assert.ok(received.length >= 2);
  for (const info of received) for (const l of info.lines) assert.equal(l.text.includes("DCBA"), false, JSON.stringify(l));
  flow.dispose();
});
