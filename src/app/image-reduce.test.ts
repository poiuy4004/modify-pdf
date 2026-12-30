// 5단계 A 과제 5: 기존 그림 편집의 상태 전이(image-commit·image-revert·image-select)와 고름 정리.
import { test } from "node:test";
import assert from "node:assert/strict";
import { imageEditOf, imageEditsOn, type ImageEdit } from "../core/image-edits.ts";
import { deletePages } from "../core/page-ops.ts";
import { EMPTY_OBJECT_SELECTION } from "./app-store.ts";
import { isImageAction } from "./image-reduce.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { openedStore, presentOf, rect } from "./test-support/object-fixtures.ts";
import { addObject } from "../core/object-ops.ts";

const PRINT = "0123456789abcdef";
const moved = (draw: number, dx = 10): ImageEdit => ({ draw, print: PRINT, delta: [1, 0, 0, 1, dx, 0] });

function setup(viewOnly = false) {
  const store = openedStore(makeOpenDoc({ sourceId: "a", pageCount: 3, viewOnly: viewOnly ? "normalize-failed" : null }));
  const page = presentOf(store).order[0]!;
  return { store, page };
}

test("isImageAction: 그림 동작만 참", () => {
  assert.equal(isImageAction({ type: "undo" }), false);
});

test("image-commit: 지금 상태가 expected 일 때만 이력 한 칸", () => {
  const { store, page } = setup();
  const before = presentOf(store);
  store.dispatch({ type: "image-commit", page, edit: moved(0), expected: before });
  const after = presentOf(store);
  assert.notEqual(after, before);
  assert.deepEqual(imageEditOf(after, page, 0), moved(0));
  assert.equal(store.getState().doc!.history.past.length, 1);
  // 그 사이 상태가 바뀌었으면(expected 가 옛 상태) 버린다
  store.dispatch({ type: "image-commit", page, edit: moved(1), expected: before });
  assert.equal(presentOf(store), after);
});

test("image-commit: 같은 내용이면 빈 칸을 만들지 않고, 꼴이 틀리거나 원본 쪽이 아니면 버린다", () => {
  const { store, page } = setup();
  store.dispatch({ type: "image-commit", page, edit: moved(0), expected: presentOf(store) });
  const once = presentOf(store);
  store.dispatch({ type: "image-commit", page, edit: moved(0), expected: once });
  assert.equal(presentOf(store), once);
  store.dispatch({ type: "image-commit", page, edit: { draw: 0, print: PRINT, delta: [1, 0, 0, 1, 0, 0] }, expected: once });
  assert.equal(presentOf(store), once);
  store.dispatch({ type: "image-commit", page: "없는 쪽", edit: moved(0), expected: once });
  assert.equal(presentOf(store), once);
});

test("image-commit: 보기 전용 문서는 받지 않는다(commitBlocked)", () => {
  const { store, page } = setup(true);
  const before = presentOf(store);
  store.dispatch({ type: "image-commit", page, edit: moved(0), expected: before });
  assert.equal(presentOf(store), before);
});

test("image-revert: 그 그리기의 편집을 없앤다. 없으면 그대로", () => {
  const { store, page } = setup();
  store.dispatch({ type: "image-commit", page, edit: moved(0), expected: presentOf(store) });
  const withEdit = presentOf(store);
  store.dispatch({ type: "image-revert", page, draw: 3, expected: withEdit });
  assert.equal(presentOf(store), withEdit);
  store.dispatch({ type: "image-revert", page, draw: 0, expected: withEdit });
  assert.deepEqual(imageEditsOn(presentOf(store), page), []);
  assert.equal(store.getState().doc!.history.past.length, 2);
});

test("image-select 는 개체 고름을 비우고, 개체 고름은 그림 고름을 비운다", () => {
  const { store, page } = setup();
  const next = addObject(presentOf(store), page, "obj-1", rect());
  store.dispatch({ type: "commit", next });
  store.dispatch({ type: "object-select", page, ids: ["obj-1"] });
  store.dispatch({ type: "image-select", sel: { page, draw: 2 } });
  assert.deepEqual(store.getState().imageSel, { page, draw: 2 });
  assert.equal(store.getState().objectSel, EMPTY_OBJECT_SELECTION);
  store.dispatch({ type: "object-select", page, ids: ["obj-1"] });
  assert.equal(store.getState().imageSel, null);
  assert.deepEqual(store.getState().objectSel.ids, ["obj-1"]);
});

test("image-select: 원본 쪽이 아니면 받지 않고, null 은 고름을 푼다. 같은 고름이면 같은 상태", () => {
  const { store, page } = setup();
  const s0 = store.getState();
  store.dispatch({ type: "image-select", sel: { page: "없는 쪽", draw: 0 } });
  assert.equal(store.getState(), s0);
  store.dispatch({ type: "image-select", sel: { page, draw: 1 } });
  const s1 = store.getState();
  store.dispatch({ type: "image-select", sel: { page, draw: 1 } });
  assert.equal(store.getState(), s1);
  store.dispatch({ type: "image-select", sel: null });
  assert.equal(store.getState().imageSel, null);
});

test("고른 그림의 쪽이 지워지거나 문서를 놓으면 그림 고름을 비운다. 그림 편집은 고름을 남긴다", () => {
  const { store, page } = setup();
  store.dispatch({ type: "image-select", sel: { page, draw: 0 } });
  store.dispatch({ type: "image-commit", page, edit: moved(0), expected: presentOf(store) });
  assert.deepEqual(store.getState().imageSel, { page, draw: 0 });
  store.dispatch({ type: "commit", next: deletePages(presentOf(store), [page]) });
  assert.equal(store.getState().imageSel, null);
  store.dispatch({ type: "undo" });
  store.dispatch({ type: "image-select", sel: { page, draw: 0 } });
  store.dispatch({ type: "doc-released" });
  assert.equal(store.getState().imageSel, null);
});

test("넣기 도구로 바꾸면 그림 고름을 푼다", () => {
  const { store, page } = setup();
  store.dispatch({ type: "image-select", sel: { page, draw: 0 } });
  store.dispatch({ type: "tool", tool: "rect" });
  assert.equal(store.getState().imageSel, null);
});
