import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "./doc-state.ts";
import { commit, createHistory, markSaved, undo } from "./history.ts";
import { deletePages, insertSource, rotatePages } from "./page-ops.ts";
import { heldSourceBytes, sourcesInHistory } from "./source-usage.ts";

const S5 = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 5 });
const B = { id: "b", name: "b.pdf", byteLength: 7, pageCount: 2 };

test("sourcesInHistory: 처음 이력은 바탕 하나", () => {
  assert.deepEqual([...sourcesInHistory(createHistory(S5))].sort(), ["a"]);
});

test("sourcesInHistory: 끼워 넣고 실행 취소해도 future 가 가리키면 남고, 다른 편집으로 future 가 버려지면 빠진다", () => {
  const inserted = commit(createHistory(S5), insertSource(S5, B, 2));
  assert.deepEqual([...sourcesInHistory(inserted)].sort(), ["a", "b"]);
  const undone = undo(inserted);
  assert.deepEqual([...sourcesInHistory(undone)].sort(), ["a", "b"]);
  const other = commit(undone, rotatePages(undone.present, ["a:0"], 90));
  assert.deepEqual([...sourcesInHistory(other)].sort(), ["a"]);
});

test("sourcesInHistory: 저장 지점(saved)이 가리키는 원본도 모은다", () => {
  const withB = insertSource(S5, B, 0);
  // saved 만 b 를 가리키는 이력(present·past·future·base 는 a 뿐)
  const h = markSaved(createHistory(S5), withB);
  assert.deepEqual([...sourcesInHistory(h)].sort(), ["a", "b"]);
});

test("sourcesInHistory: past 가 가리키는 원본도 모은다", () => {
  const h1 = commit(createHistory(S5), insertSource(S5, B, 0));
  // 끼워 넣은 쪽을 모두 지워 present 는 b 를 가리키지 않는다 — past 만 가리킨다
  const h2 = commit(h1, deletePages(h1.present, ["b:0", "b:1"]));
  assert.deepEqual(Object.keys(h2.present.sources), ["a"]);
  assert.deepEqual([...sourcesInHistory(h2)].sort(), ["a", "b"]);
});

test("heldSourceBytes: 이력 어디든 가리키는 원본마다 바이트 수 한 번씩 — 실행 취소로 이력에만 남은 원본도 센다(과제 12 검토 Minor 9)", () => {
  const C = { id: "c", name: "c.pdf", byteLength: 5, pageCount: 1 };
  const inserted = commit(createHistory(S5), insertSource(S5, B, 2));
  const undone = undo(inserted);
  assert.deepEqual(Object.keys(undone.present.sources), ["a"], "present 에는 바탕만");
  assert.deepEqual(heldSourceBytes(undone).sort((x, y) => x - y), [7, 10]);
  const both = commit(inserted, insertSource(inserted.present, C, 0));
  assert.deepEqual(heldSourceBytes(both).sort((x, y) => x - y), [5, 7, 10], "같은 원본을 여러 상태가 가리켜도 한 번");
});
