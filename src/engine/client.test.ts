import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngineClient } from "./client.ts";
import { isEngineError } from "./errors.ts";
import { createDocState } from "../core/doc-state.ts";
import { readFixture } from "./test-support/fixtures.ts";
import {
  FakeTransport,
  SessionTransport,
  STATE,
  harness as makeHarness,
  okBuild,
  okOpen,
  openOk as openOkKit,
  tick,
} from "./test-support/fake-transport.ts";
import type { Harness } from "./test-support/fake-transport.ts";
import { deferred } from "./test-support/fake-transport.ts";
import { EMPTY_ASSETS } from "./protocol.ts";
import { REDACT_PROGRESS_POLL_MS } from "../core/redact-limits.ts";
import { emptyCounts, emptyRewrite, emptyWhole } from "../core/redact-report.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import type { AssetPayload, EngineResponse, RedactPlanProgress } from "./protocol.ts";
import { addObject } from "../core/object-ops.ts";
import type { ShapeObject } from "../core/objects.ts";
import { previewState } from "../core/preview-state.ts";
import { openDocument } from "./open.ts";

type H = Harness<FakeTransport> & { reloads: () => number };
function harness(): H {
  const h = makeHarness();
  const calls = h.reloads;
  return Object.assign(h, { reloads: () => calls.length }) as unknown as H;
}
const openOk = (h: H, password?: string) => openOkKit(h as unknown as Harness<FakeTransport>, password);

test("client: 응답 순서가 뒤바뀌어도 id 로 짝지어진다", async () => {
  const h = harness();
  const t = await openOk(h);
  const a = h.client.build(STATE);
  const b = h.client.build(STATE, { forceRewrite: true });
  await tick();
  const [, reqA, reqB] = t.posted;
  assert.ok(reqA && reqB && reqA.id !== reqB.id);
  t.reply(okBuild(reqB.id, 2));
  t.reply(okBuild(reqA.id, 1));
  assert.equal((await a).bytes.byteLength, 1);
  assert.equal((await b).bytes.byteLength, 2);
  assert.equal(reqB.type === "build" && reqB.forceRewrite, true);
});

test("client: 오류 응답은 EngineError 코드로 되살아난다", async () => {
  const h = harness();
  const p = h.client.open("s1", new Uint8Array(10).buffer as ArrayBuffer);
  await tick();
  const t = h.transports[0];
  assert.ok(t);
  t.reply({ id: t.last().id, ok: false, error: { code: "password-required", message: "암호 필요" } });
  await assert.rejects(p, (e) => isEngineError(e) && e.code === "password-required" && e.message === "암호 필요");
});

test("client: 열기는 바이트를 transfer 목록에 넣는다", async () => {
  const h = harness();
  const bytes = new Uint8Array(10).buffer as ArrayBuffer;
  const p = h.client.open("s1", bytes);
  await tick();
  const t = h.transports[0];
  assert.ok(t);
  assert.deepEqual(t.transfers[0], [bytes]);
  t.reply(okOpen(t.last().id));
  await p;
});

test("client: 워커가 죽으면 새로 띄우고 열기를 다시 보낸 뒤 요청을 다시 시도한다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw-1234");
  assert.equal(h.reloads(), 0);
  const build = h.client.build(STATE);
  await tick();
  t1.crash();
  await tick();
  assert.equal(h.transports.length, 2);
  assert.equal(t1.terminated, true);
  const t2 = h.transports[1];
  assert.ok(t2);
  const reopen = t2.last();
  assert.ok(reopen.type === "open" && reopen.sourceId === "s1" && reopen.password === "pw-1234");
  assert.equal(h.reloads(), 1);
  assert.equal(t2.posted.length, 1, "재열기가 끝나기 전에는 build 를 보내지 않는다");
  t2.reply(okOpen(reopen.id));
  await tick();
  assert.equal(t2.last().type, "build");
  t2.reply(okBuild(t2.last().id, 3));
  assert.equal((await build).bytes.byteLength, 3);
});

test("client: 대기 중이 없을 때 죽으면 다음 요청 때 새로 띄운다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  t1.crash();
  await tick();
  assert.equal(h.transports.length, 1, "요청이 없으면 다시 띄우지 않는다");
  const build = h.client.build(STATE);
  await tick();
  assert.equal(h.transports.length, 2);
  const t2 = h.transports[1];
  assert.ok(t2);
  assert.equal(t2.posted[0]?.type, "open");
  t2.reply(okOpen(t2.last().id));
  await tick();
  t2.reply(okBuild(t2.last().id));
  await build;
});

test("client: 같은 요청이 두 번 연속 워커를 죽이면 세 번째 워커를 만들지 않고 거절한다", async () => {
  const h = harness();
  const t1 = await openOk(h, "secret-pw");
  const build = h.client.build(STATE);
  const settled = build.then(() => null, (e: unknown) => e);
  await tick();
  t1.crash();
  await tick();
  const t2 = h.transports[1];
  assert.ok(t2);
  t2.crash();
  await tick();
  const error = await settled;
  assert.ok(isEngineError(error) && error.code === "internal");
  assert.ok(!String(error.message).includes("secret-pw"), "오류 메시지에 암호가 없다");
  assert.equal(h.transports.length, 2);
});

test("client: 재열기 도중 죽는 것도 그 요청의 실패로 센다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const settled = h.client.build(STATE).then(() => null, (e: unknown) => e);
  await tick();
  t1.crash();
  await tick();
  h.transports[1]?.crash(); // 재열기 중
  await tick();
  assert.ok(isEngineError(await settled));
  assert.equal(h.transports.length, 2);
});

test("client: 죽은 워커의 늦은 응답과 짝 없는 응답은 무시한다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const build = h.client.build(STATE);
  await tick();
  const staleId = t1.last().id;
  t1.crash();
  await tick();
  t1.reply(okBuild(staleId, 99)); // 죽은 워커에서 늦게 온 응답
  const t2 = h.transports[1];
  assert.ok(t2);
  t2.reply(okBuild(12345)); // 짝 없는 id
  t2.reply(okOpen(t2.last().id));
  await tick();
  t2.reply(okBuild(t2.last().id, 4));
  assert.equal((await build).bytes.byteLength, 4);
});

test("client: 열기가 진행 중에 죽으면 reload 로 바이트를 다시 얻어 다시 보낸다", async () => {
  const h = harness();
  const p = h.client.open("s1", new Uint8Array(10).buffer as ArrayBuffer, "pw");
  await tick();
  h.transports[0]?.crash();
  await tick();
  const t2 = h.transports[1];
  assert.ok(t2);
  assert.equal(h.reloads(), 1);
  const req = t2.last();
  assert.ok(req.type === "open" && req.password === "pw" && req.bytes.byteLength === 10);
  t2.reply(okOpen(req.id));
  assert.equal((await p).sourceId, "s1");
});

test("client: close 뒤에는 워커가 죽어도 이전 문서(와 암호)를 다시 열지 않고, 열린 문서 없음으로 거절한다", async () => {
  const h = harness();
  const t1 = await openOk(h, "pw-1234");
  const closing = h.client.close();
  await tick();
  t1.reply({ id: t1.last().id, ok: true, type: "close" });
  await closing;
  t1.crash();
  const error = await h.client.build(STATE).then(() => null, (e: unknown) => e);
  assert.ok(isEngineError(error) && error.code === "internal");
  assert.equal(h.transports.length, 1);
  assert.equal(h.reloads(), 0);
});

test("client: dispose 는 대기 중인 요청을 거절하고 워커를 끝내며 이후 요청도 거절한다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const pending = h.client.build(STATE).then(() => null, (e: unknown) => e);
  await tick();
  h.client.dispose();
  assert.ok(isEngineError(await pending));
  assert.equal(t1.terminated, true);
  await assert.rejects(h.client.build(STATE), (e) => isEngineError(e) && e.code === "internal");
  assert.equal(h.transports.length, 1);
});

test("client: 열기에 실패하면 재열기 대상으로 기억하지 않고 열린 문서 없음이 된다", async () => {
  const h = harness();
  const p = h.client.open("s1", new Uint8Array(10).buffer as ArrayBuffer, "bad");
  await tick();
  const t1 = h.transports[0];
  assert.ok(t1);
  t1.reply({ id: t1.last().id, ok: false, error: { code: "password-incorrect", message: "x" } });
  await assert.rejects(p);
  t1.crash();
  const error = await h.client.build(STATE).then(() => null, (e: unknown) => e);
  assert.ok(isEngineError(error));
  assert.equal(h.transports.length, 1);
});

