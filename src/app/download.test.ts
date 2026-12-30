import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import { commit } from "../core/history.ts";
import { emptyCounts, emptyPageFacts, redactAreaReport, redactTotals } from "../core/redact-report.ts";
import type { EngineClient } from "../engine/client.ts";
import { EngineError } from "../engine/errors.ts";
import { EMPTY_ASSETS, type AssetPayload, type BuildNotice, type BuildOutput } from "../engine/protocol.ts";
import { addObject } from "../core/object-ops.ts";
import { createAssetStore } from "./asset-store.ts";
import { payloadForState } from "./engine-payload.ts";
import { NO_FONTS } from "./test-support/no-fonts.ts";
import { createAppStore, hasUnsavedChanges, type AppStore, type OpenDocument } from "./app-store.ts";
import { createDownloader, planDownload } from "./download.ts";
import { runExport, type ExportRunDeps } from "./export-run.ts";
import { baseSource } from "./doc-access.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { NO_SCRUB_CHOICE } from "../core/scrubs.ts";

/** 내려받기 한 번(손잡이 없이 — 확인 창 답·유효성을 시험이 직접 준다) */
const downloadDocument = (deps: ExportRunDeps) => runExport(deps, "download", planDownload);

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeDoc(sourceId: string, opts: { viewOnly?: boolean; name?: string } = {}): OpenDocument {
  return makeOpenDoc({
    sourceId,
    name: opts.name ?? "계약서.pdf",
    pageCount: 2,
    viewOnly: opts.viewOnly ? "damaged" : null,
    original: new Blob([new Uint8Array([9, 9, 9])], { type: "application/pdf" }),
  });
}

/** 쪽 순서를 뒤집은 상태(2단계의 쪽 편집 흉내) */
function reversed(s: DocState): DocState {
  return { ...s, order: [...s.order].reverse() };
}

function editOnce(store: AppStore): DocState {
  const next = reversed(store.getState().doc!.history.present);
  store.dispatch({ type: "commit", next });
  return next;
}

/** 문서를 연다. touched(기본): 편집 기록이 하나 있어 엔진을 거친다(편집이 한 번도 없으면 원본 Blob 직행) */
function openStore(doc: OpenDocument, touched = true): AppStore {
  const store = createAppStore();
  store.dispatch({ type: "check-started", name: doc.name });
  store.dispatch({ type: "read-started", name: doc.name, total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc });
  if (touched) editOnce(store);
  return store;
}

/** 새 파일을 읽어 다른 문서로 바꾼다(앞 문서를 놓는 흐름 그대로) */
function replaceDoc(store: AppStore, doc: OpenDocument): void {
  store.dispatch({ type: "check-started", name: doc.name });
  store.dispatch({ type: "read-started", name: doc.name, total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc });
}

interface FakeEngine {
  engine: EngineClient;
  builds: Array<{ state: DocState; done: Deferred<BuildOutput> }>;
  /** cancelBuild 를 부른 횟수. 부르면 실제 엔진처럼 끝나지 않은 build 를 cancelled 로 거절한다 */
  cancels: { count: number };
}
function fakeEngine(): FakeEngine {
  const builds: FakeEngine["builds"] = [];
  const cancels = { count: 0 };
  const settled = new Set<Deferred<BuildOutput>>();
  const engine: EngineClient = {
    open: () => Promise.reject(new Error("쓰지 않음")),
    build: (state) => {
      const done = deferred<BuildOutput>();
      const { resolve, reject } = done;
      done.resolve = (v) => (settled.add(done), resolve(v));
      done.reject = (e) => (settled.add(done), reject(e));
      builds.push({ state, done });
      return done.promise;
    },
    close: async () => {},
    addSource: () => Promise.reject(new Error("쓰지 않음")),
    normalize: () => Promise.reject(new Error("쓰지 않음")),
    preview: () => Promise.reject(new Error("쓰지 않음")),
    layoutText: () => Promise.reject(new Error("쓰지 않음")),
    lineInfo: () => Promise.reject(new Error("쓰지 않음")),
    lineGlyphs: () => Promise.reject(new Error("쓰지 않음")),
    lineJudge: () => Promise.reject(new Error("쓰지 않음")),
    lineReplace: () => Promise.reject(new Error("쓰지 않음")),
    lineFontSample: () => Promise.reject(new Error("쓰지 않음")),
    imageDraws: () => Promise.reject(new Error("쓰지 않음")),
    imageJudge: () => Promise.reject(new Error("쓰지 않음")),
    paragraphCandidate: () => Promise.reject(new Error("쓰지 않음")),
    paragraphJudge: () => Promise.reject(new Error("쓰지 않음")),
    redactPlan: () => Promise.reject(new Error("쓰지 않음")),
    redactFind: () => Promise.reject(new Error("쓰지 않음")),
    dropSource: async () => {},
    cancelBuild: () => {
      cancels.count += 1;
      for (const b of builds) if (!settled.has(b.done)) b.done.reject(new EngineError("cancelled", "취소"));
    },
    onRespawn: () => () => {},
    registerFonts: async () => {},
    forgetFonts: async () => {},
    passwordOf: () => undefined,
    dispose: () => {},
  };
  return { engine, builds, cancels };
}

