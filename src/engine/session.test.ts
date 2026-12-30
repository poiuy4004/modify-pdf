import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "../core/doc-state.ts";
import type { DocState } from "../core/doc-state.ts";
import { EMPTY_ASSETS } from "./protocol.ts";
import type { EngineRequest } from "./protocol.ts";
import { MALFORMED_REQUEST_TEXT, createSession } from "./session.ts";
import { NormalizedShelf } from "./preview-shelf.ts";
import { ImagePrepCache } from "./image-prep.ts";
import { normalizeDocument } from "./rewrite.ts";
import { pngOf } from "./test-support/object-docs.ts";
import { previewState } from "../core/preview-state.ts";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { SessionReply } from "./session.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { NO_SCRUBS } from "../core/scrubs.ts";
import { NO_FIELD_VALUES } from "../core/form-values.ts";
import { fontPayload as layoutFonts } from "./test-support/fonts.ts";

function freshBuffer(name: string): ArrayBuffer {
  return readFixture(name).slice().buffer as ArrayBuffer;
}
function pristine(pageCount: number, byteLength: number): DocState {
  return createDocState({ id: "s1", name: "a.pdf", byteLength, pageCount });
}
function open(id: number, name: string, password?: string): EngineRequest {
  return { id, type: "open", sourceId: "s1", bytes: freshBuffer(name), password };
}
/** 워커 경계를 흉내 낸다: 응답을 구조화 복제하며 transfer 목록의 버퍼를 실제로 분리한다 */
function crossBoundary(reply: SessionReply): SessionReply["response"] {
  return structuredClone(reply.response, { transfer: reply.transfer });
}
function errorCode(reply: SessionReply): string | undefined {
  return reply.response.ok ? undefined : reply.response.error.code;
}

test("session: open → build 는 원본 그대로(identity, transfer 1개)", async () => {
  const session = createSession();
  const opened = await session.handle(open(1, "ko-nanumgothic.pdf"));
  assert.ok(opened.response.ok && opened.response.type === "open");
  const { result } = opened.response;
  assert.equal(result.sourceId, "s1");
  assert.ok(result.pages.length > 0);
  assert.equal(result.encryption, null);
  assert.equal(result.byteLength, readFixture("ko-nanumgothic.pdf").length);
  assert.equal(opened.transfer.length, 0);

  const built = await session.handle({ id: 2, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state: pristine(result.pages.length, result.byteLength) });
  assert.ok(built.response.ok && built.response.type === "build");
  assert.equal(built.response.result.identity, true);
  assert.equal(built.transfer.length, 1);
  assert.equal(built.transfer[0], built.response.result.bytes);
  assert.deepEqual(new Uint8Array(built.response.result.bytes), readFixture("ko-nanumgothic.pdf"));
});

test("session: 결과를 transfer 로 내보내도 세션이 든 원본은 분리되지 않는다", async () => {
  const session = createSession();
  const opened = await session.handle(open(1, "ko-nanumgothic.pdf"));
  assert.ok(opened.response.ok && opened.response.type === "open");
  const state = pristine(opened.response.result.pages.length, opened.response.result.byteLength);

  const first = await session.handle({ id: 2, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state });
  const sent = first.response.ok && first.response.type === "build" ? first.response.result.bytes : null;
  assert.ok(sent);
  const received = crossBoundary(first);
  assert.equal(sent.byteLength, 0, "보낸 버퍼는 분리된다");
  assert.ok(received.ok && received.type === "build" && received.result.bytes.byteLength > 0);

  const second = await session.handle({ id: 3, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state });
  assert.ok(second.response.ok && second.response.type === "build");
  assert.deepEqual(new Uint8Array(second.response.result.bytes), readFixture("ko-nanumgothic.pdf"));
});

