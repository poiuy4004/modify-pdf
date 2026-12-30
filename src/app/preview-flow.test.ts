// 과제 10: 미리보기 요청 흐름 — 지금 상태(또는 중간 상태)의 판만 엔진에 보내고, 실패하면 결정 20 의 조건에서만 롤백한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { contentKey } from "../core/content-key.ts";
import type { DocState } from "../core/doc-state.ts";
import { removeObjects } from "../core/object-ops.ts";
import { previewKey } from "../core/view-pages.ts";
import type { EngineClient } from "../engine/client.ts";
import { EngineError } from "../engine/errors.ts";
import type { AssetPayload, PreviewOutput } from "../engine/protocol.ts";
import type { LineEdit } from "../core/line-edits.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import { createPreviewStore } from "../viewer/preview-store.ts";
import { createAssetStore } from "./asset-store.ts";
import { NO_FONTS } from "./test-support/no-fonts.ts";
import { createInterimStore } from "./interim-store.ts";
import { createObjectClipboard } from "./object-clipboard.ts";
import { createObjectEdit } from "./object-edit.ts";
import { createObjectIds } from "./object-ids.ts";
import { createPreviewFlow, type PreviewFlowDeps } from "./preview-flow.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { allA4, image, openedStore, presentOf, rect } from "./test-support/object-fixtures.ts";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface Call { state: DocState; assets: AssetPayload; signal: AbortSignal | undefined; resolve(o: PreviewOutput): void; reject(e: unknown): void }

function fakeEngine() {
  const calls: Call[] = [];
  const engine = {
    preview(state: DocState, assets: AssetPayload, signal?: AbortSignal) {
      return new Promise<PreviewOutput>((resolve, reject) => calls.push({ state, assets, signal, resolve, reject }));
    },
  } as unknown as EngineClient;
  return { engine, calls };
}

const fakePdf = () => ({ loadingTask: { destroy: async () => {} } }) as unknown as PDFDocumentProxy;
const OUT: PreviewOutput = { bytes: new ArrayBuffer(4), fallbackChars: 0, missingChars: 0 };

function setup(onLines?: PreviewFlowDeps["onLines"], onUnfilled?: PreviewFlowDeps["onUnfilled"]) {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 2 }));
  const { engine, calls } = fakeEngine();
  const previews = createPreviewStore(() => Promise.resolve(fakePdf()), async () => {});
  const assets = createAssetStore();
  const interim = createInterimStore();
  const flow = createPreviewFlow({ store, engine, previews, assets, fonts: NO_FONTS, interim, ...(onLines === undefined ? {} : { onLines }), ...(onUnfilled === undefined ? {} : { onUnfilled }) });
  const edit = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0 });
  return { store, calls, previews, assets, interim, flow, edit };
}

const keyOf = (s: DocState, page = "a:0") => ({ rotation: s.pages[page]!.rotation, content: contentKey(s, page) });

test("지난 판(지금도 중간 상태도 아닌 판)의 요청은 엔진을 부르지 않는다. makePreview 도 null", () => {
  const { store, calls, previews, flow, edit } = setup();
  edit.add("a:0", rect());
  flow.request("a:0", 0, "zz");
  flow.request("a:0", 90, keyOf(presentOf(store)).content);
  assert.equal(calls.length, 0);
  assert.equal(previews.get(previewKey("a:0", 0, "zz")), undefined);
  assert.equal(flow.makePreview("a:0", 0, "zz"), null);
});

test("지금 판: 한 쪽 상태(previewState)와 그 쪽 짐으로 엔진을 한 번 부르고, 같은 열쇠는 다시 부르지 않는다", async () => {
  const { store, calls, previews, assets, flow, edit } = setup();
  assets.put("img-1", { payload: { format: "png", bytes: new Uint8Array([1]), width: 1, height: 1 }, bitmap: null, downscaledFrom: null });
  edit.add("a:1", image("img-1"));
  const s = presentOf(store);
  const { rotation, content } = keyOf(s, "a:1");
  flow.request("a:1", rotation, content);
  flow.request("a:1", rotation, content);
  await tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]!.state.order, ["a:1"]);
  assert.deepEqual(Object.keys(calls[0]!.assets.images), ["img-1"]);
  calls[0]!.resolve(OUT);
  await tick();
  await tick();
  assert.equal(previews.get(previewKey("a:1", rotation, content))?.status, "ready");
});