function output(bytes: number[], notices: BuildNotice[] = [], identity = true): BuildOutput {
  return { bytes: new Uint8Array(bytes).buffer, identity, notices, detail: { removedBookmarks: 0, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, fallbackChars: 0, missingChars: 0 } };
}

interface Saved {
  blob: Blob;
  name: string;
}
function recorder(): { saved: Saved[]; save: (blob: Blob, name: string) => void } {
  const saved: Saved[] = [];
  return { saved, save: (blob, name) => void saved.push({ blob, name }) };
}

const bytesOf = async (blob: Blob) => [...new Uint8Array(await blob.arrayBuffer())];

test("편집 기록이 있는 문서: 엔진 결과를 application/pdf 로 저장한다(identity 면 원래 이름)", async () => {
  const doc = makeDoc("doc-1");
  const store = openStore(doc);
  const present = store.getState().doc!.history.present;
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const run = downloadDocument({ store, engine, save });
  assert.deepEqual(store.getState().download, { busy: true, error: null, notices: [], detail: null, lines: [] }); // 누르는 즉시 바쁨
  await tick();
  assert.equal(builds.length, 1);
  assert.equal(builds[0]?.state, present);
  builds[0]?.done.resolve(output([1, 2, 3]));
  await run;
  assert.equal(saved.length, 1);
  assert.equal(saved[0]?.name, "계약서.pdf");
  assert.equal(saved[0]?.blob.type, "application/pdf");
  assert.deepEqual(await bytesOf(saved[0]!.blob), [1, 2, 3]);
  assert.deepEqual(store.getState().download, { busy: false, error: null, notices: [], detail: null, lines: [] });
});

test("변경이 있는 결과(identity 아님)는 -편집 이름", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const run = downloadDocument({ store, engine, save });
  await tick();
  builds[0]?.done.resolve(output([1], [], false));
  await run;
  assert.equal(saved[0]?.name, "계약서-편집.pdf");
});

test("보기 전용 문서: 엔진을 부르지 않고 들고 있는 원본 Blob 을 그대로 준다", async () => {
  const doc = makeDoc("doc-1", { viewOnly: true });
  const store = openStore(doc);
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  await downloadDocument({ store, engine, save });
  assert.equal(builds.length, 0);
  assert.equal(saved[0]?.blob, baseSource(doc).original);
  assert.equal(saved[0]?.name, "계약서.pdf");
  assert.equal(store.getState().download.busy, false);
});

test("바쁜 동안 다시 눌러도(연타·Ctrl+S) 한 번만 만든다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const first = downloadDocument({ store, engine, save });
  await downloadDocument({ store, engine, save });
  await downloadDocument({ store, engine, save });
  await tick();
  assert.equal(builds.length, 1);
  builds[0]?.done.resolve(output([1]));
  await first;
  assert.equal(saved.length, 1);
});

test("문서가 없으면 아무 일도 하지 않는다", async () => {
  const store = createAppStore();
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  await downloadDocument({ store, engine, save });
  assert.equal(builds.length, 0);
  assert.equal(saved.length, 0);
  assert.equal(store.getState().download.busy, false);
});

test("저장에서 거절된 줄이 문단 편집에 들면 실패 문구가 「고친 문단」을 가리킨다(5단계 D 과제 15 고침 2 — 지금 상태를 넘긴다)", async () => {
  const store = openStore(makeDoc("doc-1"));
  const present = store.getState().doc!.history.present;
  const page = present.order[1]!;
  const para = { lines: [3, 4], prints: ["p", "p"], text: "t", verdict: { lines: 2, grown: 0, overflow: false } };
  store.dispatch({ type: "commit", next: { ...present, paragraphEdits: { [page]: [para] } } as unknown as DocState });
  const { engine, builds } = fakeEngine();
  const run = downloadDocument({ store, engine, save: recorder().save });
  await tick();
  builds[0]?.done.reject(new EngineError("line-edit-refused", "x", { line: { page, line: 3, reason: "verify" } }));
  await run;
  assert.equal(store.getState().download.error, "내려받기에 실패했습니다. (2쪽의 고친 문단을 저장할 수 없습니다 — 문단 위의 [원래대로] 로 치운 뒤 다시 시도하세요)");
});

test("엔진 실패: 이유를 붙인 실패 문구를 남기고 저장하지 않는다. 다시 시도하면 성공한다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const run = downloadDocument({ store, engine, save });
  await tick();
  builds[0]?.done.reject(new EngineError("internal", "원문"));
  await run;
  const { download } = store.getState();
  assert.equal(download.busy, false);
  assert.match(download.error ?? "", /^내려받기에 실패했습니다\. \(.+\)$/);
  assert.equal(saved.length, 0);

  const again = downloadDocument({ store, engine, save });
  assert.equal(store.getState().download.error, null); // 다시 시도하면 실패 안내를 걷는다
  await tick();
  builds[1]?.done.resolve(output([7]));
  await again;
  assert.equal(saved.length, 1);
  assert.equal(store.getState().download.error, null);
});

