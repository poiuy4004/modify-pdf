import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import { createSession, MALFORMED_REQUEST_TEXT, type Session } from "./session.ts";
import type { EngineRequest, EngineResponse } from "./protocol.ts";
import { lineDoc, nodeCMaps, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { LineShelf } from "./line-shelf.ts";
import { GLYPH_SET_FAILED_TEXT } from "./line-requests.ts";
import { EngineError } from "./errors.ts";
import { fontBytes } from "./test-support/fonts.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 32, 126);
const PAGE = "BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET BT /F1 10 Tf 50 50 Td (CW) Tj ET";
async function opened(pages: readonly string[] = [PAGE], lines?: LineShelf): Promise<{ s: Session; ask: (r: Record<string, unknown>) => Promise<EngineResponse>; reported: unknown[] }> {
  const doc = await lineDoc(pages, (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const bytes = await doc.save({ useObjectStreams: false });
  const reported: unknown[] = [];
  const s = createSession({ now: () => new Date(0), onInternalError: (e) => reported.push(e), ...(lines !== undefined ? { lines } : { loadCMap: nodeCMaps }) });
  let id = 0;
  const ask = async (r: Record<string, unknown>) => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  const open = await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer });
  assert.equal(open.ok, true);
  return { s, ask, reported };
}
const ok = <T,>(r: EngineResponse): T => { assert.equal(r.ok, true, JSON.stringify(r)); return (r as unknown as { result: T }).result; };
type Info = { lines: { line: number; print: string; text: string; order: number; block: string | null; verdict: unknown; box: number[] }[]; block: string | null };

test("line-info: 원본 줄을 번호·지문·읽는 차례와 함께 준다(집합을 만들지 않는다)", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  assert.equal(info.block, null);
  assert.deepEqual(info.lines.map((l) => [l.line, l.text, l.order, l.block, l.verdict]), [[0, "ABA", 0, null, null], [1, "AB", 1, null, null], [2, "CW", 2, null, null]]);
  assert.match(info.lines[0]!.print, /^[0-9a-f]{16}$/);
  const glyphs = ok<{ next: number; total: number }>(await ask({ type: "line-glyphs", sourceId: "a" }));
  assert.deepEqual(glyphs, { next: 1, total: 1 }); // 위 요청이 집합을 만들지 않았으므로 이제 처음 훑는다
});

test("line-glyphs: 쪽 16개씩 나아가고 끝난 뒤에는 그대로다", async () => {
  const { ask } = await opened(Array.from({ length: 20 }, () => PAGE));
  assert.deepEqual(ok(await ask({ type: "line-glyphs", sourceId: "a" })), { next: 16, total: 20 });
  assert.deepEqual(ok(await ask({ type: "line-glyphs", sourceId: "a" })), { next: 20, total: 20 });
  assert.deepEqual(ok(await ask({ type: "line-glyphs", sourceId: "a" })), { next: 20, total: 20 });
});

test("line-judge: 갈래를 답하고, 집합이 없어도 그 자리에서 만든다", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const edit = (line: number, text: string) => ({ line, print: info.lines[line]!.print, text });
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: edit(0, "ACA"), others: [] })), { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false });
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: edit(0, "AWA"), others: [] })), { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false });
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: edit(0, "ABA"), others: [] })), { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: true });
  // 4단계 C(D20): glyph-missing 에는 그 조각과 없는 글자(needs)가 붙는다
  const missing = ok<{ needs: { slot: { key: string; baseName: string }; chars: string[] }[] }>(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: edit(0, "AZA"), others: [] }));
  assert.deepEqual({ ...missing, needs: undefined }, { ok: false, reason: "glyph-missing", char: "Z", needs: undefined });
  assert.deepEqual(missing.needs.map((n) => [n.slot.baseName, n.chars]), [["TestSans", ["Z"]]]);
  assert.match(missing.needs[0]!.slot.key, /^a:\d+ \d+$/);
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { ...edit(0, "ACA"), print: "0000000000000000" }, others: [] })), { ok: false, reason: "print-mismatch" });
});