test("실패: 실패한 판이 지금 판이고 지금 상태가 마지막 개체 commit 이면 롤백 한 번", async () => {
  const { store, calls, flow, edit } = setup();
  const before = presentOf(store);
  edit.add("a:0", rect());
  const { rotation, content } = keyOf(presentOf(store));
  flow.request("a:0", rotation, content);
  await tick();
  calls[0]!.reject(new EngineError("content-unwrappable", "x"));
  await tick();
  await tick();
  const s = store.getState();
  assert.equal(s.doc!.history.present, before, "되돌렸다");
  assert.equal(s.objectError?.text, "미리보기를 만들지 못해 방금 한 조작을 되돌렸습니다. 이 쪽의 원래 내용을 읽지 못해, 넣은 내용을 그 쪽에 쓸 수 없습니다");
  assert.equal(s.objectError?.seq, 1);
  assert.equal(calls.length, 1, "다시 요청하지 않는다");
});

test("cancelled 실패는 롤백하지 않는다(한 번 다시 요청하고, 그것도 끊기면 실패 표시만)", async () => {
  const { store, calls, previews, flow, edit } = setup();
  edit.add("a:0", rect());
  const s = presentOf(store);
  const { rotation, content } = keyOf(s);
  flow.request("a:0", rotation, content);
  await tick();
  calls[0]!.reject(new EngineError("cancelled", "x"));
  await tick();
  assert.equal(calls.length, 2, "한 번 다시");
  calls[1]!.reject(new EngineError("cancelled", "x"));
  await tick();
  await tick();
  assert.equal(presentOf(store), s);
  assert.equal(store.getState().objectError, null);
  assert.equal(previews.get(previewKey("a:0", rotation, content))?.status, "failed");
});

test("source-missing 한 번은 다시 요청해 이어 간다(롤백 없음)", async () => {
  const { store, calls, flow, edit } = setup();
  edit.add("a:0", rect());
  const s = presentOf(store);
  const { rotation, content } = keyOf(s);
  flow.request("a:0", rotation, content);
  await tick();
  calls[0]!.reject(new EngineError("source-missing", "x"));
  await tick();
  calls[1]!.resolve(OUT);
  await tick();
  assert.equal(presentOf(store), s);
});

test("실행 취소로 돌아간 상태(마지막 개체 commit 이 아님)의 실패는 롤백하지 않는다", async () => {
  const { store, calls, previews, flow, edit } = setup();
  const id = edit.add("a:0", rect())!;
  const withRect = presentOf(store);
  edit.remove([id]);
  store.dispatch({ type: "undo" });
  assert.equal(presentOf(store), withRect);
  const { rotation, content } = keyOf(withRect);
  flow.request("a:0", rotation, content);
  await tick();
  calls[0]!.reject(new EngineError("object-unwritable", "x"));
  await tick();
  await tick();
  assert.equal(presentOf(store), withRect);
  assert.equal(previews.get(previewKey("a:0", rotation, content))?.status, "failed", "쪽 실패 표시(과제 9)가 맡는다");
});

test("실패가 올 때 지금 판이 바뀌었으면(그 사이 다른 조작) 롤백하지 않는다", async () => {
  const { store, calls, flow, edit } = setup();
  edit.add("a:0", rect());
  const { rotation, content } = keyOf(presentOf(store));
  flow.request("a:0", rotation, content);
  await tick();
  edit.add("a:0", rect(300));
  const after = presentOf(store);
  calls[0]!.reject(new EngineError("object-unwritable", "x"));
  await tick();
  await tick();
  assert.equal(presentOf(store), after);
});

test("문서가 바뀐 뒤 온 실패는 버린다", async () => {
  const { store, calls, flow, edit } = setup();
  edit.add("a:0", rect());
  const { rotation, content } = keyOf(presentOf(store));
  flow.request("a:0", rotation, content);
  await tick();
  store.dispatch({ type: "doc-released" });
  calls[0]!.reject(new EngineError("object-unwritable", "x"));
  await tick();
  await tick();
  assert.equal(store.getState().objectError, null);
});

test("중간 상태(interim)의 판은 그 상태로 미리보기를 만든다", async () => {
  const { store, calls, interim, flow, edit } = setup();
  const a = edit.add("a:0", rect())!;
  edit.add("a:0", rect(300));
  const without = removeObjects(presentOf(store), [a]);
  interim.set("a:0", without);
  const { rotation, content } = keyOf(without);
  assert.notEqual(content, keyOf(presentOf(store)).content);
  flow.request("a:0", rotation, content);
  await tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]!.state.layers["a:0"], without.layers["a:0"]);
});

