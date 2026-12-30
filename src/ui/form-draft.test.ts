// 개정 1 I10: 조합 중 자르면 IME 가 깨진다
import { test } from "node:test";
import assert from "node:assert/strict";
import { draftText } from "./form-draft.ts";
import { textField } from "../core/test-support/form-fields.ts";

test("draftText: 조합 중이면 한도를 넘어도 그대로, 조합이 끝나면 자른다", () => {
  const f = textField({ maxLen: 2 });
  assert.deepEqual(draftText(f, "가나ㄷ", true), { text: "가나ㄷ", clipped: false });
  assert.deepEqual(draftText(f, "가나다", false), { text: "가나", clipped: true });
});