test("저장 함수가 던지면 실패로 알린다", async () => {
  const store = openStore(makeDoc("doc-1", { viewOnly: true }));
  const { engine } = fakeEngine();
  await downloadDocument({
    store,
    engine,
    save: () => {
      throw new Error("x");
    },
  });
  assert.match(store.getState().download.error ?? "", /저장/);
  assert.equal(store.getState().download.busy, false);
});

test("결과 안내(notices)가 있으면 확인을 받고 나서 저장한다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const asked: Array<readonly BuildNotice[]> = [];
  const answer = deferred<boolean>();
  const run = downloadDocument({
    store,
    engine,
    save,
    confirm: (notices) => {
      asked.push(notices);
      return answer.promise;
    },
  });
  await tick();
  builds[0]?.done.resolve(output([5], ["restrictions-removed", "entered-password-applied"], false));
  await tick();
  assert.deepEqual(asked, [["restrictions-removed", "entered-password-applied"]]);
  assert.deepEqual(store.getState().download.notices, ["restrictions-removed", "entered-password-applied"]);
  assert.equal(saved.length, 0);
  answer.resolve(true);
  await run;
  assert.equal(saved.length, 1);
  assert.deepEqual(store.getState().download, { busy: false, error: null, notices: [], detail: null, lines: [] });
});

test("결과 안내에서 취소하면 결과를 버리고 처음 상태로", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const run = downloadDocument({ store, engine, save, confirm: async () => false });
  await tick();
  builds[0]?.done.resolve(output([5], ["encryption-upgraded"], false));
  await run;
  assert.equal(saved.length, 0);
  assert.deepEqual(store.getState().download, { busy: false, error: null, notices: [], detail: null, lines: [] });
});

test("만드는 도중 새 문서를 열면 늦게 온 결과를 버린다(새 문서 상태는 건드리지 않는다)", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const run = downloadDocument({ store, engine, save });
  await tick();
  store.dispatch({ type: "check-started", name: "b.pdf" });
  store.dispatch({ type: "read-started", name: "b.pdf", total: 4 });
  assert.equal(store.getState().download.busy, false); // 문서를 놓으면 내려받기 상태도 처음으로
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc: makeDoc("doc-2") });
  builds[0]?.done.resolve(output([1]));
  await run;
  assert.equal(saved.length, 0);
  assert.deepEqual(store.getState().download, { busy: false, error: null, notices: [], detail: null, lines: [] });
});

test("만드는 도중 실패가 와도 문서가 바뀌었으면 알리지 않는다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const run = downloadDocument({ store, engine, save: () => {} });
  await tick();
  store.dispatch({ type: "doc-released" });
  builds[0]?.done.reject(new EngineError("internal", "x"));
  await run;
  assert.equal(store.getState().download.error, null);
});

test("downloader: [취소]는 결과를 버리고 버튼을 바로 풀어 준다. 그 뒤 새 내려받기는 앞 결과와 섞이지 않는다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const d = createDownloader({ store, engine, save });
  d.start();
  await tick();
  d.cancel();
  assert.equal(store.getState().download.busy, false);
  d.start();
  await tick();
  assert.equal(builds.length, 2);
  builds[0]?.done.resolve(output([1])); // 취소한 앞 결과
  await tick();
  assert.equal(saved.length, 0);
  assert.equal(store.getState().download.busy, true);
  builds[1]?.done.resolve(output([2]));
  await tick();
  assert.equal(saved.length, 1);
  assert.deepEqual(await bytesOf(saved[0]!.blob), [2]);
});

test("downloader: 결과 안내 확인 창의 답(answer)과 취소", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const d = createDownloader({ store, engine, save });
  d.start();
  await tick();
  builds[0]?.done.resolve(output([1], ["restrictions-removed"], false));
  await tick();
  assert.deepEqual(store.getState().download.notices, ["restrictions-removed"]);
  d.answer(true);
  await tick();
  assert.equal(saved.length, 1);

  d.start();
  await tick();
  builds[1]?.done.resolve(output([1], ["restrictions-removed"], false));
  await tick();
  d.cancel(); // 확인 창이 떠 있는 동안의 취소(Esc)
  await tick();
  assert.equal(saved.length, 1);
  assert.deepEqual(store.getState().download, { busy: false, error: null, notices: [], detail: null, lines: [] });
});

test("downloader: 실패 안내 닫기", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const d = createDownloader({ store, engine, save: () => {} });
  d.start();
  await tick();
  builds[0]?.done.reject(new Error("x"));
  await tick();
  assert.notEqual(store.getState().download.error, null);
  d.dismissError();
  assert.equal(store.getState().download.error, null);
});

// ---- 수정 1차 ----

test("편집이 한 번도 없는 문서: 엔진을 부르지 않고 원본 Blob 을 그대로(엔진이 죽어 있어도 된다)", async () => {
  const doc = makeDoc("doc-1");
  const store = openStore(doc, false);
  const engine: EngineClient = { ...fakeEngine().engine, build: () => Promise.reject(new EngineError("internal", "죽음")) };
  const { saved, save } = recorder();
  await downloadDocument({ store, engine, save });
  assert.equal(saved.length, 1);
  assert.equal(saved[0]?.blob, baseSource(doc).original);
  assert.equal(saved[0]?.name, "계약서.pdf");
  assert.equal(store.getState().download.error, null);
});