test("짐을 만들지 못하면(창고에 없는 그림) 그 조작을 롤백한다", async () => {
  const { store, calls, flow, edit } = setup();
  const before = presentOf(store);
  edit.add("a:0", image("img-9"));
  const { rotation, content } = keyOf(presentOf(store));
  flow.request("a:0", rotation, content);
  await tick();
  await tick();
  assert.equal(calls.length, 0, "엔진에 보내지 않는다");
  assert.equal(presentOf(store), before);
  // 미리보기 맥락의 까닭(검토 Minor 2) — 저장 문구("결과 파일을 만들지 못했습니다")를 쓰지 않는다
  assert.equal(store.getState().objectError?.text, "미리보기를 만들지 못해 방금 한 조작을 되돌렸습니다. 넣은 그림이나 글꼴을 찾지 못했습니다");
});

test("dispose 뒤에는 요청을 받지 않고 늦은 실패도 롤백하지 않는다", async () => {
  const { store, calls, flow, edit } = setup();
  edit.add("a:0", rect());
  const s = presentOf(store);
  const { rotation, content } = keyOf(s);
  flow.request("a:0", rotation, content);
  await tick();
  flow.dispose();
  calls[0]!.reject(new EngineError("object-unwritable", "x"));
  await tick();
  await tick();
  assert.equal(presentOf(store), s);
  flow.request("a:0", rotation, content + ".x");
  assert.equal(calls.length, 1);
});


test("실패한 쪽을 마지막 개체 commit 이 바꾸지 않았으면(그 사이 다른 쪽 commit) 롤백하지 않는다 — 다른 쪽의 죄 없는 조작을 되돌리지 않는다", async () => {
  const { store, calls, previews, flow, edit } = setup();
  edit.add("a:0", rect());
  const { rotation, content } = keyOf(presentOf(store));
  flow.request("a:0", rotation, content);
  await tick();
  edit.add("a:1", rect(300)); // 미리보기가 오는 동안 다른 쪽에 넣기(a:0 의 판은 그대로)
  const after = presentOf(store);
  assert.equal(keyOf(after).content, content, "a:0 의 판은 그대로다");
  calls[0]!.reject(new EngineError("object-unwritable", "x"));
  await tick();
  await tick();
  assert.equal(presentOf(store), after, "a:1 의 넣기를 되돌리지 않는다");
  assert.equal(store.getState().objectError, null);
  assert.equal(previews.get(previewKey("a:0", rotation, content))?.status, "failed", "쪽 실패 표시가 맡는다");
});

// ── A12(과제 12 재검토): 롤백은 실패한 쪽의 직전 판이 ready 로 확인됐을 때만 ──

/** 그 쪽의 지금 판을 요청하고 엔진 호출을 성공으로 끝내 ready 로 만든다 */
async function makeReady(t: ReturnType<typeof setup>, page = "a:0"): Promise<string> {
  const { rotation, content } = keyOf(presentOf(t.store), page);
  const before = t.calls.length;
  t.flow.request(page, rotation, content);
  await tick();
  for (const c of t.calls.slice(before)) c.resolve(OUT);
  await tick();
  await tick();
  const key = previewKey(page, rotation, content);
  assert.equal(t.previews.get(key)?.status, "ready");
  return key;
}

const settleAll = async () => {
  for (let i = 0; i < 6; i++) await tick();
};

test("A12 ①: 깨진 A 를 넣고 실패가 오기 전에 같은 쪽 정상 조작 B 를 끝내면, B 는 남고 롤백하지 않으며 쪽은 실패 표시", async () => {
  const t = setup();
  const r = t.edit.add("a:0", rect())!;
  await makeReady(t);
  t.edit.add("a:0", image("img-9")); // A: 창고에 없는 그림(늦게 오는 실패)
  const a = keyOf(presentOf(t.store));
  t.flow.request("a:0", a.rotation, a.content);
  t.edit.change({ [r]: { ...rect(), frame: { ...rect().frame, cx: 260 } } }); // B: 다른 개체 끌기 — A 의 실패가 오기 전
  const afterB = presentOf(t.store);
  const b = keyOf(afterB);
  t.flow.request("a:0", b.rotation, b.content);
  await settleAll();
  assert.equal(presentOf(t.store), afterB, "B 는 남는다");
  assert.equal(t.store.getState().objectError, null, "'방금 한 조작을 되돌렸습니다' 를 내지 않는다");
  assert.equal(t.previews.get(previewKey("a:0", b.rotation, b.content))?.status, "failed", "쪽 실패 표시(다시 시도)가 맡는다");
});

