import { test } from "node:test";
import assert from "node:assert/strict";
import { formKeyOf } from "./form-keys.ts";

const k = (key: string, over: Partial<{ shiftKey: boolean; isComposing: boolean; keyCode: number }> = {}) => ({ key, shiftKey: false, isComposing: false, keyCode: 0, ...over });

test("formKeyOf: 조합 중에는 아무것도 가로채지 않는다 — 조합 ref·isComposing·keyCode 229 세 겹(IME, I10)", () => {
  assert.equal(formKeyOf(k("Enter", { isComposing: true }), false, false), null);
  assert.equal(formKeyOf(k("Tab", { isComposing: true }), false, false), null);
  assert.equal(formKeyOf(k("Enter", { keyCode: 229 }), false, false), null); // Safari 는 조합을 끝내는 Enter 에 isComposing 거짓·229
  assert.equal(formKeyOf(k("Enter"), true, false), null);                   // compositionstart~end 사이 ref
});

test("formKeyOf: 한 줄 칸 Enter = commit, 여러 줄 칸 Enter 는 줄바꿈(null), Tab·Shift+Tab, Esc = cancel", () => {
  assert.equal(formKeyOf(k("Enter"), false, false), "commit");
  assert.equal(formKeyOf(k("Enter"), false, true), null);
  assert.equal(formKeyOf(k("Tab"), false, true), "next");
  assert.equal(formKeyOf(k("Tab", { shiftKey: true }), false, false), "prev");
  assert.equal(formKeyOf(k("Escape"), false, false), "cancel");
});
