// 과제 13: 추출(스펙 4.5)과 한 번에 하나만 만들기(exportBusy).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import { rotatePages } from "../core/page-ops.ts";
import type { EngineClient } from "../engine/client.ts";
import { EngineError } from "../engine/errors.ts";
import type { AssetPayload, BuildNotice, BuildOutput } from "../engine/protocol.ts";
import { addObjects } from "../core/object-ops.ts";
import { createAssetStore } from "./asset-store.ts";
import { payloadForState } from "./engine-payload.ts";
import { NO_FONTS } from "./test-support/no-fonts.ts";
import { createAppStore, hasUnsavedChanges, type AppStore, type OpenDocument } from "./app-store.ts";
import { EXPORT_BUSY_REASON, VIEW_ONLY_EXTRACT_REASON, exportBusy, extractBlock } from "./export-busy.ts";
import { createExtractor } from "./extract.ts";
import { createPageEdit } from "./page-edit.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function openStore(opts: { viewOnly?: boolean } = {}): AppStore {
  const doc: OpenDocument = makeOpenDoc({ sourceId: "a", name: "보고서.pdf", pageCount: 4, viewOnly: opts.viewOnly ? "damaged" : null });
  const store = createAppStore();
  store.dispatch({ type: "check-started", name: doc.name });
  store.dispatch({ type: "read-started", name: doc.name, total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc });
  return store;
}

interface Build {
  state: DocState;
  resolve(out: BuildOutput): void;
  reject(e: unknown): void;
}
function fakeEngine() {
  const builds: Build[] = [];
  const cancels = { count: 0 };
  const engine: Pick<EngineClient, "build" | "cancelBuild"> = {
    build: (state) =>
      new Promise<BuildOutput>((resolve, reject) => {
        builds.push({ state, resolve, reject });
      }),
    cancelBuild: () => {
      cancels.count += 1;
      for (const b of builds) b.reject(new EngineError("cancelled", "취소"));
    },
  };
  return { engine, builds, cancels };
}

function output(notices: BuildNotice[] = [], identity = false): BuildOutput {
  return { bytes: new Uint8Array([4, 2]).buffer, identity, notices, detail: { removedBookmarks: 2, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, fallbackChars: 0, missingChars: 0 } };
}

function recorder() {
  const saved: Array<{ blob: Blob; name: string }> = [];
  return { saved, save: (blob: Blob, name: string) => void saved.push({ blob, name }) };
}

test("추출: 선택 {a:3, a:1} → 지금 순서대로 a:1, a:3 만 담아 build, 이름은 extractName. 이력·저장 지점·선택은 그대로(같은 객체)", async () => {
  const store = openStore();
  store.dispatch({ type: "commit", next: rotatePages(store.getState().doc!.history.present, ["a:3"], 90) });
  store.dispatch({ type: "select", mode: "only", id: "a:3" });
  store.dispatch({ type: "select", mode: "toggle", id: "a:1" });
  const before = store.getState();
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const x = createExtractor({ store, engine, save });
  x.start();
  assert.equal(store.getState().extract.busy, true, "누르는 즉시 바쁨");
  await tick();
  assert.equal(builds.length, 1);
  assert.deepEqual(builds[0]?.state.order, ["a:1", "a:3"]);
  assert.equal(builds[0]?.state.pages["a:3"]?.rotation, 90, "돌려 둔 쪽은 그 회전 그대로");
  builds[0]?.resolve(output());
  await tick();
  assert.equal(saved.length, 1);
  assert.equal(saved[0]?.name, "보고서-추출.pdf");
  assert.equal(saved[0]?.blob.type, "application/pdf");
  const after = store.getState();
  assert.equal(after.doc!.history, before.doc!.history);
  assert.equal(after.selection, before.selection);
  assert.equal(hasUnsavedChanges(after), true, "추출은 저장 지점을 옮기지 않는다");
  assert.equal(after.extract.busy, false);
});

test("추출: 선택 없음·지금 쪽 자리 2 → a:2 하나", async () => {
  const store = openStore();
  store.dispatch({ type: "current-page", page: 2 });
  const { engine, builds } = fakeEngine();
  createExtractor({ store, engine, save: () => {} }).start();
  await tick();
  assert.deepEqual(builds[0]?.state.order, ["a:2"]);
});