test("A12 ②: 직전 판이 ready 였고 마지막 칸이 깨뜨렸으면 지금처럼 롤백", async () => {
  const t = setup();
  t.edit.add("a:0", rect());
  await makeReady(t);
  const ready = presentOf(t.store);
  t.edit.add("a:0", image("img-9"));
  const a = keyOf(presentOf(t.store));
  t.flow.request("a:0", a.rotation, a.content);
  await settleAll();
  assert.equal(presentOf(t.store), ready);
  assert.equal(t.store.getState().objectError?.text, "미리보기를 만들지 못해 방금 한 조작을 되돌렸습니다. 넣은 그림이나 글꼴을 찾지 못했습니다");
});

test("A12 ③: 개체 없던 쪽(원본 그대로인 판 = 확인된 것)에 넣은 첫 개체가 깨지면 롤백", async () => {
  const t = setup();
  const before = presentOf(t.store);
  t.edit.add("a:1", image("img-9"));
  const a = keyOf(presentOf(t.store), "a:1");
  t.flow.request("a:1", a.rotation, a.content);
  await settleAll();
  assert.equal(presentOf(t.store), before);
  assert.notEqual(t.store.getState().objectError, null);
});

test("A12 ④: 직전 판이 창고에서 밀려났으면(확인할 수 없음) 롤백하지 않는다", async () => {
  const t = setup();
  t.edit.add("a:0", rect());
  const readyKey = await makeReady(t);
  const ok = () => Promise.resolve(new ArrayBuffer(1));
  for (let i = 0; i < 40; i++) t.previews.ensure(`a:1#0#x${i}`, "a:1", ok);
  await settleAll();
  t.previews.keep(new Set());
  assert.equal(t.previews.get(readyKey), undefined, "밀려났다");
  t.edit.add("a:0", image("img-9"));
  const broken = presentOf(t.store);
  const a = keyOf(broken);
  t.flow.request("a:0", a.rotation, a.content);
  await settleAll();
  assert.equal(presentOf(t.store), broken);
  assert.equal(t.store.getState().objectError, null);
});

test("A12 ⑤: 합쳐진 칸 — 합치기 전 판이 ready 면 칸 전체를 롤백, 중간 상태(interim)의 ready 는 직전 판 확인이 아니다", async () => {
  const t = setup();
  const r = t.edit.add("a:0", rect())!;
  await makeReady(t);
  const ready = presentOf(t.store);
  const moved = (cx: number) => ({ [r]: { ...rect(), frame: { ...rect().frame, cx } } });
  t.edit.change(moved(150), { key: "drag" });
  t.edit.change(moved(170), { key: "drag" }); // 한 칸으로 합쳐짐
  assert.equal(t.store.getState().doc!.history.past.at(-1), ready);
  const m = keyOf(presentOf(t.store));
  t.flow.request("a:0", m.rotation, m.content);
  await tick();
  t.calls.at(-1)!.reject(new EngineError("object-unwritable", "x"));
  await settleAll();
  assert.equal(presentOf(t.store), ready, "합쳐진 칸 전체를 되돌린다");

  // 직전 판이 확인되지 않은 채(넣은 직후의 판은 요청한 적 없음) 끄는 동안의 중간 상태만 ready 인 경우
  const u = setup();
  const r2 = u.edit.add("a:0", rect())!;
  const base = presentOf(u.store);
  const mid: DocState = { ...base, objects: { ...base.objects, [r2]: { ...rect(), frame: { ...rect().frame, cx: 200 } } } };
  u.interim.set("a:0", mid);
  const km = keyOf(mid);
  u.flow.request("a:0", km.rotation, km.content);
  await tick();
  u.calls.at(-1)!.resolve(OUT);
  await settleAll();
  assert.equal(u.previews.get(previewKey("a:0", km.rotation, km.content))?.status, "ready", "중간 상태의 판은 ready");
  u.edit.change({ [r2]: { ...rect(), frame: { ...rect().frame, cx: 300 } } });
  u.interim.set("a:0", null);
  const after = presentOf(u.store);
  const k = keyOf(after);
  u.flow.request("a:0", k.rotation, k.content);
  await tick();
  u.calls.at(-1)!.reject(new EngineError("object-unwritable", "x"));
  await settleAll();
  assert.equal(presentOf(u.store), after, "직전 판(넣은 직후)이 확인되지 않았으니 되돌리지 않는다");
});

