// 과제 15 검토 B-8: 대화상자 Tab 가둠이 보는 "Tab 이 머무는 요소" 판정(tab-stop.ts — useDialogFocus 가 쓴다)
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTabStop } from "./tab-stop.ts";

const none = () => false;
const some = () => true;

test("꺼진 요소(꺼진 fieldset 안 포함)는 머물지 않는다", () => {
  assert.equal(isTabStop({ disabled: true, radio: null }, none), false);
  assert.equal(isTabStop({ disabled: true, radio: { name: "m", checked: true } }, some), false);
});

test("라디오가 아닌 요소는 머문다", () => {
  assert.equal(isTabStop({ disabled: false, radio: null }, some), true);
});

test("라디오 묶음: 고른 것만 머물고, 고른 것이 없으면 모두 머문다. 이름 없는 라디오는 저마다 머문다", () => {
  assert.equal(isTabStop({ disabled: false, radio: { name: "m", checked: true } }, some), true);
  assert.equal(isTabStop({ disabled: false, radio: { name: "m", checked: false } }, some), false);
  assert.equal(isTabStop({ disabled: false, radio: { name: "m", checked: false } }, none), true);
  assert.equal(isTabStop({ disabled: false, radio: { name: "", checked: false } }, some), true);
});

test("묶음에 고른 것이 있는지는 그 이름으로 묻는다", () => {
  const asked: string[] = [];
  isTabStop({ disabled: false, radio: { name: "mode", checked: false } }, (name) => (asked.push(name), true));
  assert.deepEqual(asked, ["mode"]);
});