test("session: forceRewrite 는 다시 쓴 결과(identity false)를 transfer 로 준다", async () => {
  const session = createSession();
  const opened = await session.handle(open(1, "ko-nanumgothic.pdf"));
  assert.ok(opened.response.ok && opened.response.type === "open");
  const state = pristine(opened.response.result.pages.length, opened.response.result.byteLength);
  const built = await session.handle({ id: 2, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state, forceRewrite: true });
  assert.ok(built.response.ok && built.response.type === "build");
  assert.equal(built.response.result.identity, false);
  assert.equal(built.transfer.length, 1);
  assert.ok(built.response.result.bytes.byteLength > 0);
});

test("session: 열기 전 build 는 internal", async () => {
  const reply = await createSession().handle({ id: 1, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state: pristine(1, 1) });
  assert.equal(errorCode(reply), "internal");
  assert.equal(reply.response.id, 1);
});

test("session: 암호 없이는 password-required, 틀린 암호는 password-incorrect, 맞는 암호는 열림", async () => {
  const session = createSession();
  assert.equal(errorCode(await session.handle(open(1, "ko-nanumgothic-open.pdf"))), "password-required");
  const wrong = errorCode(await session.handle(open(2, "ko-nanumgothic-open.pdf", "wrong-pw")));
  assert.equal(wrong, "password-incorrect");
  const ok = await session.handle(open(3, "ko-nanumgothic-open.pdf", "test1234"));
  assert.ok(ok.response.ok && ok.response.type === "open");
  assert.ok(ok.response.result.encryption !== null);
});

test("session: PDF 가 아닌 바이트는 not-pdf, 예외를 던지지 않는다", async () => {
  const bytes = new TextEncoder().encode("hello world, not a pdf").buffer as ArrayBuffer;
  const reply = await createSession().handle({ id: 1, type: "open", sourceId: "s1", bytes });
  assert.equal(errorCode(reply), "not-pdf");
});

test("session: close 뒤 build 는 internal", async () => {
  const session = createSession();
  const opened = await session.handle(open(1, "ko-nanumgothic.pdf"));
  assert.ok(opened.response.ok);
  const closed = await session.handle({ id: 2, type: "close" });
  assert.ok(closed.response.ok && closed.response.type === "close");
  assert.equal(errorCode(await session.handle({ id: 3, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state: pristine(1, 1) })), "internal");
});

test("session: 동시에 들어온 요청도 들어온 순서대로 처리한다(열기 직후 build)", async () => {
  const session = createSession();
  const p1 = session.handle(open(1, "ko-nanumgothic.pdf"));
  const p2 = session.handle({ id: 2, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state: pristine(1, 1) });
  const [a, b] = await Promise.all([p1, p2]);
  assert.ok(a.response.ok);
  assert.ok(b.response.ok);
});

test("session: 다른 문서(sourceId)를 노린 build 는 internal 로 거절한다", async () => {
  const session = createSession();
  await session.handle(open(1, "ko-nanumgothic.pdf"));
  const reply = await session.handle({ id: 2, type: "build", assets: EMPTY_ASSETS, sourceId: "other", state: pristine(1, 1) });
  assert.equal(errorCode(reply), "internal");
});

test("session: 열기에 실패하면 이전 문서를 버린다(그 뒤 build 는 internal)", async () => {
  const session = createSession();
  await session.handle(open(1, "ko-nanumgothic.pdf"));
  assert.equal(errorCode(await session.handle(open(2, "ko-nanumgothic-open.pdf"))), "password-required");
  assert.equal(errorCode(await session.handle({ id: 3, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state: pristine(1, 1) })), "internal");
});