test("메모는 엔진 미리보기에 싣지 않는다(덧붙임 A7 — 화면 아이콘은 덧그리기 층이 똑바로 그린다), 열쇠는 지금 판 그대로", async () => {
  const { store, calls, flow, edit } = setup();
  edit.add("a:0", rect());
  edit.add("a:0", { kind: "note", at: { x: 10, y: 50 }, text: "메모", color: "#ffd54f" });
  const s = presentOf(store);
  const { rotation, content } = keyOf(s);
  flow.request("a:0", rotation, content);
  await tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(Object.values(calls[0]!.state.objects).map((o) => o.kind), ["shape"]);
});

test("메모만 바꾼 commit(글·자리)은 미리보기를 요청하지 않고(열쇠 그대로) 롤백 대상도 아니다 — 메모만 있는 쪽은 엔진 길을 타지 않는다(과제 16 수정 1회차)", async () => {
  const t = setup();
  const note = { kind: "note" as const, at: { x: 10, y: 50 }, text: "메모", color: "#ffd54f" };
  const n = t.edit.add("a:1", note)!;
  assert.equal(keyOf(presentOf(t.store), "a:1").content, "", "메모만 있는 쪽 = 개체 없는 쪽");
  t.edit.add("a:0", rect());
  await makeReady(t);
  const callsBefore = t.calls.length;
  const k0 = keyOf(presentOf(t.store));
  const m = t.edit.add("a:0", note)!;
  t.edit.change({ [m]: { ...note, text: "고친 글" } });
  t.edit.change({ [m]: { ...note, at: { x: 11, y: 50 } } });
  t.edit.change({ [n]: { ...note, text: "다른 쪽" } });
  const k1 = keyOf(presentOf(t.store));
  assert.deepEqual(k1, k0, "열쇠 그대로");
  t.flow.request("a:0", k1.rotation, k1.content);
  await settleAll();
  assert.equal(t.calls.length, callsBefore, "엔진 요청 0");
  assert.equal(t.previews.get(previewKey("a:0", k1.rotation, k1.content))?.status, "ready");
});

// ── 4단계 A 과제 11: 미리보기 응답의 줄 정보, 글 편집 commit 은 롤백 대상이 아니다 ──

const LINES: LinePageInfo = { lines: [], block: null };
const lineEdit = (text: string): LineEdit => ({ line: 0, print: "0123456789abcdef", text, verdict: { tags: [], erased: 0, overflow: false } });

test("응답에 줄 정보(lines)가 있으면 onLines(쪽, 그 상태, 줄 정보)를 한 번 부르고, 없으면 부르지 않는다", async () => {
  const got: unknown[][] = [];
  const { store, calls, flow, edit } = setup((page, state, info) => void got.push([page, state, info]));
  store.dispatch({ type: "line-commit", page: "a:0", edit: lineEdit("x"), expected: presentOf(store) });
  const s = presentOf(store);
  flow.request("a:0", keyOf(s).rotation, keyOf(s).content);
  await tick();
  calls[0]!.resolve({ ...OUT, lines: LINES });
  await tick();
  assert.deepEqual(got, [["a:0", s, LINES]]);
  edit.add("a:1", rect());
  const s2 = presentOf(store);
  flow.request("a:1", keyOf(s2, "a:1").rotation, keyOf(s2, "a:1").content);
  await tick();
  calls[1]!.resolve(OUT);
  await tick();
  assert.equal(got.length, 1);
});

test("글 편집 commit 뒤 미리보기가 실패해도 되돌리지 않는다(쪽 실패 표시가 맡는다 — 스펙 4)", async () => {
  const { store, calls, flow, edit } = setup();
  edit.add("a:1", rect()); // 앞서 개체 commit 이 있어도
  store.dispatch({ type: "line-commit", page: "a:0", edit: lineEdit("x"), expected: presentOf(store) });
  const s = presentOf(store);
  assert.equal(store.getState().lastObjectCommit, null);
  flow.request("a:0", keyOf(s).rotation, keyOf(s).content);
  await tick();
  calls[0]!.reject(new EngineError("line-edit-refused", "x"));
  await tick();
  await tick();
  assert.equal(presentOf(store), s);
  assert.equal(store.getState().objectError, null);
});

