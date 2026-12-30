// 과제 15: 나누기(split-run.ts) — 가짜 엔진, 실제 리듀서. 저장된 ZIP 은 끝 기록·중앙 목록을 풀어 읽는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import { ZipLimitError, type ZipWriter } from "../core/zip-store.ts";
import type { EngineClient } from "../engine/client.ts";
import { EngineError } from "../engine/errors.ts";
import type { AssetPayload, BuildDetail, BuildNotice, BuildOutput } from "../engine/protocol.ts";
import { addObjects } from "../core/object-ops.ts";
import { createAssetStore } from "./asset-store.ts";
import { payloadForState } from "./engine-payload.ts";
import { NO_FONTS } from "./test-support/no-fonts.ts";
import { createAppStore, type AppStore } from "./app-store.ts";
import { EXPORT_BUSY_REASON, VIEW_ONLY_SPLIT_REASON, exportBusy, splitBlock } from "./export-busy.ts";
import { createSplitter, mergeNotices, SPLIT_TOO_LARGE_TEXT } from "./split-run.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const settle = async () => {
  for (let i = 0; i < 6; i++) await tick();
};

function openStore(opts: { viewOnly?: boolean; pages?: number } = {}): AppStore {
  const doc = makeOpenDoc({ sourceId: "a", name: "문서.pdf", pageCount: opts.pages ?? 10, viewOnly: opts.viewOnly ? "damaged" : null });
  const store = createAppStore();
  store.dispatch({ type: "check-started", name: doc.name });
  store.dispatch({ type: "read-started", name: doc.name, total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc });
  return store;
}

const DETAIL: BuildDetail = { removedBookmarks: 0, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, fallbackChars: 0, missingChars: 0 };

interface Build {
  state: DocState;
  resolve(out: BuildOutput): void;
  reject(e: unknown): void;
}
function fakeEngine() {
  const builds: Build[] = [];
  const cancels = { count: 0 };
  const engine: Pick<EngineClient, "build" | "cancelBuild"> = {
    build: (state) => new Promise<BuildOutput>((resolve, reject) => void builds.push({ state, resolve, reject })),
    cancelBuild: () => {
      cancels.count += 1;
      for (const b of builds) b.reject(new EngineError("cancelled", "취소"));
    },
  };
  return { engine, builds, cancels };
}

const out = (bytes: number[], notices: BuildNotice[] = [], detail: Partial<BuildDetail> = {}): BuildOutput => ({
  bytes: new Uint8Array(bytes).buffer, identity: false, notices, detail: { ...DETAIL, ...detail },
});

function recorder() {
  const saved: Array<{ blob: Blob; name: string }> = [];
  return { saved, save: (blob: Blob, name: string) => void saved.push({ blob, name }) };
}

/** 가짜 엔진이 build 를 받을 때마다 i 번째 결과를 준다(앞 것이 끝난 뒤에만 다음이 불리는지 함께 본다) */
async function answerAll(builds: Build[], count: number, make: (i: number) => BuildOutput): Promise<void> {
  for (let i = 0; i < count; i++) {
    await settle();
    assert.equal(builds.length, i + 1, `${i + 1}번째 build 는 앞 것이 끝난 뒤에 불린다`);
    builds[i]!.resolve(make(i));
  }
  await settle();
}

/** stored ZIP 을 끝 기록·중앙 목록으로 읽는다 */
async function readZip(blob: Blob): Promise<Array<{ name: string; bytes: number[] }>> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  const view = new DataView(buf.buffer);
  const end = buf.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const entries: Array<{ name: string; bytes: number[] }> = [];
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(at, true), 0x02014b50);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const skip = view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(buf.subarray(at + 46, at + 46 + nameLen));
    const dataAt = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    entries.push({ name, bytes: [...buf.subarray(dataAt, dataAt + size)] });
    at += 46 + nameLen + skip;
  }
  return entries;
}