test("session: 모르는 예외는 internal 과 고정 문구만 보내고 원문은 훅으로만 알린다", async () => {
  const seen: unknown[] = [];
  const session = createSession({ onInternalError: (e) => seen.push(e) });
  await session.handle(open(1, "ko-nanumgothic.pdf"));
  // 세션의 겉모양 검사(모양·바탕·원본 번호)는 통과하고 그 안에서 모르는 예외가 나는 상태(쪽 값이 null — 쪽 목록이 없는 상태는 이제 모양
  // 검사가 거른다, 최종 검토 A2.M11. 가리기 영역 목록 redactions 도 이제 모양 검사가 본다 — 5단계 B1 과제 7)
  const bad = { id: 2, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state: { base: "s1", sources: {}, pages: { "s1:0": null }, order: ["s1:0"], redactions: {}, paragraphEdits: {}, scrubs: NO_SCRUBS, fieldValues: {} } } as unknown as EngineRequest;
  const reply = await session.handle(bad);
  assert.ok(!reply.response.ok);
  assert.equal(reply.response.error.code, "internal");
  assert.ok(!/undefined|Cannot|TypeError/.test(reply.response.error.message), reply.response.error.message);
  assert.equal(seen.length, 1);
  assert.ok(seen[0] instanceof Error);
});

test("session: 양식 칸 값의 꼴이 깨진 상태는 겉모양 검사가 거른다(5단계 C 과제 3)", async () => {
  const seen: unknown[] = [];
  const session = createSession({ onInternalError: (e) => seen.push(e) });
  const opened = await session.handle(open(1, "ko-nanumgothic.pdf"));
  assert.ok(opened.response.ok && opened.response.type === "open");
  const whole = pristine(opened.response.result.pages.length, opened.response.result.byteLength);
  const run = (state: unknown) => session.handle({ id: 2, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state } as unknown as EngineRequest);
  // 대조: 온전한 상태 위에 NO_FIELD_VALUES 면 통과한다 — 아래 거절은 fieldValues 만 깨서 생긴 것이다
  assert.ok((await run({ ...whole, fieldValues: NO_FIELD_VALUES })).response.ok);
  for (const fieldValues of [undefined, [], { x: { value: { kind: "?" }, pages: [0], sans: false } }]) {
    const reply = await run({ ...whole, fieldValues });
    assert.ok(!reply.response.ok);
    assert.equal(reply.response.error.code, "internal");
  }
  assert.equal(seen.length, 0, "고정 문구로 거절 — 모르는 예외가 아니다");
});

test("session: open 응답 전체가 구조화 복제를 통과한다(진단 포함)", async () => {
  for (const name of ["ko-nanumgothic.pdf", "ko-nanumgothic-open.pdf"]) {
    const session = createSession();
    const reply = await session.handle(open(1, name, "test1234"));
    assert.ok(reply.response.ok);
    const copy = structuredClone(reply.response);
    assert.deepEqual(copy, reply.response);
  }
});

test("session: 모르는 요청 종류는 internal 로 응답한다", async () => {
  const reply = await createSession().handle({ id: 9, type: "nope" } as unknown as EngineRequest);
  assert.equal(errorCode(reply), "internal");
});

// ---- 여러 원본(과제 5) ----

function openAs(id: number, sourceId: string, name: string, password?: string): EngineRequest {
  return { id, type: "open", sourceId, bytes: freshBuffer(name), password };
}
function addAs(id: number, sourceId: string, name: string, password?: string): EngineRequest {
  return { id, type: "add-source", sourceId, bytes: freshBuffer(name), password };
}
/** base 를 바탕으로 하고 extra 원본의 쪽 하나를 끝에 붙인 상태 */
function stateWith(base: string, extra: readonly string[] = []): DocState {
  const s = createDocState({ id: base, name: `${base}.pdf`, byteLength: 1, pageCount: 1 });
  const sources = { ...s.sources };
  const pages = { ...s.pages };
  const order = [...s.order];
  for (const id of extra) {
    sources[id] = { id, name: `${id}.pdf`, byteLength: 1, pageCount: 1 };
    pages[`${id}:0`] = { kind: "source", id: `${id}:0`, source: id, sourceIndex: 0, rotation: 0 };
    order.push(`${id}:0`);
  }
  return { ...s, sources, pages, order };
}
function buildReq(id: number, state: DocState, sourceId = state.base): EngineRequest {
  return { id, type: "build", assets: EMPTY_ASSETS, sourceId, state };
}