test("line-judge: others 를 줄 번호 차례로 함께 계산하고 edit 자리의 결과를 준다(others 가 뒤 줄이어도)", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const edit = (line: number, text: string) => ({ line, print: info.lines[line]!.print, text });
  // 뒤 줄의 다른 편집(받아들여짐)이 있어도 앞 줄 판정은 같다
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: edit(0, "ACA"), others: [edit(2, "AW")] })), { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false });
  // others 의 거절은 edit 의 답이 아니다
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: edit(2, "AW"), others: [edit(0, "AZA")] })), { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false });
  // 같은 줄의 편집이 둘이면 모양이 깨진 요청
  const r = await ask({ type: "line-judge", sourceId: "a", index: 0, edit: edit(0, "ACA"), others: [edit(0, "AB")] });
  assert.deepEqual(r.ok === false && [r.error.code, r.error.message], ["internal", MALFORMED_REQUEST_TEXT]);
});

test("line-judge: 막힌 줄이어도 원본과 같은 글이면 unchanged(과제 7 약속)", async () => {
  const { ask } = await opened(["BT /F1 10 Tf 3 Tr 100 700 Td (AB) Tj ET"]);
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  assert.equal(info.lines[0]!.block, "invisible");
  const print = info.lines[0]!.print;
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print, text: "AB" }, others: [] })), { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: true });
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print, text: "AC" }, others: [] })), { ok: false, reason: "blocked", block: "invisible" });
});

test("line-info: 편집을 실으면 지금 글·갈래·지금 상자를 준다", async () => {
  const { ask } = await opened();
  const before = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const after = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [{ line: 0, print: before.lines[0]!.print, text: "AWWA" }] }));
  assert.equal(after.lines[0]!.text, "AWWA");
  assert.equal(after.lines[0]!.print, before.lines[0]!.print); // 지문은 원본 줄의 것
  assert.deepEqual(after.lines[0]!.verdict, { tags: ["shifted"], erased: 0, overflow: false });
  assert.ok(after.lines[0]!.box[2]! > before.lines[0]!.box[2]!);
  assert.equal(after.lines[1]!.text, "AB");
});

test("line-info: 화면이 더한 회전은 쪽의 /Rotate 에 더해 읽는 차례를 정한다", async () => {
  const { ask } = await opened();
  // 시계 방향 90° 로 보면 위→아래가 원본 x 오름차순, 왼→오른이 원본 y 오름차순: CW(x 50) → AB(x 100, y 680) → ABA(x 100, y 700)
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 90, edits: [] }));
  assert.deepEqual(info.lines.map((l) => l.order), [2, 1, 0]);
});

test("line-info: 원본 쪽의 /Rotate(상속 포함)와 화면이 더한 회전을 합친다", async () => {
  const doc = await lineDoc([PAGE], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  doc.catalog.lookup(PDFName.of("Pages"), PDFDict).set(PDFName.of("Rotate"), PDFNumber.of(90)); // 쪽 트리에서 물려받는 회전
  const bytes = await doc.save({ useObjectStreams: false });
  const s = createSession({ loadCMap: nodeCMaps });
  await s.handle({ id: 1, type: "open", sourceId: "a", bytes: bytes.slice().buffer as ArrayBuffer });
  const order = async (rotation: number) => ok<Info>((await s.handle({ id: 2, type: "line-info", sourceId: "a", index: 0, rotation, edits: [] } as EngineRequest)).response).lines.map((l) => l.order);
  assert.deepEqual(await order(0), [2, 1, 0]); // 보이는 회전 90
  assert.deepEqual(await order(270), [0, 1, 2]); // 90 + 270 = 0
});

test("글자 정보가 없는 쪽·읽지 못하는 쪽", async () => {
  const { ask } = await opened(["0 0 10 10 re f", "BT /F1 10 Tf (A Tj ET"]);
  assert.deepEqual(ok(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] })), { lines: [], block: "no-text" });
  assert.deepEqual(ok(await ask({ type: "line-info", sourceId: "a", index: 1, rotation: 0, edits: [] })), { lines: [], block: "unreadable" });
  // 읽지 못한 쪽의 판정은 그 줄을 확인할 수 없다
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 1, edit: { line: 0, print: "0000000000000000", text: "B" }, others: [] })), { ok: false, reason: "print-mismatch" });
});