test("client + session: 워커가 죽은 뒤에도 같은 문서가 다시 열려 원본 그대로 받는다", async () => {
  const transports: SessionTransport[] = [];
  const file = readFixture("ko-nanumgothic-open.pdf");
  const client = createEngineClient(
    () => {
      const t = new SessionTransport();
      transports.push(t);
      return t;
    },
    async () => file.slice().buffer as ArrayBuffer,
  );
  const opened = await client.open("s1", file.slice().buffer as ArrayBuffer, "test1234");
  const state = createDocState({ id: "s1", name: "a.pdf", byteLength: opened.byteLength, pageCount: opened.pages.length });
  const first = await client.build(state);
  assert.deepEqual(new Uint8Array(first.bytes), file);

  transports[0]?.crash();
  const second = await client.build(state);
  assert.equal(transports.length, 2);
  assert.deepEqual(new Uint8Array(second.bytes), file);
  client.dispose();
});

// ── 쪽 미리보기(3단계 과제 6) ─────────────────────────────

const PREVIEW_ASSETS: AssetPayload = { images: { "img-1": { format: "png", bytes: new Uint8Array([1, 2, 3]), width: 1, height: 1 } }, fonts: {} };
const okPreview = (id: number, n = 4): EngineResponse => ({ id, ok: true, type: "preview", result: { bytes: new ArrayBuffer(n), fallbackChars: 0, missingChars: 0 } });
const isCancelledError = (e: unknown) => isEngineError(e) && e.code === "cancelled";
const settled = (p: Promise<unknown>): Promise<unknown> => p.then(() => null, (e: unknown) => e);

test("client preview: 앞선 열기 뒤에 문서 요청 줄로 나가고, 자산은 실리되 transfer 목록에는 없다. build 도 자산을 싣는다", async () => {
  const h = harness();
  const open = h.client.open("s1", new Uint8Array(10).buffer as ArrayBuffer);
  const preview = h.client.preview(STATE, PREVIEW_ASSETS);
  await tick();
  const t = h.transports[0]!;
  assert.deepEqual(t.types(), ["open"], "열기가 끝나기 전에는 보내지 않는다");
  t.reply(okOpen(t.last().id));
  await open;
  await tick();
  const req = t.last();
  assert.ok(req.type === "preview");
  assert.equal(req.sourceId, "s1");
  assert.equal(req.assets, PREVIEW_ASSETS);
  assert.deepEqual(t.transfers.at(-1), []);
  t.reply(okPreview(req.id, 7));
  assert.equal((await preview).bytes.byteLength, 7);

  const build = h.client.build(STATE, undefined, PREVIEW_ASSETS);
  await tick();
  const b = t.last();
  assert.ok(b.type === "build" && b.assets === PREVIEW_ASSETS);
  assert.deepEqual(t.transfers.at(-1), []);
  t.reply(okBuild(b.id));
  await build;
  const plain = h.client.build(STATE);
  await tick();
  const p = t.last();
  assert.ok(p.type === "build" && Object.keys(p.assets.images).length === 0, "자산을 주지 않으면 EMPTY_ASSETS");
  t.reply(okBuild(p.id));
  await plain;
});

test("client preview: cancelBuild 는 preview 를 끝내지 않는다 — 같은 워커에 있었으면 새 워커에서 다시 보낸다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const preview = h.client.preview(STATE, PREVIEW_ASSETS);
  const build = settled(h.client.build(STATE));
  await tick();
  assert.deepEqual(t1.types(), ["open", "preview", "build"]);
  h.client.cancelBuild();
  assert.ok(isCancelledError(await build));
  for (let i = 0; i < 5; i++) await tick();
  const t2 = h.transports[1]!;
  assert.ok(t2, "preview 를 다시 보낼 새 워커");
  t2.reply(okOpen(t2.posted[0]!.id));
  for (let i = 0; i < 5; i++) await tick();
  assert.deepEqual(t2.types(), ["open", "preview"]);
  t2.reply(okPreview(t2.last().id, 5));
  assert.equal((await preview).bytes.byteLength, 5);
});

test("client preview: 줄에서 기다리는 중 신호를 끊으면 보내지 않고 cancelled, 줄은 막히지 않는다", async () => {
  const h = harness();
  const open = h.client.open("s1", new Uint8Array(10).buffer as ArrayBuffer);
  const ctrl = new AbortController();
  const preview = settled(h.client.preview(STATE, PREVIEW_ASSETS, ctrl.signal));
  const drop = h.client.dropSource("b");
  await tick();
  ctrl.abort();
  assert.ok(isCancelledError(await preview));
  const t = h.transports[0]!;
  t.reply(okOpen(t.last().id));
  await open;
  await tick();
  assert.deepEqual(t.types(), ["open", "drop-source"], "preview 는 나가지 않았다");
  t.reply({ id: t.last().id, ok: true, type: "drop-source" });
  await drop;
});

test("client preview: 이미 보낸 뒤 신호를 끊으면 결과를 버리고 cancelled, 늦은 답은 무시된다", async () => {
  const h = harness();
  const t = await openOk(h);
  const ctrl = new AbortController();
  const preview = settled(h.client.preview(STATE, PREVIEW_ASSETS, ctrl.signal));
  await tick();
  const req = t.last();
  assert.equal(req.type, "preview");
  ctrl.abort();
  assert.ok(isCancelledError(await preview));
  t.reply(okPreview(req.id)); // 늦은 답
  assert.equal(t.terminateCount, 0, "워커는 건드리지 않는다");
  const build = h.client.build(STATE);
  await tick();
  t.reply(okBuild(t.last().id, 2));
  assert.equal((await build).bytes.byteLength, 2);
});

test("client preview: 이미 끊긴 신호면 보내지 않고 cancelled", async () => {
  const h = harness();
  const t = await openOk(h);
  const ctrl = new AbortController();
  ctrl.abort();
  assert.ok(isCancelledError(await settled(h.client.preview(STATE, PREVIEW_ASSETS, ctrl.signal))));
  await tick();
  assert.deepEqual(t.types(), ["open"]);
});

test("client preview: 줄의 자기 칸에서 재열기 중 신호를 끊으면 재열기를 마친 뒤 cancelled 이고, 뒤의 문서 요청은 재열기 뒤에 나간다", async () => {
  const gate = deferred<ArrayBuffer>();
  let gated = false;
  const h = makeHarness({ reload: async () => (gated ? gate.promise : new Uint8Array(10).buffer as ArrayBuffer) });
  const t1 = await openOkKit(h);
  t1.crash();
  gated = true;
  const ctrl = new AbortController();
  const preview = settled(h.client.preview(STATE, PREVIEW_ASSETS, ctrl.signal));
  const drop = h.client.dropSource("b");
  await tick();
  ctrl.abort();
  await tick();
  const t2 = h.transports[1]!;
  assert.deepEqual(t2.types(), [], "재열기 바이트를 기다리는 중");
  gate.resolve(new Uint8Array(10).buffer as ArrayBuffer);
  await tick();
  assert.deepEqual(t2.types(), ["open"]);
  t2.reply(okOpen(t2.last().id));
  assert.ok(isCancelledError(await preview));
  await tick();
  assert.deepEqual(t2.types(), ["open", "drop-source"], "preview 는 나가지 않고, 놓기는 재열기 뒤에");
  t2.reply({ id: t2.last().id, ok: true, type: "drop-source" });
  await drop;
});