test("추출: 손대지 않은 문서도 엔진을 거친다(빠진 쪽의 책갈피 등 정리). 결과가 원본 그대로여도 -추출 이름", async () => {
  const store = openStore();
  store.dispatch({ type: "select-all" });
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  createExtractor({ store, engine, save }).start();
  await tick();
  assert.equal(builds.length, 1);
  assert.equal(builds[0]?.state, store.getState().doc!.history.present, "모든 쪽이면 지금 상태 그대로");
  builds[0]?.resolve(output([], true));
  await tick();
  assert.equal(saved[0]?.name, "보고서-추출.pdf");
});

test("추출: 결과 안내가 있으면 같은 안내 창(추출 상태의 lines)을 거친다", async () => {
  const store = openStore();
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const x = createExtractor({ store, engine, save });
  x.start();
  await tick();
  builds[0]?.resolve(output(["bookmarks-removed"]));
  await tick();
  assert.deepEqual(store.getState().extract.lines, ["대상 쪽이 결과에 없는 책갈피 2개를 지웠습니다."], "추출은 「결과에 없는」(과제 13 검토 Minor 1)");
  assert.deepEqual(store.getState().download.lines, []);
  x.answer(true);
  await tick();
  assert.equal(saved.length, 1);
  assert.equal(store.getState().extract.busy, false);
});

test("추출: 보기 전용 문서는 build 를 부르지 않는다. 작업 줄 [추출]도 그 이유로 막힌다", async () => {
  const store = openStore({ viewOnly: true });
  const { engine, builds } = fakeEngine();
  createExtractor({ store, engine, save: () => {} }).start();
  await tick();
  assert.equal(builds.length, 0);
  assert.equal(store.getState().extract.busy, false);
  assert.equal(createPageEdit(store).describe("extract").blocked, VIEW_ONLY_EXTRACT_REASON);
});

test("추출: 내려받는 중에는 시작하지 않는다. [추출]은 EXPORT_BUSY_REASON 으로 막힌다", async () => {
  const store = openStore();
  store.dispatch({ type: "download-started" });
  assert.equal(exportBusy(store.getState()), "download");
  const { engine, builds } = fakeEngine();
  createExtractor({ store, engine, save: () => {} }).start();
  await tick();
  assert.equal(builds.length, 0);
  const { label, blocked } = createPageEdit(store).describe("extract");
  assert.equal(label, "1쪽 추출");
  assert.equal(blocked, EXPORT_BUSY_REASON);
});

test("추출 취소 → cancelBuild 1번, 오류 없음, 버튼 처음 상태", async () => {
  const store = openStore();
  const { engine, cancels } = fakeEngine();
  const x = createExtractor({ store, engine, save: () => {} });
  x.start();
  await tick();
  x.cancel();
  await tick();
  assert.equal(cancels.count, 1);
  assert.equal(store.getState().extract.error, null);
  assert.equal(store.getState().extract.busy, false);
});