test("실행 취소로 처음 상태에 돌아왔어도 이력이 있으면 엔진을 거친다", async () => {
  const store = openStore(makeDoc("doc-1"));
  store.dispatch({ type: "undo" });
  const { engine, builds } = fakeEngine();
  const run = downloadDocument({ store, engine, save: () => {} });
  await tick();
  assert.equal(builds.length, 1);
  builds[0]?.done.resolve(output([1]));
  await run;
});

test("보기 전용인데 편집 기록이 있으면 원본을 조용히 주지 않고 실패로 알린다", async () => {
  const doc = makeDoc("doc-1", { viewOnly: true });
  const edited = { ...doc, history: commit(doc.history, reversed(doc.history.present)) };
  const store = openStore(edited, false);
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  await downloadDocument({ store, engine, save });
  assert.equal(saved.length, 0);
  assert.equal(builds.length, 0);
  assert.match(store.getState().download.error ?? "", /^내려받기에 실패했습니다\. \(.*편집.*\)$/);
});

test("저장 지점: 내려받으면 닫기 경고 대상이 아니고, 만드는 동안 더 고친 것은 남는다", async () => {
  const store = openStore(makeDoc("doc-1"));
  assert.equal(hasUnsavedChanges(store.getState()), true);
  const { engine, builds } = fakeEngine();
  const run = downloadDocument({ store, engine, save: () => {} });
  await tick();
  editOnce(store); // 만드는 동안 한 번 더 고침
  builds[0]?.done.resolve(output([1], [], false));
  await run;
  assert.equal(hasUnsavedChanges(store.getState()), true);
  store.dispatch({ type: "undo" });
  assert.equal(hasUnsavedChanges(store.getState()), false); // build 를 시작한 때의 상태가 저장 지점
});

test("저장 지점: 실패·취소는 저장이 아니다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const run = downloadDocument({ store, engine, save: () => {} });
  await tick();
  builds[0]?.done.reject(new Error("x"));
  await run;
  assert.equal(hasUnsavedChanges(store.getState()), true);
  const declined = downloadDocument({ store, engine, save: () => {}, confirm: async () => false });
  await tick();
  builds[1]?.done.resolve(output([1], ["restrictions-removed"], false));
  await declined;
  assert.equal(hasUnsavedChanges(store.getState()), true);
});

test("confirm 을 주지 않으면 결과 안내가 있을 때 저장하지 않는다(안전한 기본값)", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const run = downloadDocument({ store, engine, save });
  await tick();
  builds[0]?.done.resolve(output([1], ["restrictions-removed"], false));
  await run;
  assert.equal(saved.length, 0);
});

test("A 의 실패가 B 를 연 뒤에 도착해도 B 에 실패 안내가 뜨지 않는다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const run = downloadDocument({ store, engine, save: () => {} });
  await tick();
  replaceDoc(store, makeDoc("doc-2"));
  builds[0]?.done.reject(new EngineError("internal", "x"));
  await run;
  assert.equal(store.getState().doc?.sourceId, "doc-2");
  assert.equal(store.getState().download.error, null);
});

test("결과 안내에 [내려받기]로 답했어도 그사이 문서가 바뀌었으면 저장하지 않는다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const answer = deferred<boolean>();
  const run = downloadDocument({ store, engine, save, confirm: () => answer.promise });
  await tick();
  builds[0]?.done.resolve(output([1], ["restrictions-removed"], false));
  await tick();
  replaceDoc(store, makeDoc("doc-2"));
  store.dispatch({ type: "download-started" }); // B 에서 다른 내려받기가 바쁘다(busy 만으로는 가려지지 않는 경우)
  answer.resolve(true);
  await run;
  assert.equal(saved.length, 0);
});

test("downloader: [취소]한 실행은 그 뒤 다른 경로로 busy 가 다시 켜져도 저장하지 않는다(current = null)", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const d = createDownloader({ store, engine, save });
  d.start();
  await tick();
  d.cancel();
  store.dispatch({ type: "download-started" });
  builds[0]?.done.resolve(output([1]));
  await tick();
  assert.equal(saved.length, 0);
});

test("downloader: 결과 안내 창이 떠 있는 동안 문서가 바뀌면 기다리던 답을 취소로 푼다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const d = createDownloader({ store, engine, save });
  d.start();
  await tick();
  builds[0]?.done.resolve(output([1], ["restrictions-removed"], false));
  await tick();
  assert.equal(d.waiting(), true);
  replaceDoc(store, makeDoc("doc-2"));
  // answer 를 부르지 않아도 기다리던 답이 취소로 풀린다 — 풀지 않으면 그 실행과 Blob 이 다음 start 까지 붙잡힌다
  // (과제 14 검토 m1: 저장 여부만 보면 downloadDocument 의 live() 가 막아 구독을 지워도 통과했다)
  assert.equal(d.waiting(), false);
  await tick();
  d.answer(true); // 이미 취소로 풀렸으므로 아무 일도 없다
  await tick();
  assert.equal(saved.length, 0);
  // 새 문서의 내려받기는 앞 실행과 섞이지 않는다
  editOnce(store);
  d.start();
  await tick();
  builds[1]?.done.resolve(output([2]));
  await tick();
  assert.equal(saved.length, 1);
});