test("10쪽·3쪽씩: build 4번(차례로), 구간대로의 상태, 진행 0/4 → 4/4, ZIP 이름·내용, 이력·저장 지점 그대로, 끝나면 창 닫힘", async () => {
  const store = openStore();
  const history = store.getState().doc!.history;
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const progress: string[] = [];
  store.subscribe(() => {
    const p = store.getState().split.progress;
    const text = p === null ? "null" : `${p.done}/${p.total}`;
    if (progress.at(-1) !== text) progress.push(text);
  });
  const s = createSplitter({ store, engine, save });
  s.open();
  assert.equal(store.getState().split.open, true);
  s.start({ kind: "every", n: 3 });
  assert.deepEqual(store.getState().split.progress, { done: 0, total: 4 }, "시작하자마자 0 으로");
  await answerAll(builds, 4, (i) => out([i + 1, i + 1]));
  assert.deepEqual(builds.map((b) => b.state.order), [["a:0", "a:1", "a:2"], ["a:3", "a:4", "a:5"], ["a:6", "a:7", "a:8"], ["a:9"]]);
  assert.deepEqual(progress, ["null", "0/4", "1/4", "2/4", "3/4", "4/4", "null"]);
  assert.equal(saved.length, 1);
  assert.equal(saved[0]!.name, "문서-나누기.zip");
  assert.equal(saved[0]!.blob.type, "application/zip");
  const entries = await readZip(saved[0]!.blob);
  assert.deepEqual(entries, [1, 2, 3, 4].map((i) => ({ name: `문서-${i}.pdf`, bytes: [i, i] })));
  assert.equal(store.getState().doc!.history, history, "이력·저장 지점 그대로(같은 객체)");
  assert.equal(store.getState().split.open, false, "저장이 끝나면 대화상자를 닫는다");
});

test("12개로 나누면 이름이 -01 … -12", async () => {
  const store = openStore({ pages: 12 });
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  createSplitter({ store, engine, save }).start({ kind: "each" });
  await answerAll(builds, 12, (i) => out([i]));
  const names = (await readZip(saved[0]!.blob)).map((e) => e.name);
  assert.equal(names[0], "문서-01.pdf");
  assert.equal(names[11], "문서-12.pdf");
});

test("둘째 파일을 만드는 중 cancel() → cancelBuild 1번, 저장 없음, 진행·오류 없음, 방식 고르기로(창은 열린 채), build 더 없음", async () => {
  const store = openStore();
  const { engine, builds, cancels } = fakeEngine();
  const { saved, save } = recorder();
  const s = createSplitter({ store, engine, save });
  s.open();
  s.start({ kind: "every", n: 3 });
  await settle();
  builds[0]!.resolve(out([1]));
  await settle();
  assert.equal(builds.length, 2);
  s.cancel();
  await settle();
  assert.equal(cancels.count, 1);
  assert.equal(saved.length, 0);
  assert.equal(store.getState().split.progress, null);
  assert.equal(store.getState().split.error, null);
  assert.equal(store.getState().split.open, true);
  assert.equal(builds.length, 2);
  assert.equal(exportBusy(store.getState()), null);
});

test("close(): 만드는 중이면 취소하고 닫는다", async () => {
  const store = openStore();
  const { engine, builds, cancels } = fakeEngine();
  const s = createSplitter({ store, engine, save: () => {} });
  s.open();
  s.start({ kind: "each" });
  await settle();
  s.close();
  await settle();
  assert.equal(cancels.count, 1);
  assert.equal(store.getState().split.open, false);
  assert.equal(store.getState().split.progress, null);
  assert.equal(builds.length, 1);
});

test("셋째 build 가 internal 로 실패 → 오류에 「3번째」, 저장 없음. start 를 다시 부르면 처음부터", async () => {
  const store = openStore();
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const s = createSplitter({ store, engine, save });
  s.open();
  s.start({ kind: "every", n: 3 });
  await answerAll(builds, 2, (i) => out([i]));
  builds[2]!.reject(new EngineError("internal", "x"));
  await settle();
  const error = store.getState().split.error ?? "";
  assert.equal(error, "나누기에 실패했습니다. 3번째 파일을 만들지 못했습니다. (결과 파일을 만드는 엔진에 문제가 생겼습니다)");
  assert.equal(store.getState().split.progress, null);
  assert.equal(saved.length, 0);
  assert.equal(exportBusy(store.getState()), null);
  s.start({ kind: "every", n: 3 });
  assert.equal(store.getState().split.error, null);
  await answerAll(builds.slice(3) as Build[], 0, () => out([]));
  await settle();
  assert.equal(builds.length, 4);
  assert.deepEqual(builds[3]!.state.order, ["a:0", "a:1", "a:2"], "처음부터");
});