test("session: open(a) → add-source(b) → a·b 를 가리키는 build 성공, add-source 응답은 OpenResult", async () => {
  const session = createSession();
  assert.ok((await session.handle(openAs(1, "a", "ko-nanumgothic.pdf"))).response.ok);
  const added = await session.handle(addAs(2, "b", "en-times.pdf"));
  assert.ok(added.response.ok && added.response.type === "add-source");
  assert.equal(added.response.result.sourceId, "b");
  assert.ok(added.response.result.pages.length > 0);
  assert.deepEqual(added.response.result.largeImagePages, []);
  const built = await session.handle(buildReq(3, stateWith("a", ["b"])));
  assert.ok(built.response.ok && built.response.type === "build", JSON.stringify(built.response));
});

test("session: open 없이 add-source 는 internal, 같은 번호를 두 번 더하면 internal", async () => {
  const session = createSession();
  assert.equal(errorCode(await session.handle(addAs(1, "b", "en-times.pdf"))), "internal");
  await session.handle(openAs(2, "a", "ko-nanumgothic.pdf"));
  assert.ok((await session.handle(addAs(3, "b", "en-times.pdf"))).response.ok);
  assert.equal(errorCode(await session.handle(addAs(4, "b", "en-times.pdf"))), "internal");
  assert.equal(errorCode(await session.handle(addAs(5, "a", "en-times.pdf"))), "internal", "바탕 번호도 이미 있는 번호");
});

test("session: 손상된 바이트의 add-source 는 그 오류이고 세션은 그대로(a 만 가리키는 build 성공)", async () => {
  const session = createSession();
  await session.handle(openAs(1, "a", "ko-nanumgothic.pdf"));
  const bytes = new TextEncoder().encode("not a pdf at all").buffer as ArrayBuffer;
  const bad = await session.handle({ id: 2, type: "add-source", sourceId: "b", bytes });
  assert.equal(errorCode(bad), "not-pdf");
  assert.ok((await session.handle(buildReq(3, stateWith("a")))).response.ok);
  assert.equal(errorCode(await session.handle(buildReq(4, stateWith("a", ["b"])))), "source-missing");
});

test("session: drop-source(b) 뒤 a·b 를 가리키는 build 는 source-missing, 없는 번호 drop 은 성공, 바탕 drop 은 internal", async () => {
  const session = createSession();
  await session.handle(openAs(1, "a", "ko-nanumgothic.pdf"));
  await session.handle(addAs(2, "b", "en-times.pdf"));
  const dropped = await session.handle({ id: 3, type: "drop-source", sourceId: "b" });
  assert.ok(dropped.response.ok && dropped.response.type === "drop-source");
  const built = await session.handle(buildReq(4, stateWith("a", ["b"])));
  assert.equal(errorCode(built), "source-missing");
  assert.ok(!built.response.ok && /세션에 없는 원본/.test(built.response.error.message));
  assert.ok((await session.handle({ id: 5, type: "drop-source", sourceId: "없는것" })).response.ok);
  assert.equal(errorCode(await session.handle({ id: 6, type: "drop-source", sourceId: "a" })), "internal");
  assert.ok((await session.handle(buildReq(7, stateWith("a")))).response.ok, "바탕은 그대로");
});

