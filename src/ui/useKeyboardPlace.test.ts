import { test } from "node:test";
import assert from "node:assert/strict";
import { openedStore } from "../app/test-support/object-fixtures.ts";
import { createDraftStore } from "./draft-store.ts";
import { inkKey } from "./useKeyboardPlace.ts";
import { KEYBOARD_INK_DISCARD_TEXT, KEYBOARD_INK_START_TEXT } from "../core/object-keys.ts";

function setup() {
  const store = openedStore();
  const said: string[] = [];
  const host = {
    store, draft: createDraftStore(), report: () => {}, status: (t: string) => void said.push(t),
    objects: { add: () => "obj-1", select: () => {}, blockReason: () => null },
  } as never;
  return { host, said, ref: { current: null } };
}

const key = (k: string) => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }) as KeyboardEvent;

test("키보드 그리기: 획을 시작할 때와 버릴 때 한 번씩 읽는다(검토 Minor 5)", () => {
  const { host, said, ref } = setup();
  assert.equal(inkKey(key("Enter"), host, ref), true);
  assert.deepEqual(said, [KEYBOARD_INK_START_TEXT]);
  inkKey(key("ArrowRight"), host, ref);
  assert.deepEqual(said, [KEYBOARD_INK_START_TEXT], "펜 옮기기는 읽지 않는다(덧그리기로 보인다 — 도배하지 않게)");
  assert.equal(inkKey(key("Escape"), host, ref), true);
  assert.deepEqual(said, [KEYBOARD_INK_START_TEXT, KEYBOARD_INK_DISCARD_TEXT]);
  assert.equal(ref.current, null);
});