test("엔진 쪽 cancelled(사용자 [취소] 없이)는 실패로 보이지 않고 방식 고르기로", async () => {
  const store = openStore();
  const { engine, builds } = fakeEngine();
  const s = createSplitter({ store, engine, save: () => {} });
  s.open();
  s.start({ kind: "each" });
  await settle();
  builds[0]!.reject(new EngineError("cancelled", "x"));
  await settle();
  assert.equal(store.getState().split.error, null);
  assert.equal(store.getState().split.progress, null);
});

test("알림이 있는 결과 → 모은 알림 줄을 두고 answer(true) 뒤에 저장, answer(false) → 저장 없이 방식 고르기로", async () => {
  for (const ok of [true, false]) {
    const store = openStore();
    const { engine, builds } = fakeEngine();
    const { saved, save } = recorder();
    const s = createSplitter({ store, engine, save });
    s.open();
    s.start({ kind: "before", starts: [5] });
    await answerAll(builds, 2, (i) => out([i], i === 0 ? ["bookmarks-removed"] : ["bookmarks-removed", "pdfa-removed"], { removedBookmarks: i + 1 }));
    assert.equal(saved.length, 0, "답 전에는 저장하지 않는다");
    assert.deepEqual(store.getState().split.notices, [
      "파일 2개에서 대상 쪽이 그 파일에 없는 책갈피를 지웠습니다. 파일마다 그 파일의 쪽을 가리키는 책갈피만 남습니다.",
      "편집한 문서는 PDF/A 적합성을 보장할 수 없어 PDF/A 표시를 뺐습니다.",
    ]);
    assert.equal(exportBusy(store.getState()), "split", "답을 기다리는 동안에도 다른 만들기를 막는다");
    s.answer(ok);
    await settle();
    assert.equal(saved.length, ok ? 1 : 0);
    assert.equal(store.getState().split.notices, null);
    assert.equal(store.getState().split.open, !ok, "저장하면 닫고, 그만두면 방식 고르기로");
  }
});

test("쓰개가 too-large 를 던지면 4GB 문구, 저장 없음, 엔진을 따로 멈추지 않는다", async () => {
  const store = openStore();
  const { engine, builds, cancels } = fakeEngine();
  const { saved, save } = recorder();
  let adds = 0;
  const writer = (): ZipWriter => ({
    add: () => {
      adds += 1;
      if (adds === 2) throw new ZipLimitError("too-large");
      return new Uint8Array(30);
    },
    finish: () => new Uint8Array(22),
  });
  const s = createSplitter({ store, engine, save, writer });
  s.open();
  s.start({ kind: "every", n: 3 });
  await answerAll(builds, 2, (i) => out([i]));
  assert.equal(store.getState().split.error, SPLIT_TOO_LARGE_TEXT);
  assert.equal(saved.length, 0);
  assert.equal(cancels.count, 0);
  assert.equal(builds.length, 2, "더 만들지 않는다");
});

test("CRC 는 주입한 measure 로 센다(워커 자리). 받은 값이 중앙 목록에 들어간다", async () => {
  const store = openStore({ pages: 2 });
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const seen: number[] = [];
  const crc = async (bytes: ArrayBuffer) => {
    seen.push(bytes.byteLength);
    return 0x1234_5678;
  };
  createSplitter({ store, engine, save, crc }).start({ kind: "each" });
  await answerAll(builds, 2, () => out([1, 2, 3]));
  assert.deepEqual(seen, [3, 3]);
  const buf = new Uint8Array(await saved[0]!.blob.arrayBuffer());
  const view = new DataView(buf.buffer);
  const cd = view.getUint32(buf.length - 22 + 16, true);
  assert.equal(view.getUint32(cd + 16, true), 0x1234_5678);
});