test("모양이 깨진 요청과 없는 원본", async () => {
  const { ask } = await opened();
  for (const bad of [{ index: -1 }, { index: 1.5 }, { rotation: 45 }, { edits: [{ line: 0 }] }, { edits: "x" }, { index: 99 }, { sourceId: 3 },
    { edits: [{ line: 0, print: "p", text: "a" }, { line: 0, print: "p", text: "b" }] }, { edits: Array.from({ length: 10_001 }, (_, i) => ({ line: i, print: "p", text: "a" })) }]) {
    const r = await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [], ...bad });
    assert.deepEqual(r.ok === false && [r.error.code, r.error.message], ["internal", MALFORMED_REQUEST_TEXT], JSON.stringify(bad).slice(0, 80));
  }
  for (const bad of [{ edit: null }, { edit: { line: -1, print: "p", text: "a" } }, { others: "x" }, { index: "0" }]) {
    const r = await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print: "p", text: "a" }, others: [], ...bad });
    assert.deepEqual(r.ok === false && [r.error.code, r.error.message], ["internal", MALFORMED_REQUEST_TEXT], JSON.stringify(bad));
  }
  const g = await ask({ type: "line-glyphs", sourceId: null });
  assert.deepEqual(g.ok === false && [g.error.code, g.error.message], ["internal", MALFORMED_REQUEST_TEXT]);
  const r = await ask({ type: "line-glyphs", sourceId: "zz" });
  assert.equal(r.ok === false && r.error.code, "source-missing");
  const i = await ask({ type: "line-info", sourceId: "zz", index: 0, rotation: 0, edits: [] });
  assert.equal(i.ok === false && i.error.code, "source-missing");
});

test("바탕을 닫으면 선반도 비운다(다시 열면 처음부터 훑는다)", async () => {
  const { ask } = await opened();
  assert.deepEqual(ok(await ask({ type: "line-glyphs", sourceId: "a" })), { next: 1, total: 1 });
  await ask({ type: "close" });
  const r = await ask({ type: "line-glyphs", sourceId: "a" });
  assert.equal(r.ok, false);
});

test("집합을 만들다 예상 못 한 예외가 나면 판정·편집 있는 줄 정보·진행은 오류로 답하고, 편집 없는 줄 정보는 그대로 답한다", async () => {
  const shelf = new LineShelf(nodeCMaps);
  const { ask, reported } = await opened([PAGE], shelf);
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const lines = shelf.peek("a")!;
  // 빌더가 던지게 만든다(깨진 문서에서 예상 못 한 예외가 난 경우를 흉내)
  (lines.builder as { step: unknown }).step = async () => { throw new TypeError("boom"); };
  const edit = { line: 0, print: info.lines[0]!.print, text: "ACA" };
  for (const r of [
    await ask({ type: "line-judge", sourceId: "a", index: 0, edit, others: [] }),
    await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [edit] }),
    await ask({ type: "line-glyphs", sourceId: "a" }),
  ]) assert.deepEqual(r.ok === false && [r.error.code, r.error.message], ["internal", GLYPH_SET_FAILED_TEXT]);
  assert.equal(reported.length, 3, "원문 예외는 오류 보고 훅으로만");
  assert.ok(reported.every((e) => e instanceof TypeError));
  assert.deepEqual(ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] })).lines.length, 3);
});

