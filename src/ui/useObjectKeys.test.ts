import { test } from "node:test";
import assert from "node:assert/strict";
import { runObjectKey, type KeyDeps } from "./useObjectKeys.ts";
import { NOT_SELECTED_TEXT } from "./object-focus-rules.ts";

function deps() {
  const log: string[] = [];
  const state = { objectSel: { page: "p", ids: ["a"] }, doc: { history: { present: { objects: { a: { kind: "shape" } } } } } };
  const d = {
    host: {
      store: { getState: () => state },
      objects: { blockReason: () => null, nudge: () => log.push("nudge"), remove: () => log.push("remove"), duplicate: () => log.push("duplicate"), select: () => log.push("select") },
    },
    announce: (t: string) => log.push(`announce:${t}`),
    onEdit: null,
    quietStatus: () => log.push("quiet"),
  } as unknown as KeyDeps;
  return { d, log };
}

test("화살표 자동 반복(repeat)은 옮기되 상태 알림(「바꿨습니다」)을 읽지 않는다 — 처음 누름만 읽어 도배하지 않는다", () => {
  const first = deps();
  assert.equal(runObjectKey({ type: "nudge", key: "ArrowLeft", big: false }, null, first.d, false), true);
  assert.deepEqual(first.log, ["nudge"]);
  const again = deps();
  assert.equal(runObjectKey({ type: "nudge", key: "ArrowLeft", big: false }, null, again.d, true), true);
  assert.deepEqual(again.log, ["nudge", "quiet"]);
});

test("반복이어도 옮기기가 아닌 명령(지우기)은 조용히 하지 않는다", () => {
  const { d, log } = deps();
  runObjectKey({ type: "remove" }, null, d, true);
  assert.deepEqual(log, ["remove"]);
});

test("지운 뒤 포커스만 간 이웃 개체(고르지 않음)에서 Delete·⌘D 는 지우지 않고 「고르지 않았다」고 읽는다(최종 검토 B.M4)", () => {
  const g = globalThis as { Element?: unknown };
  const had = g.Element;
  class El {
    getAttribute(n: string) { return n === "data-object-id" ? "b" : n === "data-object-page" ? "p" : null; }
    closest() { return this; }
  }
  g.Element = El;
  try {
    for (const cmd of [{ type: "remove" }, { type: "duplicate" }] as const) {
      const { d, log } = deps();
      (d.host.store.getState() as { objectSel: unknown }).objectSel = { page: null, ids: [] };
      assert.equal(runObjectKey(cmd, new El() as unknown as EventTarget, d, false), true);
      assert.deepEqual(log, [`announce:${NOT_SELECTED_TEXT}`]);
    }
    const { d, log } = deps();
    (d.host.store.getState() as { objectSel: unknown }).objectSel = { page: null, ids: [] };
    assert.equal(runObjectKey({ type: "remove" }, null, d, false), false); // 개체 요소가 아니면 그대로(가로채지 않음)
    assert.deepEqual(log, []);
  } finally {
    g.Element = had;
  }
});