// ── 과제 13: 실제 취소(cancelBuild)·결과 안내 문구·문서를 바꾸면 취소 ─────────────────────────────

test("과제 13: [취소]는 engine.cancelBuild 를 부르고, cancelled 거절은 실패로 보이지 않는다. 다시 누르면 처음부터 만든다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds, cancels } = fakeEngine();
  const { saved, save } = recorder();
  const history = store.getState().doc!.history;
  const d = createDownloader({ store, engine, save });
  d.start();
  await tick();
  d.cancel();
  await tick();
  assert.equal(cancels.count, 1);
  assert.equal(store.getState().download.error, null);
  assert.equal(store.getState().download.busy, false);
  assert.equal(store.getState().doc!.history, history, "편집 기록 그대로");
  d.start();
  await tick();
  assert.equal(builds.length, 2, "다시 만든다");
  builds[1]?.done.resolve(output([7], [], false));
  await tick();
  assert.equal(saved.length, 1);
});

test("과제 13: 만드는 동안이 아니면(결과 안내 창에서 그만둠) cancelBuild 를 부르지 않는다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds, cancels } = fakeEngine();
  const d = createDownloader({ store, engine, save: () => {} });
  d.start();
  await tick();
  builds[0]?.done.resolve(output([5], ["restrictions-removed"], false));
  await tick();
  assert.equal(d.waiting(), true);
  d.cancel();
  assert.equal(cancels.count, 0);
});

test("과제 13: 다른 오류(internal)는 실패 문구와 다시 시도", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const d = createDownloader({ store, engine, save: () => {} });
  d.start();
  await tick();
  builds[0]?.done.reject(new EngineError("internal", "x"));
  await tick();
  assert.equal(store.getState().download.error, "내려받기에 실패했습니다. (결과 파일을 만드는 엔진에 문제가 생겼습니다)");
  d.start();
  await tick();
  assert.equal(builds.length, 2);
  assert.equal(store.getState().download.error, null);
});

test("과제 13: 결과 안내 창에는 BuildDetail 의 수치로 만든 줄. 저장을 고르면 저장 지점이 옮겨지고, 그만두면 그대로", async () => {
  for (const ok of [true, false]) {
    const store = openStore(makeDoc("doc-1"));
    const { engine, builds } = fakeEngine();
    const { saved, save } = recorder();
    const d = createDownloader({ store, engine, save });
    d.start();
    await tick();
    const out = output([5], ["bookmarks-removed"], false);
    builds[0]?.done.resolve({ ...out, detail: { ...out.detail, removedBookmarks: 3 } });
    await tick();
    assert.deepEqual(store.getState().download.lines, ["대상 쪽이 없어진 책갈피 3개를 지웠습니다."]);
    assert.equal(store.getState().download.detail?.removedBookmarks, 3);
    d.answer(ok);
    await tick();
    assert.equal(saved.length, ok ? 1 : 0);
    assert.equal(hasUnsavedChanges(store.getState()), !ok);
  }
});

test("과제 13: 원본을 다시 읽지 못함 — 실패 문구에 그 만들기가 쓰던 원본 이름", async () => {
  const store = openStore(makeDoc("doc-1", { name: "계약서.pdf" }));
  const { engine, builds } = fakeEngine();
  const d = createDownloader({ store, engine, save: () => {} });
  d.start();
  await tick();
  builds[0]?.done.reject(new EngineError("source-unreadable", "x"));
  await tick();
  assert.match(store.getState().download.error ?? "", /원본 파일 계약서\.pdf를 다시 읽지 못했습니다/);
});

test("과제 13: 만드는 동안 문서를 닫거나 다른 문서를 열면 만들기를 취소한다(cancelBuild)", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, cancels } = fakeEngine();
  const d = createDownloader({ store, engine, save: () => {} });
  d.start();
  await tick();
  replaceDoc(store, makeDoc("doc-2"));
  await tick();
  assert.equal(cancels.count, 1);
  assert.equal(store.getState().download.error, null);
  store.dispatch({ type: "commit", next: reversed(store.getState().doc!.history.present) });
  assert.equal(cancels.count, 1, "같은 문서의 편집은 취소하지 않는다");
});

test("과제 13: 만드는 동안 편집해도 결과는 시작할 때의 상태, 더 고친 것은 저장되지 않은 변경으로 남는다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const atStart = store.getState().doc!.history.present;
  const d = createDownloader({ store, engine, save });
  d.start();
  await tick();
  editOnce(store);
  assert.equal(builds[0]?.state, atStart);
  builds[0]?.done.resolve(output([1], [], false));
  await tick();
  assert.equal(saved.length, 1);
  assert.equal(hasUnsavedChanges(store.getState()), true);
});

