import { test } from "node:test";
import assert from "node:assert/strict";
import { focusPage, focusWidget, nextField, tabOrder } from "./form-order.ts";
import { summaryOf, stateFor } from "./test-support/form-fields.ts";

test("tabOrder: 쪽 순서를 따르고, 쪽 안은 /Tabs 없음 → 위→아래·왼→오른", () => {
  const s = summaryOf([["b", 0, [300, 700]], ["a", 0, [100, 700]], ["c", 0, [100, 500]], ["d", 1, [0, 0]]], { 0: null });
  assert.deepEqual(tabOrder(s, stateFor(2)).map((o) => o.field.name), ["a", "b", "c", "d"]);
});

test("tabOrder: 쪽을 뒤집으면 차례도 뒤집힌다, C 는 열 차례, S 는 /Annots 차례", () => {
  const s = summaryOf([["x", 0, [100, 700]], ["y", 1, [0, 0]]], { 0: null });
  assert.deepEqual(tabOrder(s, stateFor(2, [1, 0])).map((o) => o.field.name), ["y", "x"]);
  const c = summaryOf([["r1", 0, [300, 700]], ["l2", 0, [100, 500]], ["l1", 0, [100, 700]]], { 0: "C" });
  assert.deepEqual(tabOrder(c, stateFor(1)).map((o) => o.field.name), ["l1", "l2", "r1"]);
  const st = summaryOf([["p", 0, [300, 700]], ["q", 0, [100, 100]], ["r", 0, [200, 400]]], { 0: "S" });
  assert.deepEqual(tabOrder(st, stateFor(1)).map((o) => o.field.name), ["p", "q", "r"]);
});

test("tabOrder: 행은 먼저 묶고 행 안을 x 로 — 1.5pt 씩 어긋난 셋이 사슬로 엉키지 않는다(개정 1 M14)", () => {
  const s = summaryOf([["c", 0, [300, 703]], ["a", 0, [100, 700]], ["b", 0, [200, 701.5]], ["z", 0, [0, 600]]], { 0: null });
  // 맨 위(703)를 행 머리로, 머리와 2pt 안(701.5 → 같은 행, 700 → 3pt 라 다음 행)
  assert.deepEqual(tabOrder(s, stateFor(1)).map((o) => o.field.name), ["b", "c", "a", "z"]);
});

test("tabOrder: 막힌 칸·지워진 쪽의 칸·위젯 없는 칸은 빠진다", () => {
  const s = summaryOf([["a", 0, [0, 10]], ["b", 0, [0, 0]], ["gone", 1, [0, 0]]], { 0: null }, { b: { block: "read-only" } });
  assert.deepEqual(tabOrder(s, stateFor(2, [0])).map((o) => o.field.name), ["a"]);
  assert.deepEqual(tabOrder({ ...s, complete: false }, stateFor(2)), []);
});

test("nextField: 끝에서 처음으로 돌지 않는다(null — 브라우저 기본 Tab 으로 나간다)", () => {
  const s = summaryOf([["a", 0, [0, 10]], ["b", 0, [0, 0]]], { 0: null });
  const o = tabOrder(s, stateFor(1));
  assert.equal(nextField(o, "a", false)?.field.name, "b");
  assert.equal(nextField(o, "b", false), null);
  assert.equal(nextField(o, "a", true), null);
  assert.equal(nextField(o, "b", true)?.field.name, "a");
  assert.equal(nextField(o, null, false)?.field.name, "a");
  assert.equal(nextField(o, null, true)?.field.name, "b");
});

test("tabOrder: 다른 source 의 쪽은 빠진다", () => {
  const s = summaryOf([["a", 0, [0, 10]], ["b", 1, [0, 0]]], { 0: null });
  const st = stateFor(2);
  const mixed = { ...st, pages: { ...st.pages, "s:1": { kind: "source" as const, id: "s:1", source: "other", sourceIndex: 1, rotation: 0 as const } } };
  assert.deepEqual(tabOrder(s, mixed).map((o) => o.field.name), ["a"]);
});

test("tabOrder: 위쪽 y 차가 정확히 2.0pt 면 같은 행", () => {
  const s = summaryOf([["r", 0, [300, 700]], ["l", 0, [100, 698]]], { 0: null });
  assert.deepEqual(tabOrder(s, stateFor(1)).map((o) => o.field.name), ["l", "r"]);
});

// 최종 고침 A7: 여러 쪽 칸은 남은 첫 위젯 기준, 라디오 포커스는 고른 위젯(없으면 남은 첫 위젯)
const twoPages = (name: string, kind: "text" | "radio" = "text") => summaryOf([[name, 0, [0, 500]], ["mid", 1, [0, 600]]], { 0: null, 1: null }, {
  [name]: { kind, widgets: [{ page: 0, rect: [0, 500, 10, 510], onState: "A", annotIndex: 0 }, { page: 1, rect: [0, 700, 10, 710], onState: "B", annotIndex: 1 }] },
});

test("tabOrder: 첫 위젯의 쪽이 지워진 여러 쪽 칸도 남은 첫 위젯의 쪽·자리에서 Tab 차례에 남는다", () => {
  const s = twoPages("multi");
  assert.deepEqual(tabOrder(s, stateFor(2)).map((o) => [o.field.name, o.page, o.widget]), [["multi", "s:0", 0], ["mid", "s:1", 0]]);
  // 쪽 1(원본 0)을 지우면 둘째 위젯(쪽 2, 위쪽 y 710)이 기준 — mid(600)보다 위라 먼저
  assert.deepEqual(tabOrder(s, stateFor(2, [1])).map((o) => [o.field.name, o.page, o.widget]), [["multi", "s:1", 1], ["mid", "s:1", 0]]);
});

test("focusWidget: 라디오는 고른 위젯, 고른 것이 없거나 지운 쪽이면 남은 첫 위젯. 다른 칸은 남은 첫 위젯", () => {
  const r = twoPages("g", "radio").fields[0]!;
  const chose = (widget: number | null) => ({ g: { value: { kind: "radio", widget } as const, pages: [0, 1], sans: false } });
  assert.equal(focusWidget(r, chose(1), stateFor(2)), 1);
  assert.equal(focusWidget(r, chose(null), stateFor(2)), 0);
  assert.equal(focusWidget(r, {}, stateFor(2)), 0);
  assert.equal(focusWidget(r, chose(0), stateFor(2, [1])), 1); // 고른 위젯의 쪽을 지웠다
  assert.equal(focusWidget(twoPages("t").fields[0]!, {}, stateFor(2, [1])), 1);
  assert.equal(focusWidget(r, {}, stateFor(2, [])), null);
});

test("focusPage: 포커스를 받을 위젯(focusWidget)의 쪽으로 간다 — 여러 쪽 라디오는 고른 위젯의 쪽(R4)", () => {
  const r = twoPages("g", "radio").fields[0]!;
  const chose = (widget: number | null) => ({ g: { value: { kind: "radio", widget } as const, pages: [0, 1], sans: false } });
  assert.equal(focusPage(r, chose(1), stateFor(2)), 1); // tabOrder 의 기준 위젯은 쪽 1 이지만 고른 위젯은 쪽 2
  assert.equal(focusPage(r, chose(1), stateFor(2, [1, 0])), 0); // 쪽 순서를 바꾸면 그 자리
  assert.equal(focusPage(r, {}, stateFor(2)), 0);
  assert.equal(focusPage(r, chose(0), stateFor(2, [1])), 0); // 고른 위젯의 쪽을 지웠다 → 남은 첫 위젯의 쪽
  assert.equal(focusPage(r, {}, stateFor(2, [])), null);
});