test("응답은 평범한 값이라 워커 경계를 넘는다(structuredClone)", async () => {
  const { ask } = await opened();
  const info = await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] });
  assert.deepEqual(structuredClone(info), info);
  const r = ok<Info>(info);
  const judge = await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print: r.lines[0]!.print, text: "AWA" }, others: [] });
  assert.deepEqual(structuredClone(judge), judge);
  const withEdit = await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [{ line: 0, print: r.lines[0]!.print, text: "AWA" }] });
  assert.deepEqual(structuredClone(withEdit), withEdit);
});

// ── 수정 1 ──

test("line-judge: 한 찍기 명령을 두 줄이 나누면 먼저 받은 편집이 이긴다 — 새 편집이 이미 받은 편집을 밀어내면 새 편집이 conflict(최종 검토 I1, 스펙 3.3)", async () => {
  // 한 TJ 가 두 줄(AB · CD)이 된다. 두 줄 모두 다시 놓기라 같은 찍기 명령에 구조 패치 → 함께 계산하면 줄 번호가 큰 쪽이 conflict(D25)
  const { ask } = await opened(["BT /F1 10 Tf 100 700 Td [(AB) -30000 (CD)] TJ ET"]);
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  assert.deepEqual(info.lines.map((l) => l.text), ["AB", "CD"]);
  const e0 = { line: 0, print: info.lines[0]!.print, text: "AB C" };
  const e1 = { line: 1, print: info.lines[1]!.print, text: "C D" };
  type J = { ok: boolean; verdict?: { tags: string[] }; reason?: string };
  // 줄 1 을 먼저 받았으면(others) 줄 0 은 conflict — 고치기 전에는 줄 0 을 받고 이미 받은 줄 1 이 조용히 conflict 가 되어 미리보기·저장이 막혔다
  assert.deepEqual(ok<J>(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: e0, others: [e1] })), { ok: false, reason: "conflict" });
  // 줄 0 을 먼저 받았으면 줄 1 이 conflict(전과 같다)
  assert.deepEqual(ok<J>(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: e1, others: [e0] })), { ok: false, reason: "conflict" });
  // 혼자면 둘 다 받는다
  for (const e of [e0, e1]) assert.equal(ok<J>(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: e, others: [] })).ok, true);
  // 같은 줄을 다시 고치는 편집은 others 에 그 줄이 없다 — 받은 편집이 하나면 그대로 판정한다
  const again = ok<J>(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { ...e1, text: "CD D" }, others: [] }));
  assert.equal(again.ok, true, JSON.stringify(again));
  // line-info 는 편집의 차례와 무관하다
  const fwd = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [e0, e1] }));
  const rev = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [e1, e0] }));
  assert.deepEqual(rev, fwd);
});

test("line-judge: 이미 받은 편집이 새 편집 없이도 받아지지 않던 것이면(상태가 깨진 경우) 그것 때문에 새 편집을 막지 않는다", async () => {
  const { ask } = await opened(["BT /F1 10 Tf 100 700 Td [(AB) -30000 (CD)] TJ ET BT /F1 10 Tf 100 600 Td (AB) Tj ET"]);
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const stale = { line: 0, print: "f".repeat(16), text: "AB C" }; // 지문이 맞지 않는 편집 — 혼자서도 print-mismatch
  const fresh = { line: 2, print: info.lines[2]!.print, text: "A" };
  const r = ok<{ ok: boolean }>(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: fresh, others: [stale] }));
  assert.equal(r.ok, true, JSON.stringify(r));
});

