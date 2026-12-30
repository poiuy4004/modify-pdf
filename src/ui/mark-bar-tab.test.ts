import { test } from "node:test";
import assert from "node:assert/strict";
import { tabGoesToBar } from "./mark-bar-tab.ts";

// 가짜 요소: matches 는 [data-doc-pane] 만 안다
const el = (pane = false) => ({ matches: (s: string) => pane && s === "[data-doc-pane]" });
const key = (over: Partial<{ key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean; defaultPrevented: boolean }> = {}) => ({
  key: "Tab", shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, defaultPrevented: false, ...over,
});

test("tabGoesToBar: 문서 영역(선택이 있는 곳)에서의 Tab 만 막대로 — 다른 단추·패널·body 에서의 Tab 은 가로채지 않는다(키보드 덫 방지)", () => {
  assert.equal(tabGoesToBar(key(), el(true)), true, "문서 영역");
  assert.equal(tabGoesToBar(key(), el()), false, "머리 단추·속성 패널·body(막대 다음 차례 끝에서 떨어진 곳) 등 다른 곳");
  assert.equal(tabGoesToBar(key(), null), false);
  assert.equal(tabGoesToBar(key({ shiftKey: true }), el(true)), false, "Shift+Tab 은 그대로");
  assert.equal(tabGoesToBar(key({ key: "a" }), el(true)), false);
  assert.equal(tabGoesToBar(key({ metaKey: true }), el(true)), false);
  assert.equal(tabGoesToBar(key({ defaultPrevented: true }), el(true)), false);
});
