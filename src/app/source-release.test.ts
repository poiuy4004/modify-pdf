// 과제 8: 이력(past·present·future·base·saved)이 더는 가리키지 않는 끼워 넣은 원본을 놓는다.
// 너무 일찍 놓으면 실행 취소로 되살린 쪽을 그릴 수 없으므로(가장 위험한 결함) "놓지 않음"도 경우마다 시험한다.
// 상태는 실제 스토어·실제 History·실제 쪽 편집 연산으로 만든다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import type { DocState, SourceId } from "../core/doc-state.ts";
import { HISTORY_LIMIT, commit, createHistory, isDirty } from "../core/history.ts";
import { deletePages, insertSource, rotatePages } from "../core/page-ops.ts";
import { sourcesInHistory } from "../core/source-usage.ts";
import { createAppStore, type AppStore } from "./app-store.ts";
import { watchSourceRelease } from "./source-release.ts";
import { baseState, loadedSource, makeOpenDoc } from "./test-support/open-doc.ts";

const B_INFO = { id: "b", name: "b.pdf", byteLength: 1, pageCount: 2 };
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** 바탕 a(5쪽) 끝에 b(2쪽)를 끼워 넣어 커밋한 문서를 연다 */
function setup(opts: { dropFails?: boolean } = {}) {
  const s0 = baseState("a", 5);
  const s1 = insertSource(s0, B_INFO, 5);
  const b = loadedSource("b");
  const doc = makeOpenDoc({ sourceId: "a", pageCount: 5, history: commit(createHistory(s0), s1), extra: [b] });
  const store = createAppStore();
  store.dispatch({ type: "check-started", name: doc.name });
  store.dispatch({ type: "read-started", name: doc.name, total: 1 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc });
  const closed: PDFDocumentProxy[] = [];
  const dropped: SourceId[] = [];
  const off = watchSourceRelease(store, {
    closePdf: (pdf) => void closed.push(pdf),
    dropSource: async (id) => {
      dropped.push(id);
      if (opts.dropFails) throw new Error("엔진 오류");
    },
  });
  return { store, b, closed, dropped, off, s0, s1 };
}

const present = (store: AppStore): DocState => store.getState().doc!.history.present;
const sourceIds = (store: AppStore) => [...store.getState().doc!.sources.keys()];

test("끼워 넣어 커밋한 원본은 놓지 않는다", () => {
  const h = setup();
  assert.deepEqual(h.closed, []);
  assert.deepEqual(h.dropped, []);
  assert.deepEqual(sourceIds(h.store), ["a", "b"]);
});

test("실행 취소로 끼워 넣기를 되돌려도 future 가 가리키므로 놓지 않는다", () => {
  const h = setup();
  h.store.dispatch({ type: "undo" });
  assert.equal(present(h.store), h.s0);
  assert.deepEqual(h.dropped, []);
  assert.deepEqual(sourceIds(h.store), ["a", "b"]);
  h.store.dispatch({ type: "redo" });
  assert.equal(present(h.store), h.s1, "다시 실행하면 그 원본을 그대로 그린다");
});

test("실행 취소 뒤 다른 편집을 커밋해 future 가 버려지면 놓는다: PDF.js 문서 닫기·엔진 놓기·sources 에서 빼기 각 한 번", () => {
  const h = setup();
  h.store.dispatch({ type: "undo" });
  h.store.dispatch({ type: "commit", next: rotatePages(present(h.store), ["a:0"], 90) });
  assert.deepEqual(h.closed, [h.b.pdf]);
  assert.deepEqual(h.dropped, ["b"]);
  assert.deepEqual(sourceIds(h.store), ["a"]);
  // 한 번 더 상태가 바뀌어도 다시 부르지 않는다
  h.store.dispatch({ type: "commit", next: rotatePages(present(h.store), ["a:1"], 90) });
  h.store.dispatch({ type: "select", mode: "only", id: "a:1" });
  assert.equal(h.closed.length, 1);
  assert.equal(h.dropped.length, 1);
});

test("끼워 넣은 쪽을 모두 지워도 실행 취소로 되살릴 수 있는 동안은 놓지 않는다", () => {
  const h = setup();
  h.store.dispatch({ type: "commit", next: deletePages(present(h.store), ["b:0", "b:1"]) });
  assert.equal(Object.hasOwn(present(h.store).sources, "b"), false, "지금 상태는 b 를 가리키지 않는다");
  assert.deepEqual(h.dropped, [], "past 가 가리킨다");
  h.store.dispatch({ type: "undo" });
  assert.ok(h.store.getState().doc!.sources.has("b"), "되살린 쪽의 원본이 남아 있다");
});