test("세션: open·add-source·drop-source·close 가 줄 선반을 놓는다", async () => {
  const shelf = new LineShelf(nodeCMaps);
  const { ask } = await opened([PAGE], shelf);
  const other = await lineDoc([PAGE, PAGE], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const otherBytes = await other.save({ useObjectStreams: false });
  ok(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  assert.ok(ok(await ask({ type: "add-source", sourceId: "b", bytes: otherBytes.slice().buffer })));
  ok(await ask({ type: "line-info", sourceId: "b", index: 1, rotation: 0, edits: [] }));
  assert.ok(shelf.peek("a") !== undefined && shelf.peek("b") !== undefined);
  assert.equal(shelf.held, 2);
  ok(await ask({ type: "drop-source", sourceId: "b" }));
  assert.equal(shelf.peek("b"), undefined);
  assert.ok(shelf.peek("a") !== undefined);
  assert.equal(shelf.held, 1);
  ok(await ask({ type: "close" }));
  assert.equal(shelf.peek("a"), undefined);
  assert.equal(shelf.held, 0);
  // 다른 문서를 바탕으로 새로 열어도 앞 선반은 남지 않는다
  ok(await ask({ type: "open", sourceId: "c", bytes: otherBytes.slice().buffer }));
  ok(await ask({ type: "line-info", sourceId: "c", index: 0, rotation: 0, edits: [] }));
  ok(await ask({ type: "open", sourceId: "d", bytes: otherBytes.slice().buffer }));
  assert.equal(shelf.peek("c"), undefined);
  assert.equal(shelf.held, 0);
});

test("오류 응답의 line: 쪽·줄·까닭 세 필드만 싣는다(덧붙은 필드는 빠진다)", async () => {
  const shelf = new LineShelf(nodeCMaps);
  const { ask } = await opened([PAGE], shelf);
  ok(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const line = { page: "a:0", line: 3, reason: "verify" as const, secret: "파일 내용" };
  (shelf.peek("a") as { page: unknown }).page = async () => { throw new EngineError("line-edit-refused", "거절", { line }); };
  const r = await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] });
  assert.deepEqual(r, { id: r.id, ok: false, error: { code: "line-edit-refused", message: "거절", line: { page: "a:0", line: 3, reason: "verify" } } });
});

test("모양 검사: 지문 64자·글 100,000 단위를 넘으면 MALFORMED", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const print = info.lines[0]!.print;
  for (const edit of [{ line: 0, print: "p".repeat(65), text: "A" }, { line: 0, print, text: "A".repeat(100_001) }]) {
    for (const r of [await ask({ type: "line-judge", sourceId: "a", index: 0, edit, others: [] }), await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [edit] })]) {
      assert.deepEqual(r.ok === false && [r.error.code, r.error.message], ["internal", MALFORMED_REQUEST_TEXT]);
    }
  }
  // 상한 안의 긴 글은 모양 검사를 지나 too-long 으로 거절된다
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print, text: "A".repeat(100_000) }, others: [] })), { ok: false, reason: "too-long" });
});

test("서식이 실린 편집은 모양 검사를 지난다(4단계 B 과제 1 — 과제 6 부터 계산에도 쓴다)", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const edit = { line: 0, print: info.lines[0]!.print, text: "ACA", format: { color: "#ff0000", scale: 2, bold: true } };
  assert.equal(ok<{ ok: boolean }>(await ask({ type: "line-judge", sourceId: "a", index: 0, edit, others: [] })).ok, true);
  assert.equal(ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [edit] })).lines.length, 3);
});

test("빈 서식·값 없는 서식·꼴이 틀린 서식·빈 글 + 서식은 MALFORMED", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const print = info.lines[0]!.print;
  for (const edit of [
    { line: 0, print, text: "ACA", format: {} },
    { line: 0, print, text: "ACA", format: undefined },
    { line: 0, print, text: "ACA", format: { scale: 1 } },
    { line: 0, print, text: "ACA", format: { bold: false } },
    { line: 0, print, text: "ACA", format: { color: "red" } },
    { line: 0, print, text: "", format: { bold: true } },
  ]) {
    for (const r of [await ask({ type: "line-judge", sourceId: "a", index: 0, edit, others: [] }), await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [edit] })]) {
      assert.deepEqual(r.ok === false && [r.error.code, r.error.message], ["internal", MALFORMED_REQUEST_TEXT], JSON.stringify(edit));
    }
  }
});

