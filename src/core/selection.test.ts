import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageId } from "./doc-state.ts";
import {
  EMPTY_SELECTION,
  actionTargets,
  orderedSelection,
  selectAll,
  selectOnly,
  selectRange,
  toggleSelection,
} from "./selection.ts";
import type { Selection } from "./selection.ts";

const O = ["p0", "p1", "p2", "p3", "p4"] as const;

function sel(ids: readonly PageId[], anchor: PageId | null): Selection {
  return { ids: new Set(ids), anchor };
}

/** 선택을 비교하기 쉬운 꼴로: 정렬한 쪽 목록과 기준 쪽 */
function plain(s: Selection): { ids: PageId[]; anchor: PageId | null } {
  return { ids: [...s.ids].sort(), anchor: s.anchor };
}

test("EMPTY_SELECTION: 쪽도 기준 쪽도 없다", () => {
  assert.deepEqual(plain(EMPTY_SELECTION), { ids: [], anchor: null });
});

test("selectOnly: 그 쪽 하나, 기준 쪽도 그 쪽", () => {
  assert.deepEqual(plain(selectOnly("p2")), { ids: ["p2"], anchor: "p2" });
});

test("toggleSelection: 없으면 더하고 있으면 뺀다. 기준 쪽은 방금 건드린 쪽(뺐어도)", () => {
  const added = toggleSelection(selectOnly("p2"), "p4");
  assert.deepEqual(plain(added), { ids: ["p2", "p4"], anchor: "p4" });
  const removed = toggleSelection(added, "p4");
  assert.deepEqual(plain(removed), { ids: ["p2"], anchor: "p4" });
});

test("toggleSelection: 입력 선택을 바꾸지 않는다", () => {
  const before = selectOnly("p2");
  toggleSelection(before, "p4");
  toggleSelection(before, "p2");
  assert.deepEqual(plain(before), { ids: ["p2"], anchor: "p2" });
});

test("toggleSelection: 빈 선택에서 더하기, 마지막 하나를 빼면 빈 선택(기준 쪽은 남는다)", () => {
  const one = toggleSelection(EMPTY_SELECTION, "p1");
  assert.deepEqual(plain(one), { ids: ["p1"], anchor: "p1" });
  assert.deepEqual(plain(toggleSelection(one, "p1")), { ids: [], anchor: "p1" });
});

test("selectRange: 기준 쪽부터 to 까지. 기준 쪽은 그대로라 범위를 늘렸다 줄였다 할 수 있다", () => {
  const down = selectRange(selectOnly("p1"), O, "p3", "p0");
  assert.deepEqual(plain(down), { ids: ["p1", "p2", "p3"], anchor: "p1" });
  const up = selectRange(down, O, "p0", "p0");
  assert.deepEqual(plain(up), { ids: ["p0", "p1"], anchor: "p1" });
  const back = selectRange(up, O, "p1", "p0");
  assert.deepEqual(plain(back), { ids: ["p1"], anchor: "p1" });
});

test("selectRange: 기준 쪽이 없으면 fallbackAnchor 가 기준 쪽이 된다", () => {
  assert.deepEqual(plain(selectRange(EMPTY_SELECTION, O, "p2", "p4")), { ids: ["p2", "p3", "p4"], anchor: "p4" });
});

test("selectRange: 범위 밖의 기존 선택(Ctrl 로 고른 쪽)은 푼다", () => {
  assert.deepEqual(plain(selectRange(sel(["p0", "p4"], "p4"), O, "p3", "p0")), { ids: ["p3", "p4"], anchor: "p4" });
});

test("selectRange: 기준 쪽이 지워져 order 에 없으면 fallbackAnchor 부터", () => {
  const order = ["p0", "p2", "p3", "p4"];
  assert.deepEqual(plain(selectRange(sel(["p1"], "p1"), order, "p4", "p2")), { ids: ["p2", "p3", "p4"], anchor: "p2" });
});

test("selectRange: 순서가 바뀐 뒤에는 지금 order 로 사이를 잰다", () => {
  const first = selectRange(selectOnly("p1"), O, "p3", "p0");
  const moved = ["p3", "p0", "p4", "p1", "p2"];
  // p1 이 4번째 자리로 갔다: p1 에서 p3 까지는 이제 p3·p0·p4·p1
  assert.deepEqual(plain(selectRange(first, moved, "p3", "p0")), { ids: ["p0", "p1", "p3", "p4"], anchor: "p1" });
});

test("selectRange: to 가 기준 쪽이면 그 쪽 하나", () => {
  assert.deepEqual(plain(selectRange(sel(["p0", "p3"], "p2"), O, "p2", "p0")), { ids: ["p2"], anchor: "p2" });
});

test("selectRange: to 가 order 에 없으면 그대로(같은 객체)", () => {
  const s = selectOnly("p1");
  assert.equal(selectRange(s, O, "zz", "p0"), s);
});

test("selectRange: 기준 쪽도 fallbackAnchor 도 order 에 없으면 to 하나를 고르고 to 가 기준 쪽", () => {
  assert.deepEqual(plain(selectRange(sel(["zz"], "zz"), O, "p3", "yy")), { ids: ["p3"], anchor: "p3" });
});

test("selectRange: 한 장 문서", () => {
  assert.deepEqual(plain(selectRange(EMPTY_SELECTION, ["p0"], "p0", "p0")), { ids: ["p0"], anchor: "p0" });
});

test("selectAll: 모든 쪽, 기준 쪽은 첫 쪽. 빈 order 는 빈 선택", () => {
  assert.deepEqual(plain(selectAll(O)), { ids: [...O], anchor: "p0" });
  assert.deepEqual(plain(selectAll([])), { ids: [], anchor: null });
});

test("selectAll 뒤 토글: 그 쪽만 빠지고 기준 쪽은 그 쪽", () => {
  assert.deepEqual(plain(toggleSelection(selectAll(O), "p2")), { ids: ["p0", "p1", "p3", "p4"], anchor: "p2" });
});

test("orderedSelection: 문서 순서로", () => {
  assert.deepEqual(orderedSelection(sel(["p3", "p1"], null), O), ["p1", "p3"]);
  assert.deepEqual(orderedSelection(sel(["zz", "p4"], null), O), ["p4"]);
  assert.deepEqual(orderedSelection(EMPTY_SELECTION, O), []);
});

test("actionTargets: 선택이 없으면 지금 보는 쪽 하나", () => {
  assert.deepEqual(actionTargets(EMPTY_SELECTION, O, 2), ["p2"]);
});

test("actionTargets: 선택이 있으면 선택(문서 순서)", () => {
  assert.deepEqual(actionTargets(sel(["p4", "p0"], null), O, 2), ["p0", "p4"]);
});

test("actionTargets: 선택한 쪽이 모두 사라졌으면 지금 보는 쪽", () => {
  assert.deepEqual(actionTargets(sel(["zz"], "zz"), O, 1), ["p1"]);
});

test("actionTargets: 지금 쪽 자리가 범위 밖이면 가까운 쪽, 빈 문서는 빈 목록", () => {
  assert.deepEqual(actionTargets(EMPTY_SELECTION, O, 9), ["p4"]);
  assert.deepEqual(actionTargets(EMPTY_SELECTION, O, -1), ["p0"]);
  assert.deepEqual(actionTargets(EMPTY_SELECTION, O, Number.NaN), ["p0"]);
  assert.deepEqual(actionTargets(EMPTY_SELECTION, [], 0), []);
});