test("client + session preview: 실제 세션이 한 쪽짜리 PDF 를 돌려준다(개체 하나, 자산 복사)", async () => {
  const transports: SessionTransport[] = [];
  const file = readFixture("en-times.pdf");
  const client = createEngineClient(
    () => {
      const t = new SessionTransport();
      transports.push(t);
      return t;
    },
    async () => file.slice().buffer as ArrayBuffer,
  );
  const opened = await client.open("s1", file.slice().buffer as ArrayBuffer);
  const state = createDocState({ id: "s1", name: "a.pdf", byteLength: opened.byteLength, pageCount: opened.pages.length });
  const rect: ShapeObject = { kind: "shape", shape: "rect", frame: { cx: 100, cy: 100, w: 40, h: 20, angle: 0 }, opacity: 0.5, stroke: null, strokeWidth: 1, fill: "#ff0000" };
  const s = previewState(addObject(state, "s1:0", "obj-1", rect), "s1:0");
  const out = await client.preview(s, EMPTY_ASSETS);
  const doc = await openDocument(new Uint8Array(out.bytes));
  assert.equal(doc.pages.length, 1);
  assert.equal(doc.encryption, null);
  transports[0]?.crash();
  const again = await client.preview(s, EMPTY_ASSETS);
  assert.deepEqual(new Uint8Array(again.bytes), new Uint8Array(out.bytes), "워커가 죽은 뒤 새 세션이 정규화본을 다시 만들어 같은 바이트");
  client.dispose();
});

// ── 과제 7: layoutText — 문서 요청 줄에 서되 재열기를 기다리지 않는다 ──
const LAYOUT_INPUT = { text: "가나다", font: "sans-400" as const, size: 12, lineHeight: 1.4, align: "left" as const, width: 100 };
const LAYOUT_FONTS: AssetPayload["fonts"] = { "sans-400": new Uint8Array([1, 2, 3]) };
const okLayout = (id: number): EngineResponse => ({ id, ok: true, type: "layout-text", result: { height: 16.8, width: 36, lineCount: 1, fallbackChars: 0, missingChars: 0 } });

test("client layoutText: 문서를 열지 않아도 보낸다. 글꼴은 실리되 transfer 목록에는 없다", async () => {
  const h = harness();
  const p = h.client.layoutText(LAYOUT_INPUT, LAYOUT_FONTS);
  await tick();
  const t = h.transports[0]!;
  const req = t.last();
  assert.ok(req.type === "layout-text");
  assert.equal(req.fonts, LAYOUT_FONTS);
  assert.deepEqual(req.input, LAYOUT_INPUT);
  assert.deepEqual(t.transfers.at(-1), []);
  t.reply(okLayout(req.id));
  assert.deepEqual(await p, { height: 16.8, width: 36, lineCount: 1, fallbackChars: 0, missingChars: 0 });
});

test("client layoutText: 워커가 죽어 재열기가 필요한 연결에서도 재열기 없이 바로 답한다 — 뒤의 build 가 재열기를 한다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  t1.crash();
  for (let i = 0; i < 3; i++) await tick();
  const p = h.client.layoutText(LAYOUT_INPUT, LAYOUT_FONTS);
  for (let i = 0; i < 3; i++) await tick();
  const t2 = h.transports[1]!;
  assert.deepEqual(t2.types(), ["layout-text"], "열기(재열기)를 보내지 않는다");
  assert.equal(h.reloads(), 0);
  t2.reply(okLayout(t2.last().id));
  assert.equal((await p).lineCount, 1);
  const build = h.client.build(STATE);
  for (let i = 0; i < 3; i++) await tick();
  assert.deepEqual(t2.types(), ["layout-text", "open"], "build 앞에서 다시 연다");
  t2.reply(okOpen(t2.last().id));
  for (let i = 0; i < 3; i++) await tick();
  assert.deepEqual(t2.types(), ["layout-text", "open", "build"]);
  t2.reply(okBuild(t2.last().id));
  await build;
});

test("client layoutText: 앞선 문서 요청(열기) 뒤에 줄을 서고, 보낸 뒤에는 뒤의 문서 요청에 줄을 넘긴다. 워커가 죽으면 새 워커에서 다시 보낸다", async () => {
  const h = harness();
  const open = h.client.open("s1", new Uint8Array(10).buffer as ArrayBuffer);
  const p = h.client.layoutText(LAYOUT_INPUT, LAYOUT_FONTS);
  const close = h.client.close();
  await tick();
  const t = h.transports[0]!;
  assert.deepEqual(t.types(), ["open"]);
  t.reply(okOpen(t.last().id));
  await open;
  for (let i = 0; i < 3; i++) await tick();
  assert.deepEqual(t.types(), ["open", "layout-text", "close"], "보낸 뒤 줄을 넘겨 닫기가 나간다");
  t.crash();
  for (let i = 0; i < 3; i++) await tick();
  const t2 = h.transports[1]!;
  assert.ok(t2.types().includes("layout-text"));
  const req = t2.posted.find((r) => r.type === "layout-text")!;
  t2.reply(okLayout(req.id));
  assert.equal((await p).height, 16.8);
  const cl = t2.posted.find((r) => r.type === "close");
  if (cl) t2.reply({ id: cl.id, ok: true, type: "close" });
  await close;
});

test("client layoutText: 실제 세션(SessionTransport)으로 문서 없이 잰다", async () => {
  const { fontPayload } = await import("./test-support/fonts.ts");
  const h = makeHarness({ make: () => new SessionTransport() });
  const m = await h.client.layoutText({ ...LAYOUT_INPUT, text: "가나다라마바사아자차카타파하", width: 50 }, fontPayload("sans-400"));
  assert.ok(m.lineCount >= 3);
  assert.equal(m.height, m.lineCount * 12 * 1.4);
});

// ── 4단계 A 과제 9: 줄 정보·찍힌 글자 집합·판정 — 원본 요청(preview 와 같은 길) ──
const JUDGED = { ok: true as const, verdict: { tags: [], erased: 0, overflow: false }, unchanged: false };
const EDIT = { line: 0, print: "0123456789abcdef", text: "ACA" };

test("client lineJudge: 요청 모양과 결과, 다른 종류의 응답은 internal", async () => {
  const h = harness();
  const t = await openOk(h);
  const p = h.client.lineJudge("s1", 2, EDIT, [{ line: 3, print: "p", text: "x" }]);
  await tick();
  const req = t.last();
  assert.deepEqual({ ...req, id: 0 }, { id: 0, type: "line-judge", sourceId: "s1", index: 2, edit: EDIT, others: [{ line: 3, print: "p", text: "x" }] });
  assert.deepEqual(t.transfers.at(-1), []);
  t.reply({ id: req.id, ok: true, type: "line-judge", result: JUDGED });
  assert.deepEqual(await p, JUDGED);

  const wrong = settled(h.client.lineJudge("s1", 0, EDIT, []));
  await tick();
  t.reply({ id: t.last().id, ok: true, type: "line-glyphs", result: { next: 1, total: 1 } });
  const e = await wrong;
  assert.ok(isEngineError(e) && e.code === "internal");
});

test("client lineFontSample(4단계 C 과제 2): 요청 모양과 결과", async () => {
  const h = harness();
  const t = await openOk(h);
  const p = h.client.lineFontSample("s1", 3, "s1:12 0");
  await tick();
  const req = t.last();
  assert.deepEqual({ ...req, id: 0 }, { id: 0, type: "line-font-sample", sourceId: "s1", index: 3, font: "s1:12 0" });
  assert.deepEqual(t.transfers.at(-1), []);
  const result = { slot: { key: "s1:12 0", baseName: "X", embedded: true, kind: "type0" as const, serif: null, bold: null, judgeable: true }, names: ["ABCDEF+X"], nonEmbeddedNames: [], identity: true, widths: [{ code: 5, bytes: 2, width: 1000 }], unreadable: 0 };
  t.reply({ id: req.id, ok: true, type: "line-font-sample", result });
  assert.deepEqual(await p, result);
});

test("client lineInfo·lineGlyphs: 요청 모양과 결과", async () => {
  const h = harness();
  const t = await openOk(h);
  const info = h.client.lineInfo("b", 1, 90, [EDIT]);
  await tick();
  const req = t.last();
  assert.deepEqual({ ...req, id: 0 }, { id: 0, type: "line-info", sourceId: "b", index: 1, rotation: 90, edits: [EDIT] });
  t.reply({ id: req.id, ok: true, type: "line-info", result: { lines: [], block: "no-text" } });
  assert.deepEqual(await info, { lines: [], block: "no-text" });
  const glyphs = h.client.lineGlyphs("s1");
  await tick();
  assert.deepEqual({ ...t.last(), id: 0 }, { id: 0, type: "line-glyphs", sourceId: "s1" });
  t.reply({ id: t.last().id, ok: true, type: "line-glyphs", result: { next: 16, total: 40 } });
  assert.deepEqual(await glyphs, { next: 16, total: 40 });
});