test("SessionOptions: lines 와 loadCMap 을 함께 주면 던진다", () => {
  assert.throws(() => createSession({ lines: new LineShelf(nodeCMaps), loadCMap: nodeCMaps }), /함께 줄 수 없다/);
});

// ── 4단계 B 과제 6: 서식을 판정·줄 정보에 잇는다(computeLines 가 applyLineFormats 를 부른다) ──

type FormatInfo = { lines: { line: number; print: string; text: string; verdict: unknown; box: number[]; format: unknown; fill: string | null }[] };
const RED = { color: "#ff0000" } as const;

test("색만 판정: ok, 갈래 [], unchanged false(글이 원본과 같아도 편집이 남는다 — D3)", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const edit = { line: 0, print: info.lines[0]!.print, text: "ABA", format: RED };
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit, others: [] })), { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false });
});

test("굵게 판정: 갈래 [bold], 글과 함께면 글 갈래와 합친다([shifted, bold])", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const print = info.lines[0]!.print;
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print, text: "ABA", format: { bold: true } }, others: [] })),
    { ok: true, verdict: { tags: ["bold"], erased: 0, overflow: false }, unchanged: false });
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print, text: "AWA", format: { bold: true } }, others: [] })),
    { ok: true, verdict: { tags: ["shifted", "bold"], erased: 0, overflow: false }, unchanged: false });
});

test("글은 원본, 서식 없음: unchanged true(A 그대로)", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print: info.lines[0]!.print, text: "ABA" }, others: [] })),
    { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: true });
});

test("서식이 거절되면 그 까닭: 모드 1(획만) 줄의 색은 format-mode, 같은 줄 글만 고치면 받는다", async () => {
  const { ask } = await opened(["BT /F1 10 Tf 1 Tr 100 700 Td (AB) Tj ET"]);
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const print = info.lines[0]!.print;
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print, text: "AB", format: RED }, others: [] })), { ok: false, reason: "format-mode" });
  assert.equal(ok<{ ok: boolean }>(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print, text: "BA" }, others: [] })).ok, true);
});

test("줄 정보: 색 편집 줄의 format·fill(원본 첫 글자 채움)·지금 상자·갈래, 편집 없는 줄은 format null", async () => {
  const { ask } = await opened();
  const before = ok<FormatInfo>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  assert.deepEqual(before.lines.map((l) => [l.format, l.fill]), [[null, "#000000"], [null, "#000000"], [null, "#000000"]]);
  const edits = [{ line: 0, print: before.lines[0]!.print, text: "ABA", format: RED }];
  const after = ok<FormatInfo>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits }));
  assert.deepEqual(after.lines[0]!.format, RED);
  assert.equal(after.lines[0]!.fill, "#000000", "fill 은 원본 채움(지금 색은 format 으로 낸다 — D12)");
  assert.deepEqual(after.lines[0]!.verdict, { tags: [], erased: 0, overflow: false }, "서식만 편집도 받아진 편집이라 판정이 실린다");
  assert.deepEqual(after.lines[0]!.box, before.lines[0]!.box, "색은 자리를 바꾸지 않는다");
  assert.deepEqual(after.lines.slice(1).map((l) => [l.format, l.verdict]), [[null, null], [null, null]]);
});