test("과제 13: 추출하는 동안에는 내려받기를 시작하지 않는다(한 번에 하나)", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  store.dispatch({ type: "download-started", job: "extract" });
  createDownloader({ store, engine, save: () => {} }).start();
  await tick();
  assert.equal(builds.length, 0);
  assert.equal(store.getState().download.busy, false);
});

test("과제 13 검토 Minor 8(M6): 살아 있는 실행이 엔진 쪽 cancelled 로 끝나면(사용자 [취소] 없이) 오류 없이 처음 상태로", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const d = createDownloader({ store, engine, save });
  d.start();
  await tick();
  builds[0]?.done.reject(new EngineError("cancelled", "엔진이 끝남"));
  await tick();
  assert.equal(store.getState().download.busy, false);
  assert.equal(store.getState().download.error, null);
  assert.equal(saved.length, 0);
});

test("과제 13 검토 Minor 4: 원본을 다시 읽지 못함 — 엔진이 알려 준 원본(sourceId)만 이름으로 든다", async () => {
  const store = openStore(makeDoc("doc-1", { name: "계약서.pdf" }));
  const { engine, builds } = fakeEngine();
  const d = createDownloader({ store, engine, save: () => {} });
  d.start();
  await tick();
  builds[0]?.done.reject(new EngineError("source-unreadable", "x", { sourceId: "doc-1" }));
  await tick();
  assert.match(store.getState().download.error ?? "", /\(원본 파일 계약서\.pdf를 다시 읽지 못했습니다\./);
});

test("과제 15 검토 B-2: 저장하면 완료 알림(savedNotice)을 남긴다. 실패·취소는 남기지 않는다", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, builds } = fakeEngine();
  const run = downloadDocument({ store, engine, save: () => {} });
  await tick();
  builds[0]?.done.resolve(output([1], [], false));
  await run;
  assert.equal(store.getState().savedNotice?.text, "계약서-편집.pdf를 저장했습니다.");
  const seq = store.getState().savedNotice!.seq;

  const failing = fakeEngine();
  const run2 = downloadDocument({ store, engine: failing.engine, save: () => {} });
  await tick();
  failing.builds[0]?.done.reject(new EngineError("internal", "x"));
  await run2;
  assert.equal(store.getState().savedNotice?.seq, seq, "실패는 새 완료 알림을 만들지 않는다");
});

// ── 3단계 과제 10: 개체가 있는 상태의 내려받기는 그 상태가 쓰는 자산(그림·글꼴)을 실어 build 한다 ──

/** 세 번째 인자(자산 짐)까지 받아 적는 가짜 엔진. 바로 out 을 준다 */
function payloadEngine(out: BuildOutput) {
  const calls: Array<{ state: DocState; assets: AssetPayload | undefined }> = [];
  const engine: Pick<EngineClient, "build" | "cancelBuild"> = {
    build: (state, _opts, assets) => {
      calls.push({ state, assets });
      return Promise.resolve(out);
    },
    cancelBuild: () => {},
  };
  return { engine, calls };
}

function withImage(store: AppStore): DocState {
  const cur = store.getState().doc!.history.present;
  const next = addObject(cur, cur.order[0]!, "obj-1", { kind: "image", frame: { cx: 100, cy: 100, w: 50, h: 50, angle: 0 }, opacity: 1, asset: "img-1" });
  store.dispatch({ type: "object-commit", next, select: { page: cur.order[0]!, ids: ["obj-1"] }, status: "넣었습니다: 이미지" });
  return next;
}

test("개체 있는 상태: 개체만 넣은 문서도 편집한 문서 — build 에 그 상태의 그림 짐이 실린다", async () => {
  const store = openStore(makeDoc("doc-1"), false);
  const next = withImage(store);
  const assets = createAssetStore();
  assets.put("img-1", { payload: { format: "jpeg", bytes: new Uint8Array([7]), width: 1, height: 1 }, bitmap: null, downscaledFrom: null });
  const { engine, calls } = payloadEngine(output([5], [], false));
  const { saved, save } = recorder();
  await downloadDocument({ store, engine, save, payload: (s) => payloadForState(s, assets, NO_FONTS) });
  assert.equal(calls.length, 1, "원본 Blob 직행 길(고치지 않은 문서)을 타지 않는다");
  assert.equal(calls[0]!.state, next);
  assert.deepEqual(Object.keys(calls[0]!.assets!.images), ["img-1"]);
  assert.equal(saved[0]?.name, "계약서-편집.pdf");
});

test("개체 없는 상태는 짐이 비어 있다(2단계 요청과 같다)", async () => {
  const store = openStore(makeDoc("doc-1"));
  const { engine, calls } = payloadEngine(output([5]));
  await downloadDocument({ store, engine, save: () => {}, payload: (s) => payloadForState(s, createAssetStore(), NO_FONTS) });
  assert.equal(calls[0]!.assets, EMPTY_ASSETS);
});