test("보기 전용·다른 만들기 진행 중·끼워 넣는 중 → start·open 이 아무것도 하지 않는다. 막는 까닭", async () => {
  const viewOnly = openStore({ viewOnly: true });
  const a = fakeEngine();
  const s1 = createSplitter({ store: viewOnly, engine: a.engine, save: () => {} });
  s1.open();
  s1.start({ kind: "each" });
  await settle();
  assert.equal(a.builds.length, 0);
  assert.equal(viewOnly.getState().split.open, false);
  assert.equal(splitBlock(viewOnly.getState()), VIEW_ONLY_SPLIT_REASON);

  const busy = openStore();
  busy.dispatch({ type: "download-started" });
  const b = fakeEngine();
  createSplitter({ store: busy, engine: b.engine, save: () => {} }).start({ kind: "each" });
  await settle();
  assert.equal(b.builds.length, 0);
  assert.equal(splitBlock(busy.getState()), EXPORT_BUSY_REASON);

  const inserting = openStore();
  inserting.dispatch({ type: "insert-state", insert: { name: "b.pdf", index: 1, total: 1, afterId: null, phase: "reading", wrongPassword: false, attempt: 0, step: 1 } });
  const c = fakeEngine();
  createSplitter({ store: inserting, engine: c.engine, save: () => {} }).start({ kind: "each" });
  await settle();
  assert.equal(c.builds.length, 0);
  assert.equal(splitBlock(inserting.getState()), "PDF 를 끼워 넣는 동안에는 나눌 수 없습니다");
});

test("나누는 중에는 내려받기·추출이 막히고(exportBusy = split), 쪽 편집은 된다(결과는 시작할 때의 상태)", async () => {
  const store = openStore();
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  createSplitter({ store, engine, save }).start({ kind: "before", starts: [5] });
  assert.equal(exportBusy(store.getState()), "split");
  store.dispatch({ type: "commit", next: { ...store.getState().doc!.history.present, order: ["a:9", "a:8"] } });
  await answerAll(builds, 2, (i) => out([i]));
  assert.deepEqual(builds[1]!.state.order, ["a:5", "a:6", "a:7", "a:8", "a:9"]);
  assert.equal(saved.length, 1);
});

test("만드는 중 다른 문서를 열거나 닫으면 엔진 일을 멈추고 저장하지 않는다", async () => {
  const store = openStore();
  const { engine, builds, cancels } = fakeEngine();
  const { saved, save } = recorder();
  const s = createSplitter({ store, engine, save });
  s.open();
  s.start({ kind: "each" });
  await settle();
  store.dispatch({ type: "doc-released" });
  await settle();
  assert.equal(cancels.count, 1);
  assert.equal(saved.length, 0);
  assert.equal(builds.length, 1);
});

test("mergeNotices: 종류는 합집합(처음 나온 차례), 개수는 더하고, 원본 목록은 합친다. 빈 입력은 빈 알림", () => {
  const merged = mergeNotices([
    { notices: ["bookmarks-removed"], detail: { ...DETAIL, removedBookmarks: 2, unprotectedSources: ["b"] } },
    { notices: ["bookmarks-removed", "tags-removed"], detail: { ...DETAIL, removedBookmarks: 1, tagsRemovedWhole: true, unprotectedSources: ["b", "c"], removedActions: 2 } },
  ]);
  assert.deepEqual(merged.notices, ["bookmarks-removed", "tags-removed"]);
  assert.equal(merged.detail.removedBookmarks, 3);
  assert.equal(merged.detail.tagsRemovedWhole, true);
  assert.deepEqual(merged.detail.unprotectedSources, ["b", "c"]);
  assert.equal(merged.detail.removedActions, 2);
  assert.deepEqual(mergeNotices([]), { notices: [], detail: { ...DETAIL, removedActions: 0 } });
});

// ── 과제 15 검토 지적(과제 16 첫 커밋) ──

/** cancelBuild 를 불러도 걸린 build 를 거절하지 않는 엔진(늦게 끝난 build 가 그대로 도착하는 경우) */
function lateEngine() {
  const builds: Build[] = [];
  const cancels = { count: 0 };
  const engine: Pick<EngineClient, "build" | "cancelBuild"> = {
    build: (state) => new Promise<BuildOutput>((resolve, reject) => void builds.push({ state, resolve, reject })),
    cancelBuild: () => void (cancels.count += 1),
  };
  return { engine, builds, cancels };
}