test("session: open(c) 는 a·b 를 모두 버린다", async () => {
  const session = createSession();
  await session.handle(openAs(1, "a", "ko-nanumgothic.pdf"));
  await session.handle(addAs(2, "b", "en-times.pdf"));
  assert.ok((await session.handle(openAs(3, "c", "en-times.pdf"))).response.ok);
  assert.equal(errorCode(await session.handle(buildReq(4, stateWith("a")))), "internal");
  assert.equal(errorCode(await session.handle(buildReq(5, stateWith("c", ["b"])))), "source-missing");
  assert.ok((await session.handle(buildReq(6, stateWith("c")))).response.ok);
  // b 번호를 다시 더할 수 있다(앞의 b 는 버려졌다)
  assert.ok((await session.handle(addAs(7, "b", "en-times.pdf"))).response.ok);
});

test("session: close 는 끼워 넣은 원본까지 전부 버린다", async () => {
  const session = createSession();
  await session.handle(openAs(1, "a", "ko-nanumgothic.pdf"));
  await session.handle(addAs(2, "b", "en-times.pdf"));
  await session.handle({ id: 3, type: "close" });
  assert.equal(errorCode(await session.handle(addAs(4, "c", "en-times.pdf"))), "internal", "바탕이 없다");
  await session.handle(openAs(5, "a", "ko-nanumgothic.pdf"));
  assert.equal(errorCode(await session.handle(buildReq(6, stateWith("a", ["b"])))), "source-missing");
});

test("session: state.base 가 세션 바탕과 다르면 internal", async () => {
  const session = createSession();
  await session.handle(openAs(1, "a", "ko-nanumgothic.pdf"));
  await session.handle(addAs(2, "b", "en-times.pdf"));
  // 요청의 sourceId 는 a 인데 상태의 바탕은 b
  assert.equal(errorCode(await session.handle(buildReq(3, stateWith("b", ["a"]), "a"))), "internal");
});

test("session: 암호 걸린 원본도 각자 암호로 더한다", async () => {
  const session = createSession();
  await session.handle(openAs(1, "a", "ko-nanumgothic.pdf"));
  assert.equal(errorCode(await session.handle(addAs(2, "b", "ko-nanumgothic-open.pdf"))), "password-required");
  const ok = await session.handle(addAs(3, "b", "ko-nanumgothic-open.pdf", "test1234"));
  assert.ok(ok.response.ok && ok.response.type === "add-source" && ok.response.result.encryption !== null);
});

test("session: open 응답의 largeImagePages — 보통 fixture 는 빈 배열", async () => {
  const reply = await createSession().handle(open(1, "ko-nanumgothic.pdf"));
  assert.ok(reply.response.ok && reply.response.type === "open");
  assert.deepEqual(reply.response.result.largeImagePages, []);
});

// ── 쪽 미리보기(3단계 과제 6) ─────────────────────────────

function previewReq(id: number, state: DocState, sourceId = state.base): EngineRequest {
  return { id, type: "preview", sourceId, state, assets: EMPTY_ASSETS };
}

test("session preview: 한 쪽짜리 PDF(transfer 1개), 정규화본 파싱본은 그 원본을 놓을 때·닫을 때·바탕을 새로 열 때 놓는다", async () => {
  const shelf = new NormalizedShelf();
  const session = createSession({ normalized: shelf });
  await session.handle(openAs(1, "a", "ko-nanumgothic.pdf"));
  await session.handle(addAs(2, "b", "en-times.pdf"));
  const both = stateWith("a", ["b"]);
  const a = await session.handle(previewReq(3, previewState(both, "a:0")));
  assert.ok(a.response.ok && a.response.type === "preview", JSON.stringify(a.response));
  assert.equal(a.transfer.length, 1);
  const crossed = crossBoundary(a);
  assert.ok(crossed.ok && crossed.type === "preview");
  const doc = await PDFDocument.load(new Uint8Array(crossed.result.bytes));
  assert.equal(doc.getPageCount(), 1);
  assert.ok((await session.handle(previewReq(4, previewState(both, "b:0")))).response.ok);
  assert.deepEqual(shelf.held(), ["a", "b"]);
  assert.ok((await session.handle({ id: 5, type: "drop-source", sourceId: "b" })).response.ok);
  assert.deepEqual(shelf.held(), ["a"]);
  assert.ok((await session.handle({ id: 6, type: "close" })).response.ok);
  assert.deepEqual(shelf.held(), []);
  await session.handle(openAs(7, "a", "ko-nanumgothic.pdf"));
  assert.ok((await session.handle(previewReq(8, previewState(stateWith("a"), "a:0")))).response.ok);
  assert.deepEqual(shelf.held(), ["a"]);
  await session.handle(openAs(9, "c", "en-times.pdf"));
  assert.deepEqual(shelf.held(), [], "바탕을 새로 열면 놓는다");
});