test("client lineJudge·lineInfo: 신호를 끊으면 cancelled(보낸 뒤면 늦은 답은 버린다)", async () => {
  const h = harness();
  const t = await openOk(h);
  const ctrl = new AbortController();
  const p = settled(h.client.lineJudge("s1", 0, EDIT, [], ctrl.signal));
  await tick();
  const req = t.last();
  assert.equal(req.type, "line-judge");
  ctrl.abort();
  assert.ok(isCancelledError(await p));
  assert.deepEqual(t.cancels, [req.id], "보낸 줄 요청이면 워커에도 그만두기 알림(최종 검토 I1)");
  t.reply({ id: req.id, ok: true, type: "line-judge", result: JUDGED }); // 늦은 답
  const pre = new AbortController();
  pre.abort();
  assert.ok(isCancelledError(await settled(h.client.lineInfo("s1", 0, 0, [], pre.signal))));
  await tick();
  assert.deepEqual(t.types(), ["open", "line-judge"]);
  assert.deepEqual(t.cancels, [req.id], "보내지 않은 요청에는 알림이 없다");
});

// ── 4단계 B 과제 7: 쪽 단위 바꾸기(line-replace) — lineJudge 와 같은 길 ──
const REPLACED = { places: [{ line: 0, start: 0, end: 1, box: [0, 0, 1, 1] as const, outcome: { ok: true as const, verdict: JUDGED.verdict } }], changes: [{ line: 0, edit: { ...EDIT, verdict: JUDGED.verdict } }, { line: 1, edit: null }], block: null, truncated: false };
const REPLACE_BODY = { sourceId: "s1", index: 2, rotation: 90, query: "A", replacement: "C", edits: [EDIT], judge: true, only: { line: 0, start: 0, end: 1 } };

test("client lineReplace: 요청을 보내고 결과를 준다, 다른 종류의 응답은 internal", async () => {
  const h = harness();
  const t = await openOk(h);
  const p = h.client.lineReplace(REPLACE_BODY);
  await tick();
  const req = t.last();
  assert.deepEqual({ ...req, id: 0 }, { id: 0, type: "line-replace", ...REPLACE_BODY });
  assert.deepEqual(t.transfers.at(-1), []);
  t.reply({ id: req.id, ok: true, type: "line-replace", result: REPLACED });
  assert.deepEqual(await p, REPLACED);
  const wrong = settled(h.client.lineReplace(REPLACE_BODY));
  await tick();
  t.reply({ id: t.last().id, ok: true, type: "line-judge", result: JUDGED });
  const e = await wrong;
  assert.ok(isEngineError(e) && e.code === "internal");
});

test("client lineReplace: signal 로 끊으면 cancelled(보낸 뒤면 늦은 답은 버린다, 끊긴 신호면 보내지 않는다)", async () => {
  const h = harness();
  const t = await openOk(h);
  const ctrl = new AbortController();
  const p = settled(h.client.lineReplace(REPLACE_BODY, ctrl.signal));
  await tick();
  const req = t.last();
  assert.equal(req.type, "line-replace");
  ctrl.abort();
  assert.ok(isCancelledError(await p));
  assert.deepEqual(t.cancels, [req.id], "보낸 줄 요청이면 워커에도 그만두기 알림(최종 검토 I1)");
  t.reply({ id: req.id, ok: true, type: "line-replace", result: REPLACED }); // 늦은 답
  const pre = new AbortController();
  pre.abort();
  assert.ok(isCancelledError(await settled(h.client.lineReplace(REPLACE_BODY, pre.signal))));
  await tick();
  assert.deepEqual(t.types(), ["open", "line-replace"]);
  assert.deepEqual(t.cancels, [req.id], "보내지 않은 요청에는 알림이 없다");
});

test("client: 오류 응답의 line(쪽·줄·까닭)은 EngineError.line 으로 되살아난다", async () => {
  const h = harness();
  const t = await openOk(h);
  const p = settled(h.client.lineJudge("s1", 0, EDIT, []));
  await tick();
  const line = { page: "s1:0", line: 3, reason: "verify" as const };
  t.reply({ id: t.last().id, ok: false, error: { code: "line-edit-refused", message: "거절", line } });
  const e = await p;
  assert.ok(isEngineError(e) && e.code === "line-edit-refused");
  assert.deepEqual(e.line, line);
});

test("client lineGlyphs: 워커가 죽으면 원본을 다시 연 뒤 다시 보낸다(needs = 그 원본)", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const p = h.client.lineGlyphs("s1");
  await tick();
  assert.deepEqual(t1.types(), ["open", "line-glyphs"]);
  t1.crash();
  for (let i = 0; i < 3; i++) await tick();
  const t2 = h.transports[1]!;
  assert.deepEqual(t2.types(), ["open"], "다시 열기가 먼저");
  t2.reply(okOpen(t2.last().id));
  for (let i = 0; i < 3; i++) await tick();
  assert.deepEqual(t2.types(), ["open", "line-glyphs"]);
  t2.reply({ id: t2.last().id, ok: true, type: "line-glyphs", result: { next: 16, total: 40 } }); // 새 워커는 처음부터 훑는다
  assert.deepEqual(await p, { next: 16, total: 40 });
});

test("client lineFontSample: 워커가 죽으면 원본을 다시 연 뒤 다시 보내고, 신호를 끊으면 워커에 그만두기 알림(과제 5 수정 1 — I3)", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const p = h.client.lineFontSample("s1", 0, "s1:12 0");
  await tick();
  t1.crash();
  for (let i = 0; i < 3; i++) await tick();
  const t2 = h.transports[1]!;
  assert.deepEqual(t2.types(), ["open"], "다시 열기가 먼저");
  t2.reply(okOpen(t2.last().id));
  for (let i = 0; i < 3; i++) await tick();
  assert.deepEqual(t2.types(), ["open", "line-font-sample"]);
  const result = { slot: { key: "s1:12 0", baseName: "X", embedded: true, kind: "type0" as const, serif: null, bold: null, judgeable: true }, names: [], nonEmbeddedNames: [], identity: true, widths: [], unreadable: 0 };
  t2.reply({ id: t2.last().id, ok: true, type: "line-font-sample", result });
  assert.deepEqual(await p, result);
  const ctrl = new AbortController();
  const q = settled(h.client.lineFontSample("s1", 0, "s1:12 0", ctrl.signal));
  await tick();
  const req = t2.last();
  ctrl.abort();
  assert.ok(isCancelledError(await q));
  assert.deepEqual(t2.cancels, [req.id]);
});

test("client + session: 실제 세션으로 줄 정보를 받는다", async () => {
  const { lineDoc, simpleFont } = await import("./test-support/line-docs.ts");
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (AB) Tj ET"], (c) => ({ F1: simpleFont(c) }));
  const bytes = await doc.save({ useObjectStreams: false });
  const h = makeHarness({ make: () => new SessionTransport() });
  await h.client.open("s1", bytes.slice().buffer as ArrayBuffer);
  const info = await h.client.lineInfo("s1", 0, 0, []);
  assert.deepEqual(info.lines.map((l) => l.text), ["AB"]);
  assert.deepEqual(await h.client.lineGlyphs("s1"), { next: 1, total: 1 });
});

test("onRespawn: 워커가 죽어 새로 뜰 때 알린다(처음 뜰 때는 알리지 않는다). 돌려준 함수로 푼다(4단계 A 최종 검토 Minor 3)", async () => {
  const h = makeHarness();
  let n = 0;
  const off = h.client.onRespawn(() => void (n += 1));
  const t = await openOkKit(h);
  assert.equal(n, 0);
  t.crash();
  const p = h.client.build(STATE);
  await tick();
  assert.equal(n, 1);
  off();
  h.client.cancelBuild();
  await p.catch(() => undefined);
  const q = h.client.build(STATE).catch(() => undefined);
  await tick();
  assert.equal(n, 1);
  h.client.dispose();
  await q;
});