test("B-8(M1): [취소] 뒤 늦게 끝난 build 는 진행·다음 build·저장을 일으키지 않는다", async () => {
  const store = openStore();
  const { engine, builds, cancels } = lateEngine();
  const { saved, save } = recorder();
  const s = createSplitter({ store, engine, save });
  s.open();
  s.start({ kind: "every", n: 3 });
  await settle();
  s.cancel();
  builds[0]!.resolve(out([1]));
  await settle();
  assert.equal(cancels.count, 1);
  assert.equal(builds.length, 1, "다음 build 를 부르지 않는다");
  assert.equal(store.getState().split.progress, null, "진행이 다시 생기지 않는다");
  assert.equal(saved.length, 0);
});

test("B-8(M2): 안내 창에서 닫은 실행의 늦은 답은 새 실행을 멈추거나 상태를 돌리지 않는다", async () => {
  const store = openStore();
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const s = createSplitter({ store, engine, save });
  s.open();
  s.start({ kind: "before", starts: [5] });
  await answerAll(builds, 2, () => out([1], ["bookmarks-removed"], { removedBookmarks: 1 }));
  assert.notEqual(store.getState().split.notices, null, "답을 기다린다");
  // 같은 틱 안에서 닫고 다시 열어 새로 시작한다 — 앞 실행의 답(취소)은 그 뒤에 풀린다
  s.close();
  s.open();
  s.start({ kind: "each" });
  await settle();
  assert.deepEqual(store.getState().split.progress, { done: 0, total: 10 }, "새 실행의 진행이 그대로");
  assert.equal(builds.length, 3, "새 실행이 첫 build 를 불렀다");
  for (let i = 2; i < 12; i++) {
    await settle();
    builds[i]!.resolve(out([i]));
  }
  await settle();
  assert.equal(saved.length, 1, "새 실행은 끝까지 가서 저장한다");
});

test("B-1: 바꿔 열기 경고 창이 떠 있는 동안에는 저장하지 않는다 — [취소]로 돌아오면 저장, [계속](문서 바뀜)이면 저장 없음", async () => {
  for (const keep of [true, false]) {
    const store = openStore();
    const { engine, builds } = fakeEngine();
    const { saved, save } = recorder();
    const s = createSplitter({ store, engine, save });
    s.open();
    s.start({ kind: "before", starts: [5] });
    await settle();
    store.dispatch({ type: "discard-confirm", name: "다른.pdf" });
    await answerAll(builds, 2, (i) => out([i]));
    assert.equal(saved.length, 0, "경고 창이 떠 있는 동안에는 저장하지 않는다");
    if (keep) store.dispatch({ type: "reset" });
    else store.dispatch({ type: "read-started", name: "다른.pdf", total: 4 });
    await settle();
    assert.equal(saved.length, keep ? 1 : 0);
  }
});

test("B-2: 저장하면 완료 알림 「…을(를) 저장했습니다」(조사는 받침으로)", async () => {
  const store = openStore({ pages: 2 });
  const { engine, builds } = fakeEngine();
  const s = createSplitter({ store, engine, save: () => {} });
  s.open();
  s.start({ kind: "each" });
  await answerAll(builds, 2, () => out([1]));
  assert.equal(store.getState().savedNotice?.text, "문서-나누기.zip을 저장했습니다.");
});

test("B-1: 고른 방식·입력은 나누기 상태에 있어 대화상자가 다시 그려져도 남는다(창을 새로 열면 처음 값)", () => {
  const store = openStore();
  const s = createSplitter({ store, engine: fakeEngine().engine, save: () => {} });
  s.open();
  s.choose({ kind: "every", nText: "100" });
  assert.deepEqual(store.getState().split.choice, { kind: "every", nText: "100" });
  s.close();
  s.open();
  assert.deepEqual(store.getState().split.choice, { kind: "each", nText: "2" });
});