test("추출 실패 → 「추출에 실패했습니다. (이유)」, 닫기", async () => {
  const store = openStore();
  const { engine, builds } = fakeEngine();
  const x = createExtractor({ store, engine, save: () => {} });
  x.start();
  await tick();
  builds[0]?.reject(new EngineError("unsafe-limit", "x"));
  await tick();
  assert.match(store.getState().extract.error ?? "", /^추출에 실패했습니다\. \(문서가 너무 크거나/);
  assert.equal(store.getState().download.error, null);
  x.dismissError();
  assert.equal(store.getState().extract.error, null);
});

test("추출하는 동안에도 쪽 편집은 된다(결과는 시작할 때의 상태)", async () => {
  const store = openStore();
  const { engine, builds } = fakeEngine();
  createExtractor({ store, engine, save: () => {} }).start();
  await tick();
  const edit = createPageEdit(store);
  assert.equal(edit.describe("rotate-right").blocked, null);
  edit.rotate(90);
  assert.equal(builds[0]?.state.pages["a:0"]?.rotation, 0);
  assert.equal(store.getState().doc!.history.present.pages["a:0"]?.rotation, 90);
});

test("exportBusy: 아무것도 안 함 → null, 내려받는 중 → download, 추출 중 → extract", () => {
  const store = openStore();
  assert.equal(exportBusy(store.getState()), null);
  store.dispatch({ type: "download-started", job: "extract" });
  assert.equal(exportBusy(store.getState()), "extract");
  store.dispatch({ type: "download-finished", job: "extract" });
  store.dispatch({ type: "download-started" });
  assert.equal(exportBusy(store.getState()), "download");
  assert.equal(EXPORT_BUSY_REASON, "다른 결과 파일을 만드는 중입니다");
});

test("과제 13 검토 Minor 8(M19): 추출 자신이 만드는 중이면 [추출]에 「다른 결과 파일」 이유를 달지 않는다", () => {
  const store = openStore();
  store.dispatch({ type: "download-started", job: "extract" });
  assert.equal(extractBlock(store.getState()), null);
  store.dispatch({ type: "download-finished", job: "extract" });
  store.dispatch({ type: "download-started" });
  assert.equal(extractBlock(store.getState()), EXPORT_BUSY_REASON);
});

test("과제 15 검토 B-2: 추출을 저장하면 완료 알림", async () => {
  const store = openStore();
  const { engine, builds } = fakeEngine();
  createExtractor({ store, engine, save: () => {} }).start();
  await tick();
  builds[0]?.resolve(output());
  await tick();
  assert.equal(store.getState().savedNotice?.text, "보고서-추출.pdf를 저장했습니다.");
});

// ── 3단계 과제 10: 추출 조각에는 그 조각 쪽의 개체·자산만 ──
test("추출: 고른 쪽의 개체와 그 그림만 실어 build 한다", async () => {
  const store = openStore();
  const cur = store.getState().doc!.history.present;
  const img = (asset: string) => ({ kind: "image" as const, frame: { cx: 50, cy: 50, w: 20, h: 20, angle: 0 }, opacity: 1, asset });
  const next = addObjects(addObjects(cur, "a:1", [{ id: "obj-1", obj: img("img-1") }]), "a:2", [{ id: "obj-2", obj: img("img-2") }]);
  store.dispatch({ type: "object-commit", next, select: { page: null, ids: [] }, status: "s" });
  store.dispatch({ type: "select", mode: "only", id: "a:2" });
  const assets = createAssetStore();
  for (const id of ["img-1", "img-2"]) assets.put(id, { payload: { format: "png", bytes: new Uint8Array([1]), width: 1, height: 1 }, bitmap: null, downscaledFrom: null });
  const calls: Array<{ state: DocState; assets: AssetPayload | undefined }> = [];
  const engine: Pick<EngineClient, "build" | "cancelBuild"> = {
    build: (state, _o, a) => (calls.push({ state, assets: a }), Promise.resolve(output())),
    cancelBuild: () => {},
  };
  createExtractor({ store, engine, save: () => {}, payload: (s) => payloadForState(s, assets, NO_FONTS) }).start();
  await tick();
  assert.deepEqual(calls[0]!.state.order, ["a:2"]);
  assert.deepEqual(Object.keys(calls[0]!.state.objects), ["obj-2"]);
  assert.deepEqual(Object.keys(calls[0]!.assets!.images), ["img-2"]);
});

test("추출: 시작 때 flushDraft 가 먼저 불리고 굳히기는 쓰지 않는다(D15)", async () => {
  const store = openStore();
  const opts: unknown[] = [];
  const { engine, builds } = fakeEngine();
  const wrapped = { ...engine, build: (s: DocState, o?: { flattenForms?: boolean }) => (opts.push(o), engine.build(s, o)) };
  let flushed = 0;
  let flatten = 0;
  const x = createExtractor({ store, engine: wrapped, forms: { flatten: () => (flatten++, true), flushDraft: () => void flushed++ } });
  x.start();
  await tick();
  assert.equal(flushed, 1);
  assert.equal(flatten, 0);
  assert.equal(builds.length, 1);
  assert.equal(opts[0], undefined);
});