test("session preview: 다른 바탕을 노리면·쪽이 둘이면 internal, 세션에 없는 원본은 source-missing", async () => {
  const session = createSession();
  await session.handle(openAs(1, "a", "ko-nanumgothic.pdf"));
  assert.equal(errorCode(await session.handle(previewReq(2, previewState(stateWith("a"), "a:0"), "other"))), "internal");
  assert.equal(errorCode(await session.handle(previewReq(3, previewState(stateWith("a", ["zz"]), "zz:0")))), "source-missing");
  assert.equal(errorCode(await session.handle(previewReq(4, stateWith("a", ["zz"])))), "source-missing");
  assert.equal(errorCode(await session.handle({ id: 5, type: "normalize", sourceId: "zz" })), "source-missing", "정규화도 같은 코드");
});

test("session preview(검토 M5): 정규화 요청의 바이트를 남겨 첫 미리보기가 정규화를 다시 돌지 않는다. 놓기·닫기 때 함께 놓는다", async () => {
  const calls: string[] = [];
  const shelf = new NormalizedShelf({ normalize: (doc) => (calls.push(String(doc.original.length)), normalizeDocument(doc)) });
  const session = createSession({ normalized: shelf });
  await session.handle(openAs(1, "a", "ko-nanumgothic.pdf"));
  await session.handle(addAs(2, "b", "en-times.pdf"));
  const norm = await session.handle({ id: 3, type: "normalize", sourceId: "b" });
  assert.ok(norm.response.ok && norm.response.type === "normalize");
  crossBoundary(norm); // 화면으로 넘긴 버퍼가 떨어져 나가도 남긴 사본은 그대로다
  assert.deepEqual(shelf.heldBytes(), ["b"]);
  const both = stateWith("a", ["b"]);
  assert.ok((await session.handle(previewReq(4, previewState(both, "b:0")))).response.ok);
  assert.equal(calls.length, 0, "남긴 바이트를 읽었다");
  assert.ok((await session.handle(previewReq(5, previewState(both, "a:0")))).response.ok);
  assert.equal(calls.length, 1, "정규화 요청이 없던 바탕은 미리보기가 정규화한다");
  assert.deepEqual(shelf.heldBytes(), ["b", "a"]);
  assert.ok((await session.handle({ id: 6, type: "drop-source", sourceId: "b" })).response.ok);
  assert.deepEqual(shelf.heldBytes(), ["a"]);
  assert.ok((await session.handle({ id: 7, type: "close" })).response.ok);
  assert.deepEqual(shelf.heldBytes(), []);
});