test("늦게 온 응답의 줄 정보는 요청 때 상태(그 판)로 넘긴다 — 그 사이 같은 쪽 글을 다시 고쳐도 새 판에 섞이지 않는다(수정 1)", async () => {
  const got: { state: DocState }[] = [];
  const { store, calls, flow } = setup((_page, state) => void got.push({ state }));
  store.dispatch({ type: "line-commit", page: "a:0", edit: lineEdit("x"), expected: presentOf(store) });
  const asked = presentOf(store);
  flow.request("a:0", keyOf(asked).rotation, keyOf(asked).content);
  await tick();
  store.dispatch({ type: "line-commit", page: "a:0", edit: lineEdit("y"), expected: presentOf(store) });
  assert.notEqual(presentOf(store), asked);
  calls[0]!.resolve({ ...OUT, lines: LINES });
  await tick();
  assert.equal(got.length, 1);
  assert.equal(got[0]!.state, asked);
});

test("D30: 응답의 unfilled 를 onUnfilled(쪽, 이름)로 넘기고, 없으면 빈 목록으로 부른다(지우기)", async () => {
  const got: unknown[][] = [];
  const { store, calls, flow } = setup(undefined, (page, names) => void got.push([page, names]));
  const s = presentOf(store);
  flow.request("a:0", keyOf(s).rotation, keyOf(s).content);
  await tick();
  calls[0]!.resolve({ ...OUT, unfilled: ["a"] });
  await tick();
  assert.deepEqual(got, [["a:0", ["a"]]]);
  flow.request("a:1", keyOf(s, "a:1").rotation, keyOf(s, "a:1").content);
  await tick();
  calls[1]!.resolve(OUT);
  await tick();
  assert.deepEqual(got[1], ["a:1", []]);
});

test("D30: 그 사이 지난 판이 된 응답은 onUnfilled 를 부르지 않는다", async () => {
  const got: unknown[][] = [];
  const { store, calls, flow, edit } = setup(undefined, (page, names) => void got.push([page, names]));
  const s = presentOf(store);
  flow.request("a:0", keyOf(s).rotation, keyOf(s).content);
  await tick();
  edit.add("a:0", rect()); // 그 판이 지난 판이 된다
  calls[0]!.resolve({ ...OUT, unfilled: ["old"] });
  await tick();
  assert.deepEqual(got, []);
});

test("D30 고침: 캐시 적중 때도 그 판의 이름을 다시 알린다(실행 취소 뒤 옛 열쇠)", async () => {
  const got: unknown[][] = [];
  const { store, calls, flow, edit } = setup(undefined, (page, names) => void got.push([page, names]));
  const v1 = presentOf(store);
  flow.request("a:0", keyOf(v1).rotation, keyOf(v1).content);
  await tick();
  calls[0]!.resolve(OUT);
  await tick(); await tick();
  edit.add("a:0", rect());
  const v2 = presentOf(store);
  flow.request("a:0", keyOf(v2).rotation, keyOf(v2).content);
  await tick();
  calls[1]!.resolve({ ...OUT, unfilled: ["x"] });
  await tick(); await tick();
  assert.deepEqual(got.at(-1), ["a:0", ["x"]]);
  store.dispatch({ type: "undo" });
  const back = presentOf(store);
  assert.equal(contentKey(back, "a:0"), keyOf(v1).content);
  flow.request("a:0", keyOf(back).rotation, keyOf(back).content);
  assert.equal(calls.length, 2); // 캐시 적중 — 엔진은 다시 부르지 않는다
  assert.deepEqual(got.at(-1), ["a:0", []]);
});

test("D30 고침: 꼴이 틀린 unfilled 는 빈 목록으로 본다", async () => {
  const got: unknown[][] = [];
  const { store, calls, flow } = setup(undefined, (page, names) => void got.push([page, names]));
  const s = presentOf(store);
  flow.request("a:0", keyOf(s).rotation, keyOf(s).content);
  await tick();
  calls[0]!.resolve({ ...OUT, unfilled: ["a", 3] as unknown as string[] });
  await tick();
  assert.deepEqual(got, [["a:0", []]]);
});

test("D30 고침: 끊긴 signal 로 온 응답은 onUnfilled 를 부르지 않는다", async () => {
  const got: unknown[][] = [];
  const { store, calls, previews, flow } = setup(undefined, (page, names) => void got.push([page, names]));
  const s = presentOf(store);
  flow.request("a:0", keyOf(s).rotation, keyOf(s).content);
  await tick();
  previews.clear(); // 진행 중인 만들기를 끊는다
  assert.equal(calls[0]!.signal?.aborted, true);
  calls[0]!.resolve({ ...OUT, unfilled: ["a"] });
  await tick();
  assert.deepEqual(got, []);
});