test("저장 지점(saved)이 가리키는 동안은 놓지 않는다", () => {
  const h = setup();
  h.store.dispatch({ type: "download-started" });
  h.store.dispatch({ type: "download-saved", sourceId: "a", saved: h.s1 });
  h.store.dispatch({ type: "undo" });
  h.store.dispatch({ type: "commit", next: rotatePages(present(h.store), ["a:0"], 90) });
  assert.deepEqual(h.dropped, [], "saved 가 s1 이다");
});

test("늦게 끝난 저장이 이미 놓인 원본을 가리키는 상태를 알려 와도 저장 지점으로 삼지 않는다(sources ⊇ 이력이 가리키는 원본)", () => {
  const h = setup();
  h.store.dispatch({ type: "download-started" }); // build(s1) 시작
  h.store.dispatch({ type: "undo" });
  h.store.dispatch({ type: "commit", next: rotatePages(present(h.store), ["a:0"], 90) }); // s1 이 버려져 b 가 놓인다
  assert.deepEqual(h.dropped, ["b"]);
  h.store.dispatch({ type: "download-saved", sourceId: "a", saved: h.s1 }); // 늦게 끝난 저장
  const doc = h.store.getState().doc!;
  for (const id of sourcesInHistory(doc.history)) assert.ok(doc.sources.has(id), `이력이 가리키는 ${id} 가 sources 에 있다`);
  assert.notEqual(doc.history.saved, h.s1);
  assert.equal(isDirty(doc.history), true, "되돌아갈 수 없는 저장 지점 — 다시 저장하기 전까지 변경 있음");
  assert.equal(h.store.getState().download.busy, false, "내려받기 상태는 처음으로");
  h.store.dispatch({ type: "undo" });
  assert.equal(isDirty(h.store.getState().doc!.history), true, "처음 상태로 돌아가도 저장한 파일(s1)과 다르다");
});

test("이력 상한: 끼워 넣은 쪽을 지운 뒤 편집 200번을 더 커밋하면 past 에서 밀려나 놓는다", () => {
  const h = setup();
  h.store.dispatch({ type: "commit", next: deletePages(present(h.store), ["b:0", "b:1"]) });
  for (let i = 0; i < HISTORY_LIMIT - 1; i++) {
    h.store.dispatch({ type: "commit", next: rotatePages(present(h.store), ["a:0"], 90) });
    assert.deepEqual(h.dropped, [], `${i + 1}번째: 아직 past 에 s1 이 있다`);
  }
  h.store.dispatch({ type: "commit", next: rotatePages(present(h.store), ["a:0"], 90) });
  assert.equal(h.store.getState().doc!.history.past.length, HISTORY_LIMIT);
  assert.deepEqual(h.dropped, ["b"]);
  assert.deepEqual(h.closed, [h.b.pdf]);
  assert.deepEqual(sourceIds(h.store), ["a"]);
});

test("엔진 dropSource 가 거절해도 예외가 새지 않고 sources-released 는 나간다", async () => {
  const h = setup({ dropFails: true });
  h.store.dispatch({ type: "undo" });
  h.store.dispatch({ type: "commit", next: rotatePages(present(h.store), ["a:0"], 90) });
  assert.deepEqual(sourceIds(h.store), ["a"]);
  await tick(); // 거절이 처리되지 않은 채 남으면 node --test 가 실패로 잡는다
  assert.deepEqual(h.dropped, ["b"]);
});

test("closePdf 가 던져도 엔진 놓기와 sources-released 는 나간다", () => {
  const s0 = baseState("a", 5);
  const doc = makeOpenDoc({ sourceId: "a", pageCount: 5, history: createHistory(s0), extra: [loadedSource("b")] });
  const store = createAppStore();
  store.dispatch({ type: "check-started", name: doc.name });
  store.dispatch({ type: "read-started", name: doc.name, total: 1 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc });
  const dropped: string[] = [];
  watchSourceRelease(store, {
    closePdf: () => {
      throw new Error("이미 닫힘");
    },
    dropSource: async (id) => void dropped.push(id),
  });
  assert.deepEqual(dropped, ["b"], "부르는 즉시 지금 상태를 본다");
  assert.deepEqual([...store.getState().doc!.sources.keys()], ["a"]);
});

test("바탕 문서는 놓지 않고, 문서를 닫으면(doc-released) 아무것도 놓지 않는다(닫기는 열기 흐름이 한다)", () => {
  const h = setup();
  h.store.dispatch({ type: "doc-released" });
  assert.equal(h.store.getState().doc, null);
  assert.deepEqual(h.closed, []);
  assert.deepEqual(h.dropped, []);
});

test("구독을 풀면 더는 놓지 않는다", () => {
  const h = setup();
  h.off();
  h.store.dispatch({ type: "undo" });
  h.store.dispatch({ type: "commit", next: rotatePages(present(h.store), ["a:0"], 90) });
  assert.deepEqual(h.dropped, []);
});