test("session(검토 I4): PNG 준비물 캐시 — 같은 그림의 둘째 미리보기·저장은 다시 풀지 않고, 저장에 실리지 않은 번호와 닫기·새 바탕에서 놓는다", async () => {
  const images = new ImagePrepCache();
  const session = createSession({ images });
  await session.handle(openAs(1, "a", "ko-nanumgothic.pdf"));
  const frame = { cx: 100, cy: 100, w: 50, h: 50, angle: 0 };
  let st = stateWith("a");
  st = { ...st, objects: { o1: { kind: "image", frame, opacity: 1, asset: "p1" } }, layers: { "a:0": ["o1"] } };
  const assets = { images: { p1: pngOf("#2040a0", 32, 32), p2: pngOf("#a04020", 16, 16) }, fonts: {} };
  const req = (id: number, type: "preview" | "build"): EngineRequest =>
    type === "preview" ? { id, type, sourceId: "a", state: st, assets } : { id, type, sourceId: "a", state: st, assets: { images: { p1: assets.images.p1 }, fonts: {} } };
  const one = await session.handle(req(2, "preview"));
  const two = await session.handle(req(3, "preview"));
  assert.ok(one.response.ok && two.response.ok);
  assert.equal(images.prepared, 1, "둘째 미리보기는 준비물을 다시 만들지 않는다");
  assert.ok((await session.handle(req(4, "build"))).response.ok);
  assert.equal(images.prepared, 1, "저장도 같은 준비물을 쓴다");
  assert.deepEqual(images.held(), ["p1"], "p2 는 실리지 않았다(이 미리보기가 쓰지 않아 처음부터 없다)");
  await session.handle({ id: 5, type: "build", sourceId: "a", state: stateWith("a"), assets: EMPTY_ASSETS });
  assert.deepEqual(images.held(), [], "개체가 없는 저장 → 문서에서 사라진 그림");
  await session.handle(req(6, "preview"));
  assert.deepEqual(images.held(), ["p1"]);
  await session.handle({ id: 7, type: "close" });
  assert.deepEqual(images.held(), []);
});

// ── 과제 7: layout-text(원본이 필요 없는 요청) ──

test("session layout-text: 문서 없이도 답한다(높이·가장 긴 줄 너비·줄 수·글자 수). 글꼴이 없으면 font-unavailable, 값이 틀리면 internal", async () => {
  const s = createSession({ onInternalError: () => undefined });
  const input = { text: "가나다라 abc\n둘째 줄…", font: "pen-400" as const, size: 12, lineHeight: 1.5, align: "left" as const, width: 200 };
  const reply = await s.handle({ id: 1, type: "layout-text", input, fonts: layoutFonts("pen-400", "sans-400") });
  assert.ok(reply.response.ok && reply.response.type === "layout-text");
  assert.deepEqual(reply.transfer, []);
  const m = reply.response.result;
  assert.equal(m.lineCount, 2);
  assert.equal(m.height, 2 * 12 * 1.5);
  assert.ok(m.width > 0 && m.width <= 200);
  assert.deepEqual([m.fallbackChars, m.missingChars], [1, 0]);
  const none = await s.handle({ id: 2, type: "layout-text", input, fonts: layoutFonts("pen-400") });
  assert.equal(errorCode(none), "font-unavailable");
  for (const bad of [{ ...input, size: Number.NaN }, { ...input, width: 0 }, { ...input, font: "nope" }, { ...input, align: "justify" }, { ...input, text: 3 }, { ...input, lineHeight: 9 }]) {
    const r = await s.handle({ id: 3, type: "layout-text", input: bad as typeof input, fonts: layoutFonts("pen-400", "sans-400") });
    assert.equal(errorCode(r), "internal", JSON.stringify(bad));
  }
});

test("session: 모양이 깨진 build·preview(state 가 객체가 아님·sourceId 가 글이 아님)는 분명한 internal 오류 — 내부 오류 보고 없이(과제 17 수정 3회차)", async () => {
  const internal: unknown[] = [];
  const session = createSession({ onInternalError: (e) => void internal.push(e) });
  const opened = await session.handle(open(1, "ko-nanumgothic.pdf"));
  assert.ok(opened.response.ok);
  const bad = [
    { id: 2, type: "preview", sourceId: "s1", state: null },
    { id: 3, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state: undefined },
    { id: 4, type: "preview", sourceId: 7, state: pristine(1, 1) },
    { id: 5, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state: { base: "s1" } },
  ] as unknown as EngineRequest[];
  for (const req of bad) {
    const reply = await session.handle(req);
    assert.equal(errorCode(reply), "internal", `요청 ${req.id}`);
    assert.ok(!reply.response.ok && reply.response.error.message === MALFORMED_REQUEST_TEXT, `요청 ${req.id} 문구`);
  }
  assert.deepEqual(internal, [], "TypeError 로 내부 오류 보고가 찍히지 않는다");
});