test("넣은 그림·글꼴을 찾지 못하면 build 하지 않고 정해진 실패 문구", async () => {
  const store = openStore(makeDoc("doc-1"), false);
  withImage(store);
  const { engine, calls } = payloadEngine(output([5]));
  await downloadDocument({ store, engine, save: () => {}, payload: (s) => payloadForState(s, createAssetStore(), NO_FONTS) });
  assert.equal(calls.length, 0);
  assert.equal(store.getState().download.error, "내려받기에 실패했습니다. (넣은 그림이나 글꼴을 찾지 못해 결과 파일을 만들지 못했습니다)");
});

test("엔진의 새 오류(object-unwritable·content-unwrappable·font-unavailable)의 실패 문구", async () => {
  const cases = [
    ["object-unwritable", "넣은 내용 가운데 파일에 쓰지 못한 것이 있습니다"],
    ["content-unwrappable", "이 쪽의 원래 내용을 읽지 못해, 넣은 내용을 그 쪽에 쓸 수 없습니다"],
    ["font-unavailable", "글꼴 파일이 준비되지 않아 글을 쓸 수 없습니다"],
    ["source-missing", "편집 엔진이 이 결과에 필요한 원본 파일을 더는 들고 있지 않습니다. 문서를 다시 열어 주세요"],
  ] as const;
  for (const [code, reason] of cases) {
    const store = openStore(makeDoc("doc-1"));
    const engine: Pick<EngineClient, "build" | "cancelBuild"> = { build: () => Promise.reject(new EngineError(code, "x")), cancelBuild: () => {} };
    await downloadDocument({ store, engine, save: () => {} });
    assert.equal(store.getState().download.error, `내려받기에 실패했습니다. (${reason})`, code);
    assert.equal(store.getState().download.busy, false);
  }
});

test("과제 8 의 새 알림(text-fallback·text-missing·untagged-additions)이 내려받기 전 안내 줄에 뜬다", async () => {
  const base = output([5], ["text-fallback", "text-missing", "untagged-additions"], false);
  const { engine } = payloadEngine({ ...base, detail: { ...base.detail, fallbackChars: 3, missingChars: 2 } });
  const store = openStore(makeDoc("doc-1"));
  let lines: readonly string[] = [];
  // 확인 창이 떠 있는 동안(답을 기다리는 동안)의 안내 줄
  await downloadDocument({ store, engine, save: () => {}, confirm: () => ((lines = store.getState().download.lines), Promise.resolve(true)) });
  assert.deepEqual(lines, [
    "고른 글꼴에 없는 글자 3자를 본고딕 보통으로 찍었습니다.",
    "고른 글꼴과 본고딕 보통에 없는 글자 2자는 빈 네모로 찍었습니다.",
    "넣은 내용에는 접근성 태그가 없습니다.",
  ]);
});

// ── 5단계 B1 과제 9: 가리기의 내려받기 요약(개정 1 I9·I10) ──

test("적용하지 않은 가리기 영역: 엔진 알림이 없어도(원본 그대로) 경고 줄로 확인을 받는다(I9)", async () => {
  const store = openStore(makeDoc("doc-1"), false);
  store.dispatch({ type: "redact-add", page: "doc-1:0", rect: [10, 10, 50, 50] });
  store.dispatch({ type: "redact-add", page: "doc-1:1", rect: [10, 10, 50, 50] });
  const { engine, builds } = fakeEngine();
  const { saved, save } = recorder();
  const answer = deferred<boolean>();
  const run = downloadDocument({ store, engine, save, confirm: () => answer.promise });
  await tick();
  builds[0]?.done.resolve(output([5], [], true));
  await tick();
  assert.deepEqual(store.getState().download.notices, []);
  assert.deepEqual(store.getState().download.lines, ["적용하지 않은 가리기 영역 2개 — 내려받은 파일에서 지워지지 않았습니다."]);
  assert.equal(saved.length, 0, "답을 기다린다");
  answer.resolve(true);
  await run;
  assert.equal(saved.length, 1);
});

test("적용 때 기억한 셈과 내려받기 셈이 다른 쪽을 알린다(I10)", async () => {
  const store = openStore(makeDoc("doc-1"), false);
  store.dispatch({ type: "redact-add", page: "doc-1:1", rect: [10, 10, 50, 50] });
  const expected = store.getState().doc!.history.present;
  const zero = emptyCounts();
  const TOTALS0 = redactTotals({ pages: [], imageObjectsKept: 0, formObjectsKept: 0 });
  const area = (glyphs: number) => ({ page: "doc-1:1", pageBlocked: null, extrasRemoved: [], areas: [redactAreaReport(1, null, { ...zero, glyphs })], ...emptyPageFacts() });
  store.dispatch({ type: "redact-apply-start", expected, startedAt: 0 });
  store.dispatch({ type: "redact-apply-result", result: { pages: [area(3)], imageObjectsKept: 0, formObjectsKept: 0, remnants: EMPTY_REMNANTS } });
  store.dispatch({ type: "redact-apply-commit", applied: { "doc-1:1": [1] } });
  const { engine, builds } = fakeEngine();
  const lines: string[] = [];
  const run = downloadDocument({ store, engine, save: () => {}, confirm: async () => (lines.push(...store.getState().download.lines), false) });
  await tick();
  const out = output([5], ["redactions"], false);
  builds[0]?.done.resolve({ ...out, detail: { ...out.detail, redactions: { ...TOTALS0, glyphs: 5, imageObjectsKept: 0, formObjectsKept: 0 }, redactionReports: [area(5)], basePagesRemoved: false } });
  await run;
  assert.deepEqual(lines, ["가린 영역의 내용을 파일에서 지웠습니다(글자 5자).", "적용 뒤 편집으로 지운 것이 달라졌습니다(쪽 2)."]);
});