test("줄 정보: 크기 편집 줄의 지금 상자는 키운 글자(계획이 없는 서식만 편집도 result.ranges 로 셈한다)", async () => {
  const { ask } = await opened();
  const before = ok<FormatInfo>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const edits = [{ line: 2, print: before.lines[2]!.print, text: "CW", format: { scale: 2 } }];
  const after = ok<FormatInfo>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits }));
  assert.deepEqual(after.lines[2]!.verdict, { tags: ["shifted"], erased: 0, overflow: false });
  const [x0, , x1] = before.lines[2]!.box, [y0, , y1] = after.lines[2]!.box;
  assert.equal(y0, x0, "첫 글자 원점 그대로");
  assert.ok(Math.abs((y1! - y0!) - 2 * (x1! - x0!)) < 1e-6, `너비가 두 배: ${before.lines[2]!.box} → ${after.lines[2]!.box}`);
  assert.deepEqual(after.lines[2]!.format, { scale: 2 });
});

test("서식 편집과 글 편집이 같은 쪽에: 둘 다 받아지고, 줄 정보는 각 줄의 글·서식·갈래를 싣는다", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const color = { line: 0, print: info.lines[0]!.print, text: "ABA", format: RED };
  const text = { line: 1, print: info.lines[1]!.print, text: "AWB" };
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: text, others: [color] })), { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false });
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: color, others: [text] })), { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false });
  const after = ok<FormatInfo>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [text, color] }));
  assert.deepEqual(after.lines.map((l) => [l.text, l.format]), [["ABA", RED], ["AWB", null], ["CW", null]]);
});

test("먼저 받은 편집이 이긴다(displaces)는 서식이 실린 편집에도: 한 TJ 를 나눈 두 줄 — 받은 편집(글 + 굵게)을 밀어내는 새 글 편집은 conflict, 서식만 새 편집은 함께 받는다", async () => {
  const { ask } = await opened(["BT /F1 10 Tf 100 700 Td [(AB) -30000 (CD)] TJ ET"]);
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  assert.deepEqual(info.lines.map((l) => l.text), ["AB", "CD"]);
  const held = { line: 1, print: info.lines[1]!.print, text: "C D", format: { bold: true } }; // 이미 받은 편집(글 다시 놓기 + 굵게)
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: held, others: [] })), { ok: true, verdict: { tags: ["shifted", "bold"], erased: 0, overflow: false }, unchanged: false });
  // 새 글 편집(줄 0 다시 놓기)이 같은 찍기 명령에 구조 패치를 내면, 줄 번호 차례 계산에서 줄 1 이 밀린다 — 서식이 실린 받은 편집이 이긴다
  const text = { line: 0, print: info.lines[0]!.print, text: "AB C" };
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: text, others: [held] })), { ok: false, reason: "conflict" });
  // 서식만 새 편집(글 단계 계획이 없다): 서식 패치는 글 단계 결과(C1) 위에 걸리므로 받은 편집과 함께 받아진다 — 줄 정보도 둘 다 싣는다
  const color = { line: 0, print: info.lines[0]!.print, text: "AB", format: { color: "#ff0000" } };
  assert.deepEqual(ok(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: color, others: [held] })), { ok: true, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false });
  const both = ok<FormatInfo>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [color, held] }));
  assert.deepEqual(both.lines.map((l) => [l.text, l.format, (l.verdict as { tags: string[] }).tags]), [["AB", { color: "#ff0000" }, []], ["C D", { bold: true }, ["shifted", "bold"]]]);
});

test("줄 정보: 서식 편집이 있는 쪽(ranges 길)에서도 \"그대로\" 편집(글이 원본, 서식 없음)의 줄은 판정 null(4단계 B 과제 7 — 과제 6 검토 m1)", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const same = { line: 1, print: info.lines[1]!.print, text: "AB" }; // 원본 그대로 — 판정은 unchanged(편집이 사라진다)
  const color = { line: 0, print: info.lines[0]!.print, text: "ABA", format: RED }; // 서식 단계를 돌려 result.ranges 를 싣게 한다
  const after = ok<FormatInfo>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [same, color] }));
  assert.deepEqual(after.lines[0]!.verdict, { tags: [], erased: 0, overflow: false });
  assert.equal(after.lines[1]!.verdict, null, "그대로 편집은 고친 줄로 보이지 않는다");
  assert.deepEqual(after.lines[1]!.box, info.lines[1]!.box);
});