test("client imageDraws(5단계 A 과제 2): 요청 모양·결과, 워커가 죽으면 원본을 다시 연 뒤 다시 보내고, 신호를 끊으면 그만두기 알림", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const p = h.client.imageDraws("s1", 2);
  await tick();
  assert.deepEqual({ ...t1.last(), id: 0 }, { id: 0, type: "image-draws", sourceId: "s1", index: 2 });
  t1.crash();
  for (let i = 0; i < 3; i++) await tick();
  const t2 = h.transports[1]!;
  assert.deepEqual(t2.types(), ["open"], "다시 열기가 먼저");
  t2.reply(okOpen(t2.last().id));
  for (let i = 0; i < 3; i++) await tick();
  assert.deepEqual(t2.types(), ["open", "image-draws"]);
  const result = { draws: [], block: "too-many" as const };
  t2.reply({ id: t2.last().id, ok: true, type: "image-draws", result });
  assert.deepEqual(await p, result);
  const ctrl = new AbortController();
  const q = settled(h.client.imageDraws("s1", 0, ctrl.signal));
  await tick();
  const req = t2.last();
  ctrl.abort();
  assert.ok(isCancelledError(await q));
  assert.deepEqual(t2.cancels, [req.id], "신호를 끊으면 워커에 그만두기 알림");
});

const JUDGE_BODY = {
  sourceId: "s1", index: 2, rotation: 90, lines: [EDIT], images: [{ draw: 0, print: "0123456789abcdef", removed: true as const }], target: 0,
  others: [{ index: 1, images: [] }], order: [1, 2],
};

test("client imageJudge(5단계 A 과제 3): 요청 모양·결과, 워커가 죽으면 원본을 다시 연 뒤 다시 보내고, 신호를 끊으면 그만두기 알림", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const p = h.client.imageJudge(JUDGE_BODY);
  await tick();
  assert.deepEqual({ ...t1.last(), id: 0 }, { id: 0, type: "image-judge", ...JUDGE_BODY });
  t1.crash();
  for (let i = 0; i < 3; i++) await tick();
  const t2 = h.transports[1]!;
  assert.deepEqual(t2.types(), ["open"], "다시 열기가 먼저");
  t2.reply(okOpen(t2.last().id));
  for (let i = 0; i < 3; i++) await tick();
  assert.deepEqual(t2.types(), ["open", "image-judge"]);
  const result = { ok: true as const, sharedElsewhere: true };
  t2.reply({ id: t2.last().id, ok: true, type: "image-judge", result });
  assert.deepEqual(await p, result);
  const ctrl = new AbortController();
  const q = settled(h.client.imageJudge(JUDGE_BODY, ctrl.signal));
  await tick();
  const req = t2.last();
  ctrl.abort();
  assert.ok(isCancelledError(await q));
  assert.deepEqual(t2.cancels, [req.id], "신호를 끊으면 워커에 그만두기 알림");
});

test("client: 오류 응답의 image(그리기·까닭)는 EngineError.image 로 되살아난다(꼴이 틀리면 버린다)", async () => {
  const h = harness();
  const t = await openOk(h);
  const p = settled(h.client.imageJudge(JUDGE_BODY));
  await tick();
  t.reply({ id: t.last().id, ok: false, error: { code: "image-edit-refused", message: "거절", image: { draw: 2, why: "outside-clip" } } });
  const e = await p;
  assert.ok(isEngineError(e) && e.code === "image-edit-refused");
  assert.deepEqual(e.image, { draw: 2, why: "outside-clip" });
  const q = settled(h.client.imageJudge(JUDGE_BODY));
  await tick();
  t.reply({ id: t.last().id, ok: false, error: { code: "image-edit-refused", message: "거절", image: { draw: -1, why: "print" } as never } });
  const f = await q;
  assert.ok(isEngineError(f) && f.image === undefined);
});

test("client: 오류 응답의 redact(쪽·영역 id·까닭)는 EngineError.redact 로 되살아난다(꼴이 틀린 영역·쪽은 버린다 — 5단계 B1)", async () => {
  const h = harness();
  const t = await openOk(h);
  const p = settled(h.client.imageJudge(JUDGE_BODY));
  await tick();
  const redact = { pages: [{ page: "a:0", areas: [{ id: 2, reason: "form" }, { id: 0, reason: "form" }, { id: 3, reason: "made-up" }] }, { page: 3, areas: [{ id: 1, reason: "form" }] }] };
  t.reply({ id: t.last().id, ok: false, error: { code: "redact-blocked", message: "막힘", redact } as never });
  const e = await p;
  assert.ok(isEngineError(e) && e.code === "redact-blocked");
  assert.deepEqual(e.redact, { pages: [{ page: "a:0", areas: [{ id: 2, reason: "form" }] }] });
  const q = settled(h.client.imageJudge(JUDGE_BODY));
  await tick();
  t.reply({ id: t.last().id, ok: false, error: { code: "redact-blocked", message: "막힘", redact: { pages: "x" } as never } });
  const f = await q;
  assert.ok(isEngineError(f) && f.redact === undefined);
});