// ── 5단계 C 과제 14: 굳히기 선택·입력 중인 글 비우기 ──
interface Req { state: DocState; opts: { flattenForms?: boolean } | undefined }
function recordingEngine(): { engine: EngineClient; reqs: Req[] } {
  const { engine } = fakeEngine();
  const reqs: Req[] = [];
  return { reqs, engine: { ...engine, build: (state, opts) => (reqs.push({ state, opts }), Promise.resolve(output([1]))) } };
}

test("굳히기: 켜면 build 요청에 flattenForms 가 실리고, 원본 그대로 갈래에서도 build 로 간다(D16)", async () => {
  const store = openStore(makeDoc("d"), false);
  const { engine, reqs } = recordingEngine();
  const { saved, save } = recorder();
  const dl = createDownloader({ store, engine, save, forms: { flatten: () => true, flushDraft() {} } });
  dl.start();
  await tick(); await tick();
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0]?.opts?.flattenForms, true);
  assert.equal(saved.length, 1);
});

test("굳히기: 끄면 원본 그대로 갈래(엔진을 부르지 않는다)", async () => {
  const store = openStore(makeDoc("d"), false);
  const { engine, reqs } = recordingEngine();
  const { saved, save } = recorder();
  createDownloader({ store, engine, save, forms: { flatten: () => false, flushDraft() {} } }).start();
  await tick(); await tick();
  assert.equal(reqs.length, 0);
  assert.equal(saved.length, 1);
});

test("굳히기: 보기 전용 문서는 켜 있어도 원본 그대로 갈래", async () => {
  const store = openStore(makeDoc("d", { viewOnly: true }), false);
  const { engine, reqs } = recordingEngine();
  const { saved, save } = recorder();
  createDownloader({ store, engine, save, forms: { flatten: () => true, flushDraft() {} } }).start();
  await tick(); await tick();
  assert.equal(reqs.length, 0);
  assert.equal(saved.length, 1);
});

test("flushDraft 는 계획보다 먼저 불려, 그 commit 이 바꾼 상태가 build 요청에 실린다(M14)", async () => {
  const store = openStore(makeDoc("d"), false);
  const { engine, reqs } = recordingEngine();
  let flushed: DocState | null = null;
  const forms = { flatten: () => false, flushDraft: () => { flushed = editOnce(store); } };
  createDownloader({ store, engine, save: recorder().save, forms }).start();
  await tick(); await tick();
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0]?.state, flushed);
});

test("flushDraft 약속이 풀리기 전에는 build 를 부르지 않고, 풀린 뒤의 상태가 요청에 실린다(N2)", async () => {
  const store = openStore(makeDoc("d"), false);
  const { engine, reqs } = recordingEngine();
  let release!: (ok: boolean) => void;
  let flushed: DocState | null = null;
  const forms = { flatten: () => false, flushDraft: () => new Promise<boolean>((r) => (release = (ok) => { flushed = editOnce(store); r(ok); })) };
  createDownloader({ store, engine, save: recorder().save, forms }).start();
  await tick(); await tick();
  assert.equal(reqs.length, 0);
  assert.equal(store.getState().download.busy, true); // 기다리는 동안 버튼은 막혀 있다
  release(true);
  await tick(); await tick();
  assert.equal(reqs.length, 1);
  assert.equal(reqs[0]?.state, flushed);
});

test("flushDraft 가 false 면 build 없이 저장도 하지 않고 실패 문구로 끝난다(N2)", async () => {
  const store = openStore(makeDoc("d"), false);
  const { engine, reqs } = recordingEngine();
  const { saved, save } = recorder();
  createDownloader({ store, engine, save, forms: { flatten: () => false, flushDraft: () => Promise.resolve(false) } }).start();
  await tick(); await tick();
  assert.equal(reqs.length, 0);
  assert.equal(saved.length, 0);
  assert.equal(store.getState().download.busy, false);
  assert.equal(store.getState().download.error, "대체 글꼴을 받지 못해 입력 중인 칸 값을 넣지 못했습니다");
});

test("굳히기: 짐(payload)이 있는 갈래에서도 flattenForms 가 실린다(M4)", async () => {
  const store = openStore(makeDoc("d"), false);
  const { engine, reqs } = recordingEngine();
  const payload = () => EMPTY_ASSETS;
  createDownloader({ store, engine, save: recorder().save, payload, forms: { flatten: () => true, flushDraft() {} } }).start();
  await tick(); await tick();
  assert.equal(reqs[0]?.opts?.flattenForms, true);
});