test("line-font-sample(4단계 C 과제 2): 조각 열쇠로 조각 정보·폭 표를 답하고, 모양이 깨진 요청은 MALFORMED·없는 원본은 source-missing", async () => {
  const { slotOf } = await import("./line-font-sample.ts");
  const shelf = new LineShelf(nodeCMaps);
  const { ask } = await opened([PAGE], shelf);
  ok(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const g = (await shelf.peek("a")!.page(0)).model!.read.glyphs[0]!;
  const key = slotOf("a", g.font, 0, "F1").key;
  const r = ok<{ slot: { key: string; judgeable: boolean; kind: string }; names: string[]; nonEmbeddedNames: string[]; identity: boolean; widths: { code: number; bytes: number; width: number | null }[]; unreadable: number }>(
    await ask({ type: "line-font-sample", sourceId: "a", index: 0, font: key }));
  assert.equal(r.names.length, 1);
  assert.deepEqual(r.nonEmbeddedNames, []);
  // Type1 사전에 /FontFile2 — 내장이면 판정 가능(프로그램 꼴은 묻지 않는다, 계획 개정 1). 폭 표는 1바이트 코드
  assert.deepEqual({ ...r, widths: [] }, { slot: { ...r.slot, key, judgeable: true, kind: "type1" }, names: r.names, nonEmbeddedNames: [], identity: false, widths: [], unreadable: 0 });
  assert.ok(r.widths.length > 0 && r.widths.every((w) => w.bytes === 1));
  for (const bad of [{ font: 3 }, { font: "b:1 0" }, { font: "a:x" }, { index: -1 }, { index: 1 }, { sourceId: 7 }]) {
    const e = await ask({ type: "line-font-sample", sourceId: "a", index: 0, font: key, ...bad });
    assert.deepEqual(e.ok === false && [e.error.code, e.error.message], ["internal", MALFORMED_REQUEST_TEXT], JSON.stringify(bad));
  }
  const missing = await ask({ type: "line-font-sample", sourceId: "zz", index: 0, font: "zz:1 0" });
  assert.equal(missing.ok === false && missing.error.code, "source-missing");
});

test("글꼴 선택이 실린 편집은 모양만 본다 — 올바른 선택은 받고 틀린 선택은 MALFORMED(4단계 C 과제 4)", async () => {
  const { ask } = await opened();
  const info = ok<Info>(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] }));
  const print = info.lines[0]!.print;
  const font = { key: "owned:sans-400", tag: "fallback", name: "본고딕 보통" };
  const good = { line: 0, print, text: "ACA", font };
  // 글꼴 열쇠는 등록소를 먼저 지난다(4단계 C 과제 5) — 모양 검사를 보려면 등록해 둔다. 등록 전이면 font-unknown
  assert.deepEqual(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: good, others: [] }).then((r) => !r.ok && r.error.code), "font-unknown");
  assert.equal((await ask({ type: "font-register", fonts: [{ key: font.key, bytes: fontBytes("sans-400").slice() }] })).ok, true);
  assert.equal(ok<{ ok: boolean }>(await ask({ type: "line-judge", sourceId: "a", index: 0, edit: good, others: [] })).ok, true);
  for (const edit of [
    { ...good, font: undefined }, { ...good, font: { ...font, tag: "x" } }, { ...good, font: { ...font, name: "" } },
    { ...good, font: { ...font, key: "owned:sans-500" } }, { ...good, font: { ...font, extra: 1 } }, { ...good, font: "owned:sans-400" },
  ]) {
    for (const r of [await ask({ type: "line-judge", sourceId: "a", index: 0, edit, others: [] }), await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [edit] })]) {
      assert.deepEqual(r.ok === false && [r.error.code, r.error.message], ["internal", MALFORMED_REQUEST_TEXT], JSON.stringify(edit));
    }
  }
});