test("client lineInfo·lineJudge: images 를 주면 요청에 싣고(lineJudge 는 회전을 싣지 않는다 — 최종 검토 I1), 주지 않으면 키가 없다(5단계 A 개정 1 D12′)", async () => {
  const h = harness();
  const t = await openOk(h);
  const images = [{ draw: 0, print: "0123456789abcdef", removed: true as const }];
  const a = settled(h.client.lineInfo("s1", 0, 0, [], undefined, images));
  await tick();
  assert.deepEqual((t.last() as { images?: unknown }).images, images);
  const b = settled(h.client.lineJudge("s1", 0, EDIT, []));
  await tick();
  assert.equal(Object.hasOwn(t.last(), "images"), false);
  assert.equal(Object.hasOwn(t.last(), "rotation"), false);
  const c = settled(h.client.lineJudge("s1", 0, EDIT, [], undefined, images));
  await tick();
  assert.deepEqual([(t.last() as { images?: unknown }).images, Object.hasOwn(t.last(), "rotation")], [images, false]);
  h.client.dispose();
  await a;
  await b;
  await c;
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** 빈 계획 결과(5단계 B3 과제 2 — 남은 곳 보고 remnants 가 늘 든다) */
const PLAN_RESULT = { pages: [], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS };

test("client redactPlan(5단계 B1 과제 7): 요청 모양, 진행을 그 계획 번호로 묻고 줄지 않게 알리며 끝에 total, 끝나면 묻기를 멈춘다", async () => {
  const h = harness();
  const t = await openOk(h);
  const seen: RedactPlanProgress[] = [];
  const candidates = { "s1:0": [1, 2] };
  const p = h.client.redactPlan(STATE, candidates, EMPTY_ASSETS, (pr) => seen.push(pr), new AbortController().signal);
  await tick();
  const plan = t.last();
  assert.deepEqual({ ...plan, id: 0 }, { id: 0, type: "redact-plan", sourceId: "s1", state: STATE, candidates, assets: EMPTY_ASSETS });
  const answer = async (result: unknown) => {
    await sleep(REDACT_PROGRESS_POLL_MS + 30);
    const q = t.last();
    assert.deepEqual({ ...q, id: 0 }, { id: 0, type: "redact-plan-progress", job: plan.id });
    t.reply({ id: q.id, ok: true, type: "redact-plan-progress", result: result as RedactPlanProgress });
    await tick();
  };
  // 5단계 B2 과제 9(D23): 총량을 알기 전 단계(open → survey)도 알린다 — 값 0/0 과 그 단계 이름
  await answer({ next: 0, total: 0, phase: "open", images: 0 });
  await answer({ next: 0, total: 0, phase: "survey", images: 0 });
  await answer({ next: 0, total: 0, phase: "open", images: 0 }); // 되돌아간 단계(워커가 다시 떠 처음부터)는 알리지 않는다
  await answer({ next: 1, total: 3, phase: "work", images: 1 });
  await answer({ next: 0, total: 3, phase: "work", images: 1 }); // 줄어든 값은 알리지 않는다
  await answer({ next: 2, total: 3, images: 1 }); // phase 없음 — 워커 경계 거르기가 거절한다(묻기 실패는 버린다)
  await answer({ next: 2, total: 3, phase: "done", images: 1 }); // 모르는 단계도 거절
  await answer({ next: 2, total: 3, phase: "work" }); // images 없음 — 거절(5단계 B2 과제 10 — T10-3)
  await answer({ next: 2, total: 3, phase: "work", images: 1 });
  const result = PLAN_RESULT;
  t.reply({ id: plan.id, ok: true, type: "redact-plan", result });
  assert.deepEqual(await p, result);
  assert.deepEqual(seen, [
    { next: 0, total: 0, phase: "open", images: 0 }, { next: 0, total: 0, phase: "survey", images: 0 },
    { next: 1, total: 3, phase: "work", images: 1 }, { next: 2, total: 3, phase: "work", images: 1 }, { next: 3, total: 3, phase: "work", images: 1 },
  ]);
  const posted = t.posted.length;
  await sleep(REDACT_PROGRESS_POLL_MS * 2);
  assert.equal(t.posted.length, posted, "끝난 뒤에는 묻지 않는다");
});

test("client redactPlan(5단계 B3 과제 2 — D14): work 뒤 remnant 는 앞선 값만 알리고, 결과가 나오면 마지막이 remnant 여도 끝 칸 next = total 을 알린다", async () => {
  const h = harness();
  const t = await openOk(h);
  const seen: RedactPlanProgress[] = [];
  const p = h.client.redactPlan(STATE, {}, EMPTY_ASSETS, (pr) => seen.push(pr), new AbortController().signal);
  await tick();
  const plan = t.last();
  const answer = async (result: unknown) => {
    await sleep(REDACT_PROGRESS_POLL_MS + 30);
    t.reply({ id: t.last().id, ok: true, type: "redact-plan-progress", result: result as RedactPlanProgress });
    await tick();
  };
  await answer({ next: 5, total: 12, phase: "work", images: 0 });
  await answer({ next: 6, total: 12, phase: "remnant", images: 0 });
  await answer({ next: 4, total: 12, phase: "remnant", images: 0 }); // 줄어든 값은 알리지 않는다
  await answer({ next: 7, total: 12, phase: "work", images: 0 }); // 되돌아간 단계도 알리지 않는다
  await answer({ next: 0, total: 0, phase: "remnant", images: 0 }); // 총량을 아는 단계의 0/0 은 꼴이 틀렸다
  t.reply({ id: plan.id, ok: true, type: "redact-plan", result: PLAN_RESULT });
  await p;
  assert.deepEqual(seen, [
    { next: 5, total: 12, phase: "work", images: 0 }, { next: 6, total: 12, phase: "remnant", images: 0 }, { next: 12, total: 12, phase: "remnant", images: 0 },
  ]);
});

test("client redactPlan(5단계 B2 과제 9): 진행 응답의 꼴이 틀리면(phase 없음·모르는 phase, next > total, 0/0 이 아닌 open·survey, 정수 아님) 알리지 않는다 — 앞선 알림이 없는 첫 응답이라도", async () => {
  const h = harness();
  const t = await openOk(h);
  const seen: RedactPlanProgress[] = [];
  const p = h.client.redactPlan(STATE, {}, EMPTY_ASSETS, (pr) => seen.push(pr), new AbortController().signal);
  await tick();
  const plan = t.last();
  // 고침 1 I1: phase 없음·모르는 phase 를 먼저 보낸다 — 앞선 알림이 없어(last === null) 워커 경계 거르기가 없으면 알림이 생긴다
  const bad = [
    { next: 0, total: 0, images: 0 }, { next: 0, total: 0, phase: "done", images: 0 }, { next: 1, total: 3, images: 0 },
    { next: 4, total: 3, phase: "work", images: 0 }, { next: 1, total: 3, phase: "survey", images: 0 }, { next: 0.5, total: 3, phase: "work", images: 0 },
    { next: 0, total: 0, phase: "work", images: 0 }, { next: 1, total: 3, phase: "work" }, { next: 1, total: 3, phase: "work", images: 3 }, { next: 0, total: 0, phase: "open", images: 1 },
  ];
  for (const result of bad) {
    await sleep(REDACT_PROGRESS_POLL_MS + 30);
    t.reply({ id: t.last().id, ok: true, type: "redact-plan-progress", result: result as RedactPlanProgress });
    await tick();
  }
  t.reply({ id: plan.id, ok: true, type: "redact-plan", result: PLAN_RESULT });
  await p;
  assert.deepEqual(seen, []);
});

test("client redactPlan: 신호를 끊으면 cancelled 와 그만두기 알림, 워커가 죽으면 원본을 다시 연 뒤 다시 보낸다", async () => {
  const h = harness();
  const t1 = await openOk(h);
  const p = h.client.redactPlan(STATE, {}, EMPTY_ASSETS, () => undefined, new AbortController().signal);
  await tick();
  t1.crash();
  for (let i = 0; i < 3; i++) await tick();
  const t2 = h.transports[1]!;
  assert.deepEqual(t2.types(), ["open"], "다시 열기가 먼저");
  t2.reply(okOpen(t2.last().id));
  for (let i = 0; i < 3; i++) await tick();
  assert.deepEqual(t2.types(), ["open", "redact-plan"]);
  t2.reply({ id: t2.last().id, ok: true, type: "redact-plan", result: { ...PLAN_RESULT, imageObjectsKept: 2 } });
  assert.equal((await p).imageObjectsKept, 2);
  const ctrl = new AbortController();
  const q = settled(h.client.redactPlan(STATE, {}, EMPTY_ASSETS, () => undefined, ctrl.signal));
  await tick();
  const req = t2.last();
  ctrl.abort();
  assert.ok(isCancelledError(await q));
  assert.deepEqual(t2.cancels, [req.id], "신호를 끊으면 워커에 그만두기 알림");
});

/** 꼴이 바른 쪽 보고(5단계 B2 과제 2) — 시험이 칸 하나씩 망가뜨린다 */
const goodReport = () => ({
  page: "s1:0",
  pageBlocked: null,
  extrasRemoved: [],
  areas: [{ id: 1, blocked: null, reasons: [], counts: { ...emptyCounts(), imagesPartial: 1 } }],
  rewrite: { ...emptyRewrite(), images: 1, bytesBefore: 10, bytesAfter: 12 },
  whole: { ...emptyWhole(), "too-large": 1 },
  loaderFailed: false,
});

test("client(5단계 B2 과제 2): 워커 경계에서 가리기 보고의 까닭·통째로 지운 까닭·다시 쓰기 사실·셈을 거른다(어긋나면 거절)", async () => {
  const h = harness();
  const t = await openOk(h);
  const plan = async (page: unknown, extra: Record<string, unknown> = {}) => {
    const p = h.client.redactPlan(STATE, {}, EMPTY_ASSETS, () => undefined, new AbortController().signal).catch((e: unknown) => e);
    await tick();
    t.reply({ id: t.last().id, ok: true, type: "redact-plan", result: { ...PLAN_RESULT, pages: [page], ...extra } as never });
    return p;
  };
  const good = goodReport();
  assert.deepEqual(await plan(good), { ...PLAN_RESULT, pages: [good] }, "바른 것은 통과");
  const bad: [string, unknown][] = [
    ["reasons 값", { ...good, areas: [{ ...good.areas[0], reasons: ["nope"] }] }],
    ["reasons 배열 아님", { ...good, areas: [{ ...good.areas[0], reasons: "form" }] }],
    ["whole 열쇠", { ...good, whole: { x: 1 } }],
    ["whole 값", { ...good, whole: { ...emptyWhole(), unsupported: 1.5 } }],
    ["rewrite 음수", { ...good, rewrite: { ...good.rewrite, bytesAfter: -1 } }],
    ["rewrite 무한", { ...good, rewrite: { ...good.rewrite, lossy: Infinity } }],
    ["셈 음수", { ...good, areas: [{ ...good.areas[0], counts: { ...emptyCounts(), imagesWhole: -1 } }] }],
    ["셈 빠짐", { ...good, areas: [{ ...good.areas[0], counts: { glyphs: 1 } }] }],
    ["whole 배열", { ...good, whole: [] }],
    ["rewrite 배열", { ...good, rewrite: Object.assign([], good.rewrite) }],
    ["rewrite 정수 아님", { ...good, rewrite: { ...good.rewrite, bytesAfter: 1.5 } }],
    ["셈 정수 아님", { ...good, areas: [{ ...good.areas[0], counts: { ...emptyCounts(), glyphs: 0.5 } }] }],
  ];
  for (const [what, page] of bad) {
    const e = await plan(page);
    assert.ok(isEngineError(e) && e.code === "internal", what);
  }
  const e = await plan(good, { formObjectsKept: -1 });
  assert.ok(isEngineError(e) && e.code === "internal", "formObjectsKept 음수");
  // 5단계 B3 과제 2: 남은 곳 보고(remnants)의 꼴도 거른다 — 없거나 셈이 틀리면 거절
  for (const remnants of [undefined, { ...EMPTY_REMNANTS, unmapped: -1 }, { ...EMPTY_REMNANTS, termList: [1] }]) {
    const bad = await plan(good, { remnants });
    assert.ok(isEngineError(bad) && bad.code === "internal", `remnants ${JSON.stringify(remnants)?.slice(0, 40)}`);
  }
  // 5단계 B2 과제 9: 풀개 불러오기 실패 칸도 거른다(참·거짓만)
  for (const loaderFailed of ["yes", undefined, 1, null]) {
    const bad = await plan({ ...good, loaderFailed });
    assert.ok(isEngineError(bad) && bad.code === "internal", `loaderFailed ${String(loaderFailed)}`);
  }
});

test("client(5단계 B2 과제 9): redact-plan 결과의 formObjectsKept·imageObjectsKept·쪽 rewrite·whole·loaderFailed·영역 reasons 가 클라이언트까지 그대로", async () => {
  const h = harness();
  const t = await openOk(h);
  const p = h.client.redactPlan(STATE, {}, EMPTY_ASSETS, () => undefined, new AbortController().signal);
  await tick();
  const page = {
    ...goodReport(),
    areas: [
      { id: 1, blocked: null, reasons: [], counts: { ...emptyCounts(), imagesPartial: 1, imagesWhole: 2 } },
      { id: 2, blocked: "form", reasons: ["form", "pattern", "form-limit"], counts: emptyCounts() },
    ],
    rewrite: { images: 3, lossy: 1, depthChanged: 1, bytesBefore: 100, bytesAfter: 140, formCopies: 2 },
    whole: { "decode-failed": 1, unsupported: 2, "too-large": 3, "copy-limit": 4 },
    loaderFailed: true,
  };
  const result = { ...PLAN_RESULT, pages: [page], imageObjectsKept: 2, formObjectsKept: 1 };
  t.reply({ id: t.last().id, ok: true, type: "redact-plan", result: result as never });
  assert.deepEqual(await p, result);
});

test("client(5단계 B2 과제 2): 만들기 응답의 redactionReports 도 같은 거르기를 거친다", async () => {
  const h = harness();
  const t = await openOk(h);
  const build = async (reports: unknown) => {
    const p = h.client.build(STATE).catch((e: unknown) => e);
    await tick();
    const res = okBuild(t.last().id) as Extract<EngineResponse, { type: "build"; ok: true }>;
    t.reply({ ...res, result: { ...res.result, detail: { ...res.result.detail, redactionReports: reports as never } } });
    return p;
  };
  assert.ok(!isEngineError(await build([goodReport()])), "바른 것은 통과");
  assert.ok(!isEngineError(await build(undefined)), "가리기가 없는 저장(칸 없음)은 통과");
  const e = await build([{ ...goodReport(), whole: { x: 1 } }]);
  assert.ok(isEngineError(e) && e.code === "internal");
});

test("client(5단계 B2 과제 9): 만들기 응답의 가리기 합계(detail.redactions)는 rewrite·whole·loaderFailed 까지 거르고, 바른 것은 그대로 넘긴다", async () => {
  const h = harness();
  const t = await openOk(h);
  const build = async (redactions: unknown) => {
    const p = h.client.build(STATE).catch((e: unknown) => e);
    await tick();
    const res = okBuild(t.last().id) as Extract<EngineResponse, { type: "build"; ok: true }>;
    t.reply({ ...res, result: { ...res.result, detail: { ...res.result.detail, redactions: redactions as never, redactionReports: [goodReport()] as never } } });
    return p;
  };
  const good = {
    ...emptyCounts(), imagesPartial: 1, imageObjectsKept: 1, formObjectsKept: 2,
    rewrite: { ...emptyRewrite(), images: 1, bytesBefore: 10, bytesAfter: 12, formCopies: 1 }, whole: { ...emptyWhole(), "decode-failed": 1 }, loaderFailed: true,
  };
  const ok = await build(good);
  assert.ok(!isEngineError(ok), "바른 것은 통과");
  assert.deepEqual((ok as { detail: { redactions: unknown } }).detail.redactions, good);
  const bad: [string, unknown][] = [
    ["rewrite 없음", { ...good, rewrite: undefined }],
    ["rewrite 음수", { ...good, rewrite: { ...good.rewrite, bytesAfter: -1 } }],
    ["whole 없음", { ...good, whole: undefined }],
    ["whole 열쇠", { ...good, whole: { nope: 1 } }],
    ["loaderFailed 없음", { ...good, loaderFailed: undefined }],
    ["loaderFailed 숫자", { ...good, loaderFailed: 0 }],
    ["formObjectsKept 정수 아님", { ...good, formObjectsKept: 0.5 }],
  ];
  for (const [what, r] of bad) {
    const e = await build(r);
    assert.ok(isEngineError(e) && e.code === "internal", what);
  }
});

// ── 5단계 D 과제 10: 문단 후보·판정 — 줄 요청과 같은 길(원본 하나를 다시 열고, 신호로 그만두면 워커에도 알림), 응답 꼴은 워커 경계에서 거른다 ──
const PARA = { lines: [0, 1], prints: ["0123456789abcdef", "fedcba9876543210"], text: "AB CD" };
const PARA_OK = { ok: true as const, verdict: { lines: 2, grown: 0, overlap: false }, unchanged: false, flow: [{ text: "AB", box: [0, 0, 1, 1] as const }], overlaps: [], box: [0, 0, 1, 1] as const };

test("client paragraphCandidate·paragraphJudge: 요청 모양(선택 인자는 주지 않으면 키가 없다)과 결과", async () => {
  const h = harness();
  const t = await openOk(h);
  const c = h.client.paragraphCandidate("s1", 2, 5);
  await tick();
  assert.deepEqual({ ...t.last(), id: 0 }, { id: 0, type: "paragraph-candidate", sourceId: "s1", index: 2, line: 5 });
  assert.deepEqual(t.transfers.at(-1), []);
  t.reply({ id: t.last().id, ok: true, type: "paragraph-candidate", result: { chain: [5, 6], refusal: null } });
  assert.deepEqual(await c, { chain: [5, 6], refusal: null });
  const c2 = h.client.paragraphCandidate("s1", 2, 5, undefined, [[1, 2, 3, 4]]);
  await tick();
  assert.deepEqual((t.last() as { redactions?: unknown }).redactions, [[1, 2, 3, 4]]);
  t.reply({ id: t.last().id, ok: true, type: "paragraph-candidate", result: { chain: [], refusal: "blocked", block: "redacted" } });
  assert.deepEqual(await c2, { chain: [], refusal: "blocked", block: "redacted" });

  const j = h.client.paragraphJudge("s1", 1, PARA, [], [EDIT]);
  await tick();
  assert.deepEqual({ ...t.last(), id: 0 }, { id: 0, type: "paragraph-judge", sourceId: "s1", index: 1, edit: PARA, others: [], lines: [EDIT] });
  t.reply({ id: t.last().id, ok: true, type: "paragraph-judge", result: PARA_OK });
  assert.deepEqual(await j, PARA_OK);
  const images = [{ draw: 0, print: "0123456789abcdef", removed: true as const }];
  const j2 = h.client.paragraphJudge("s1", 1, PARA, [], [], undefined, images, [[1, 2, 3, 4]]);
  await tick();
  assert.deepEqual([(t.last() as { images?: unknown }).images, (t.last() as { redactions?: unknown }).redactions], [images, [[1, 2, 3, 4]]]);
  t.reply({ id: t.last().id, ok: true, type: "paragraph-judge", result: { ok: false, reason: "taken", line: 1 } });
  assert.deepEqual(await j2, { ok: false, reason: "taken", line: 1 });
});

test("client lineInfo·lineJudge: paragraphs·redactions 를 주면 요청에 싣고, 주지 않으면 키가 없다(5단계 D 과제 10 — 개정 2 F4)", async () => {
  const h = harness();
  const t = await openOk(h);
  const a = settled(h.client.lineInfo("s1", 0, 0, [], undefined, undefined, undefined, [PARA]));
  await tick();
  assert.deepEqual([(t.last() as { paragraphs?: unknown }).paragraphs, Object.hasOwn(t.last(), "images"), Object.hasOwn(t.last(), "redactions")], [[PARA], false, false]);
  const b = settled(h.client.lineJudge("s1", 0, EDIT, [], undefined, undefined, [PARA], [[1, 2, 3, 4]]));
  await tick();
  assert.deepEqual([(t.last() as { paragraphs?: unknown }).paragraphs, (t.last() as { redactions?: unknown }).redactions], [[PARA], [[1, 2, 3, 4]]]);
  const c = settled(h.client.lineJudge("s1", 0, EDIT, []));
  await tick();
  assert.deepEqual([Object.hasOwn(t.last(), "paragraphs"), Object.hasOwn(t.last(), "redactions")], [false, false]);
  h.client.dispose();
  await a;
  await b;
  await c;
});

test("client paragraphJudge·paragraphCandidate: 신호를 끊으면 cancelled 와 워커에 그만두기 알림, 워커가 죽으면 원본을 다시 연 뒤 다시 보낸다", async () => {
  const h = harness();
  const t = await openOk(h);
  const ctrl = new AbortController();
  const p = settled(h.client.paragraphJudge("s1", 0, PARA, [], [], ctrl.signal));
  await tick();
  const req = t.last();
  assert.equal(req.type, "paragraph-judge");
  ctrl.abort();
  assert.ok(isCancelledError(await p));
  assert.deepEqual(t.cancels, [req.id]);
  const q = h.client.paragraphCandidate("s1", 0, 0);
  await tick();
  t.crash();
  for (let i = 0; i < 4; i++) await tick();
  const t2 = h.transports[1]!;
  const reopen = t2.posted.find((r) => r.type === "open");
  assert.ok(reopen !== undefined, "원본을 다시 연다");
  t2.reply(okOpen(reopen.id));
  for (let i = 0; i < 4; i++) await tick();
  const again = t2.posted.find((r) => r.type === "paragraph-candidate")!;
  t2.reply({ id: again.id, ok: true, type: "paragraph-candidate", result: { chain: [0, 1], refusal: null } });
  assert.deepEqual(await q, { chain: [0, 1], refusal: null });
});

test("client paragraphJudge·paragraphCandidate: 꼴이 틀린 응답(모르는 까닭·줄 번호·상자)은 internal(워커 경계 — 개정 2 F14)", async () => {
  const h = harness();
  const t = await openOk(h);
  const bad: unknown[] = [
    { ok: false, reason: "nope" },
    { ok: false, reason: "taken", line: -1 },
    { ok: false, reason: "blocked", block: "zzz" },
    { ...PARA_OK, box: [0, 0, 1] },
    { ...PARA_OK, unchanged: "no" },
    { ...PARA_OK, flow: [{ text: 1, box: [0, 0, 1, 1] }] },
    { ...PARA_OK, verdict: { lines: -1, grown: 0, overlap: false } },
    // 과제 14 — 문단 입력 칸의 글꼴 고르기가 needs 를 읽는다(과제 10 m3): 조각·글자의 꼴까지 본다
    { ok: false, reason: "glyph-missing", needs: [{ slot: "a:1 0 R", chars: ["가"] }] },
    { ok: false, reason: "glyph-missing", needs: [{ slot: { ...NEED_SLOT, kind: "zzz" }, chars: ["가"] }] },
    { ok: false, reason: "glyph-missing", needs: [{ slot: NEED_SLOT, chars: [1] }] },
    { ok: false, reason: "glyph-missing", needs: [null] },
    null,
  ];
  for (const result of bad) {
    const p = settled(h.client.paragraphJudge("s1", 0, PARA, [], []));
    await tick();
    t.reply({ id: t.last().id, ok: true, type: "paragraph-judge", result } as never);
    const e = await p;
    assert.ok(isEngineError(e) && e.code === "internal", JSON.stringify(result));
  }
  for (const result of [{ chain: [0, 1], refusal: "nope" }, { chain: [-1], refusal: null }, { chain: "x", refusal: null }, { chain: [], refusal: null, block: "zzz" }]) {
    const p = settled(h.client.paragraphCandidate("s1", 0, 0));
    await tick();
    t.reply({ id: t.last().id, ok: true, type: "paragraph-candidate", result } as never);
    const e = await p;
    assert.ok(isEngineError(e) && e.code === "internal", JSON.stringify(result));
  }
  const fine = h.client.paragraphJudge("s1", 0, PARA, [], []);
  await tick();
  t.reply({ id: t.last().id, ok: true, type: "paragraph-judge", result: { ok: false, reason: "erase-refused", line: 3, lineReason: "verify" } });
  assert.deepEqual(await fine, { ok: false, reason: "erase-refused", line: 3, lineReason: "verify" });
  const missing = { ok: false, reason: "glyph-missing", char: "가", needs: [{ slot: NEED_SLOT, chars: ["가"] }] };
  const glyph = h.client.paragraphJudge("s1", 0, PARA, [], []);
  await tick();
  t.reply({ id: t.last().id, ok: true, type: "paragraph-judge", result: missing } as never);
  assert.deepEqual(await glyph, missing);
});

// 5단계 D 과제 15(과제 10 m3 마지막 넘김): 화면이 읽는 줄 정보의 문단 칸(LinePageInfo.paragraphs·LineInfo.paragraph)도 워커 경계에서 거른다
test("client lineInfo: 바른 문단 칸은 그대로 받고, 꼴이 틀린 문단 칸은 internal", async () => {
  const h = harness();
  const t = await openOk(h);
  const line = (n: number, paragraph?: number) => ({ line: n, text: "t", ...(paragraph !== undefined ? { paragraph } : {}) });
  const info = { lines: [line(0, 0), line(1, 0), line(2)], block: null, paragraphs: [{ lines: [0, 1], box: [0, 0, 1, 1], flow: [{ text: "AB", box: [0, 0, 1, 1] }], verdict: { lines: 2, grown: 0, overlap: false } }] };
  const ok = h.client.lineInfo("s1", 0, 0, [], undefined, undefined, undefined, [PARA]);
  await tick();
  t.reply({ id: t.last().id, ok: true, type: "line-info", result: info } as never);
  assert.deepEqual(await ok, info);
  for (const result of [{ ...info, paragraphs: [] }, { ...info, lines: [line(0, 1)] }, { lines: [line(0, 0)], block: null }, { ...info, paragraphs: [{ ...info.paragraphs[0], box: [0, 0] }] }]) {
    const p = settled(h.client.lineInfo("s1", 0, 0, [], undefined, undefined, undefined, [PARA]));
    await tick();
    t.reply({ id: t.last().id, ok: true, type: "line-info", result } as never);
    const e = await p;
    assert.ok(isEngineError(e) && e.code === "internal", JSON.stringify(result));
  }
});

const NEED_SLOT = { key: "a:1 0 R", baseName: "Batang", embedded: true, kind: "type0", serif: true, bold: null, judgeable: true };

test("client paragraphCandidate: 신호를 끊으면 cancelled 와 워커에 그만두기 알림, 미리 끊긴 신호면 보내지 않는다(검토 m1)", async () => {
  const h = harness();
  const t = await openOk(h);
  const ctrl = new AbortController();
  const p = settled(h.client.paragraphCandidate("s1", 0, 0, ctrl.signal));
  await tick();
  const req = t.last();
  assert.equal(req.type, "paragraph-candidate");
  ctrl.abort();
  await tick();
  assert.deepEqual(t.cancels, [req.id], "신호가 줄 요청 길에 닿아 워커에 그만두기 알림이 간다"); // 신호를 버리면 여기서 실패한다(멈추지 않고)
  t.reply({ id: req.id, ok: true, type: "paragraph-candidate", result: { chain: [0, 1], refusal: null } }); // 늦은 답은 버린다
  assert.ok(isCancelledError(await p));
  const pre = new AbortController();
  pre.abort();
  assert.ok(isCancelledError(await settled(h.client.paragraphCandidate("s1", 0, 0, pre.signal, [[1, 2, 3, 4]]))));
  await tick();
  assert.deepEqual(t.types(), ["open", "paragraph-candidate"]);
});