// ── 3단계 과제 10: 나누기 조각마다 그 조각 쪽의 개체·자산만 ──
test("나누기: 파일마다 그 파일 쪽의 그림만 실어 build 한다", async () => {
  const store = openStore({ pages: 2 });
  const cur = store.getState().doc!.history.present;
  const img = (asset: string) => ({ kind: "image" as const, frame: { cx: 50, cy: 50, w: 20, h: 20, angle: 0 }, opacity: 1, asset });
  const next = addObjects(addObjects(cur, "a:0", [{ id: "obj-1", obj: img("img-1") }]), "a:1", [{ id: "obj-2", obj: img("img-2") }]);
  store.dispatch({ type: "object-commit", next, select: { page: null, ids: [] }, status: "s" });
  const assets = createAssetStore();
  for (const id of ["img-1", "img-2"]) assets.put(id, { payload: { format: "png", bytes: new Uint8Array([1]), width: 1, height: 1 }, bitmap: null, downscaledFrom: null });
  const payloads: AssetPayload[] = [];
  const { engine, builds } = fakeEngine();
  const wrapped: Pick<EngineClient, "build" | "cancelBuild"> = {
    build: (state, opts, a) => (payloads.push(a!), engine.build(state, opts, a)),
    cancelBuild: engine.cancelBuild,
  };
  const s = createSplitter({ store, engine: wrapped, save: () => {}, payload: (st) => payloadForState(st, assets, NO_FONTS) });
  s.open();
  s.start({ kind: "each" });
  await answerAll(builds, 2, () => out([1]));
  assert.deepEqual(payloads.map((p) => Object.keys(p.images)), [["img-1"], ["img-2"]]);
});

test("나누기: 짐을 만들지 못하면 그 파일에서 멈추고 정해진 문구", async () => {
  const store = openStore({ pages: 2 });
  const cur = store.getState().doc!.history.present;
  const next = addObjects(cur, "a:1", [{ id: "obj-1", obj: { kind: "image", frame: { cx: 50, cy: 50, w: 20, h: 20, angle: 0 }, opacity: 1, asset: "img-1" } }]);
  store.dispatch({ type: "object-commit", next, select: { page: null, ids: [] }, status: "s" });
  const { engine, builds } = fakeEngine();
  const s = createSplitter({ store, engine, save: () => {}, payload: (st) => payloadForState(st, createAssetStore(), NO_FONTS) });
  s.open();
  s.start({ kind: "each" });
  await answerAll(builds, 1, () => out([1]));
  await settle();
  assert.equal(store.getState().split.error, "나누기에 실패했습니다. 2번째 파일을 만들지 못했습니다. (넣은 그림이나 글꼴을 찾지 못해 결과 파일을 만들지 못했습니다)");
});

test("5단계 B1 과제 9: 적용하지 않은 가리기 영역이 있으면 엔진 알림이 없어도 경고 줄로 답을 기다린다(I9)", async () => {
  const store = openStore({ pages: 2 });
  store.dispatch({ type: "redact-add", page: "a:1", rect: [10, 10, 50, 50] });
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const s = createSplitter({ store, engine, save });
  s.open();
  s.start({ kind: "each" });
  await answerAll(builds, 2, (i) => out([i + 1]));
  assert.deepEqual(store.getState().split.notices, ["적용하지 않은 가리기 영역 1개 — 내려받은 파일에서 지워지지 않았습니다."]);
  assert.equal(saved.length, 0);
});

test("나누기: flushDraft 약속이 풀리기 전에는 build 하지 않고, false 면 build 없이 실패한다(N2)", async () => {
  const store = openStore();
  const { engine, builds } = fakeEngine();
  let release!: (ok: boolean) => void;
  const s = createSplitter({ store, engine, forms: { flushDraft: () => new Promise<boolean>((r) => (release = r)) } });
  s.start({ kind: "every", n: 5 });
  await settle();
  assert.equal(builds.length, 0);
  assert.notEqual(store.getState().split.progress, null); // 기다리는 동안도 만드는 중
  release(false);
  await settle();
  assert.equal(builds.length, 0);
  assert.equal(store.getState().split.error, "대체 글꼴을 받지 못해 입력 중인 칸 값을 넣지 못했습니다");
});

test("나누기: 시작 때 flushDraft 가 먼저 불린다(M14)", async () => {
  const store = openStore();
  const { engine } = fakeEngine();
  let flushed = 0;
  const s = createSplitter({ store, engine, forms: { flushDraft: () => void flushed++ } });
  s.start({ kind: "every", n: 5 });
  await settle();
  assert.equal(flushed, 1);
});
