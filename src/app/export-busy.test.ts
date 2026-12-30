// 결과 파일 만들기의 막힘과 기다림 표시(과제 13 검토 Minor 6·7, 과제 15)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DOWNLOAD_INSERTING_REASON, EXPORT_BUSY_REASON, EXTRACT_INSERTING_REASON, SPLIT_INSERTING_REASON, VIEW_ONLY_EXTRACT_REASON, VIEW_ONLY_SPLIT_REASON,
  downloadBlock, engineWorking, extractBlock, splitBlock,
} from "./export-busy.ts";
import { createAppStore, initialDownload, type AppStore } from "./app-store.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { pageActionBlock } from "./page-edit.ts";
import { createDownloader } from "./download.ts";
import { createExtractor } from "./extract.ts";
import { rotatePages } from "../core/page-ops.ts";
import type { BuildOutput } from "../engine/protocol.ts";
import type { DocState } from "../core/doc-state.ts";

test("engineWorking: 만드는 중이고 안내 창의 답을 기다리는 중이 아닐 때만 참(그동안 버튼 스피너를 멈춘다 — 과제 13 검토 Minor 7)", () => {
  assert.equal(engineWorking(initialDownload), false);
  assert.equal(engineWorking({ ...initialDownload, busy: true }), true);
  assert.equal(engineWorking({ ...initialDownload, busy: true, notices: ["pdfa-removed"] }), false);
});

// ── 최종 검토 I-1·Minor 6: 끼워 넣는 중의 내려받기·추출, 보기 전용의 추출·나누기 이유 ─────────────────────────────
function readyStore(viewOnly = false): AppStore {
  const doc = makeOpenDoc({ sourceId: "a", name: "보고서.pdf", pageCount: 4, viewOnly: viewOnly ? "damaged" : null });
  const store = createAppStore();
  store.dispatch({ type: "check-started", name: doc.name });
  store.dispatch({ type: "read-started", name: doc.name, total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc });
  return store;
}

const INSERTING = { name: "b.pdf", index: 1, total: 1, afterId: null, phase: "reading", wrongPassword: false, attempt: 0, step: 1 } as const;

function buildRecorder() {
  const builds: { state: DocState; resolve(out: BuildOutput): void }[] = [];
  const engine = {
    build: (state: DocState) => new Promise<BuildOutput>((resolve) => void builds.push({ state, resolve })),
    cancelBuild: () => {},
  };
  return { engine, builds };
}

test("I-1: 끼워 넣는 중에는 내려받기·추출이 이유와 함께 막힌다(나누기와 같은 길)", () => {
  const store = readyStore();
  store.dispatch({ type: "insert-state", insert: INSERTING });
  const s = store.getState();
  assert.equal(downloadBlock(s), DOWNLOAD_INSERTING_REASON);
  assert.equal(extractBlock(s), EXTRACT_INSERTING_REASON);
  assert.equal(splitBlock(s), SPLIT_INSERTING_REASON);
  assert.equal(DOWNLOAD_INSERTING_REASON, "PDF 를 끼워 넣는 동안에는 내려받을 수 없습니다");
  assert.equal(EXTRACT_INSERTING_REASON, "PDF 를 끼워 넣는 동안에는 추출할 수 없습니다");
});

test("I-1: 끼워 넣는 중 ⌘S·[추출]·[다시 시도] — 손잡이(start)가 아무것도 만들지 않는다", async () => {
  const store = readyStore();
  store.dispatch({ type: "insert-state", insert: INSERTING });
  const { engine, builds } = buildRecorder();
  const saved: string[] = [];
  createDownloader({ store, engine, save: (_b, name) => void saved.push(name) }).start();
  createExtractor({ store, engine, save: (_b, name) => void saved.push(name) }).start();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(builds.length, 0);
  assert.equal(store.getState().download.busy, false);
  assert.equal(store.getState().extract.busy, false);
  assert.deepEqual(saved, []);
});

test("downloadBlock: 다른 일(추출·나누기)을 만드는 중이면 「다른 결과 파일」, 내려받기 자신이 만드는 중이면 끼워 넣기가 시작돼도 null", () => {
  const store = readyStore();
  assert.equal(downloadBlock(store.getState()), null);
  store.dispatch({ type: "download-started", job: "extract" });
  assert.equal(downloadBlock(store.getState()), EXPORT_BUSY_REASON);
  store.dispatch({ type: "download-finished", job: "extract" });
  store.dispatch({ type: "download-started" });
  assert.equal(downloadBlock(store.getState()), null);
  store.dispatch({ type: "insert-state", insert: INSERTING });
  assert.equal(downloadBlock(store.getState()), null);
});

test("반대 방향(내려받는 중에 끼워 넣기 시작): 막지 않는다 — 만드는 것은 시작할 때의 상태, 저장 지점도 그 상태라 넣은 뒤 변경이 남는다", async () => {
  const store = readyStore();
  const doc = store.getState().doc!;
  store.dispatch({ type: "commit", next: rotatePages(doc.history.present, ["a:0"], 90) });
  const { engine, builds } = buildRecorder();
  const saved: string[] = [];
  createDownloader({ store, engine, save: (_b, name) => void saved.push(name) }).start();
  const started = store.getState().doc!.history.present;
  assert.equal(pageActionBlock(store.getState(), "insert", []), null);
  store.dispatch({ type: "insert-state", insert: INSERTING });
  store.dispatch({ type: "commit", next: rotatePages(started, ["a:1"], 90) }); // 잠긴 동안의 편집은 받지 않는다
  store.dispatch({ type: "insert-state", insert: null });
  store.dispatch({ type: "commit", next: rotatePages(started, ["a:1"], 90) }); // 넣기가 끝난 뒤의 편집(넣기 대신)
  builds[0]!.resolve({ bytes: new Uint8Array([1]).buffer, identity: false, notices: [], detail: { removedBookmarks: 0, removedLinks: 0, unprotectedSources: [], lostWidgets: 0, tagsRemovedWhole: false, fallbackChars: 0, missingChars: 0 } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(builds[0]!.state, started);
  assert.deepEqual(saved, ["보고서-편집.pdf"]);
  const history = store.getState().doc!.history;
  assert.equal(history.saved, started);
  assert.notEqual(history.present, started);
});

test("Minor 6: 보기 전용 문서의 [추출]·[나누기] 이유는 편집이 아니라 그 동작의 말로", () => {
  const s = readyStore(true).getState();
  assert.equal(extractBlock(s), VIEW_ONLY_EXTRACT_REASON);
  assert.equal(splitBlock(s), VIEW_ONLY_SPLIT_REASON);
  assert.equal(VIEW_ONLY_EXTRACT_REASON, "보기 전용 문서라 쪽을 추출할 수 없습니다");
  assert.equal(VIEW_ONLY_SPLIT_REASON, "보기 전용 문서라 나눌 수 없습니다");
});