test("session: 짐·글꼴·쪽 목록이 빠진 요청과 객체가 아닌 요청도 분명한 internal 오류 — 내부 오류 보고 없이(최종 검토 A2.M11)", async () => {
  const internal: unknown[] = [];
  const session = createSession({ onInternalError: (e) => void internal.push(e) });
  assert.ok((await session.handle(open(1, "ko-nanumgothic.pdf"))).response.ok);
  const input = { text: "가", font: "sans-400", size: 12, lineHeight: 1.4, align: "left", width: 100 };
  const bad = [
    { id: 2, type: "layout-text", input },
    { id: 3, type: "layout-text", input, fonts: null },
    { id: 4, type: "preview", sourceId: "s1", state: pristine(1, 1) },
    { id: 5, type: "preview", sourceId: "s1", state: pristine(1, 1), assets: { images: {} } },
    { id: 6, type: "build", sourceId: "s1", state: { ...pristine(1, 1), pages: undefined }, assets: EMPTY_ASSETS },
    { id: 7, type: "build", sourceId: "s1", state: { ...pristine(1, 1), order: undefined }, assets: EMPTY_ASSETS },
    // 5단계 B3 과제 3: 지우기 선택(scrubs)이 빠졌거나 꼴이 깨진 상태
    { id: 8, type: "build", sourceId: "s1", state: { ...pristine(1, 1), scrubs: undefined }, assets: EMPTY_ASSETS },
    { id: 9, type: "preview", sourceId: "s1", state: { ...pristine(1, 1), scrubs: { ...NO_SCRUBS, scope: "all" } }, assets: EMPTY_ASSETS },
  ] as unknown as EngineRequest[];
  for (const req of bad) {
    const reply = await session.handle(req);
    assert.ok(!reply.response.ok && reply.response.error.message === MALFORMED_REQUEST_TEXT, `요청 ${req.id}: ${JSON.stringify(reply.response)}`);
  }
  for (const req of [null, undefined, 5, "x"] as unknown as EngineRequest[]) {
    const reply = await session.handle(req);
    assert.deepEqual(reply.response, { id: -1, ok: false, error: { code: "internal", message: MALFORMED_REQUEST_TEXT } }, String(req));
  }
  assert.deepEqual(internal, [], "TypeError 로 내부 오류 보고가 찍히지 않는다");
});

test("session: 문단 편집 표의 꼴이 깨진 상태는 겉모양 검사가 거른다(5단계 D 과제 4)", async () => {
  const seen: unknown[] = [];
  const session = createSession({ onInternalError: (e) => seen.push(e) });
  const opened = await session.handle(open(1, "ko-nanumgothic.pdf"));
  assert.ok(opened.response.ok && opened.response.type === "open");
  const whole = pristine(opened.response.result.pages.length, opened.response.result.byteLength);
  const run = (state: unknown) => session.handle({ id: 2, type: "build", assets: EMPTY_ASSETS, sourceId: "s1", state } as unknown as EngineRequest);
  assert.ok((await run({ ...whole, paragraphEdits: {} })).response.ok, "대조: 빈 표는 통과");
  for (const paragraphEdits of [undefined, [], { "s1:0": [{ lines: [1] }] }]) {
    const reply = await run({ ...whole, paragraphEdits });
    assert.ok(!reply.response.ok);
    assert.equal(reply.response.error.code, "internal");
    assert.equal(reply.response.error.message, MALFORMED_REQUEST_TEXT);
  }
  assert.equal(seen.length, 0, "고정 문구로 거절 — 모르는 예외가 아니다");
});
