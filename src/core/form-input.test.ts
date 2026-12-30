import { test } from "node:test";
import assert from "node:assert/strict";
import { fitText, textLimit } from "./form-input.ts";
import { textField } from "./test-support/form-fields.ts";

test("fitText: MaxLen 은 UTF-16 단위, 서로게이트 반쪽을 남기지 않는다", () => {
  assert.deepEqual(fitText(textField({ maxLen: 3 }), "가나다라"), { text: "가나다", clipped: true });
  assert.deepEqual(fitText(textField({ maxLen: 3 }), "ab😀"), { text: "ab", clipped: true });
  assert.deepEqual(fitText(textField({ maxLen: 3 }), "abc"), { text: "abc", clipped: false });
});

test("fitText: 한 줄 칸은 줄바꿈을 공백 없이 뺀다, 여러 줄 칸은 둔다", () => {
  assert.equal(fitText(textField({}), "a\nb").text, "ab");
  assert.equal(fitText(textField({ multiline: true }), "a\nb").text, "a\nb");
});

test("fitText: 제어 문자(탭·U+007F 등)는 뺀다 — Helvetica 가 '?' 로, Noto 가 글리프 0 으로 그린다(개정 1 I18·탐침)", () => {
  assert.deepEqual(fitText(textField({}), "a\tb\u007fc\u0001"), { text: "abc", clipped: false });
  assert.equal(fitText(textField({ multiline: true }), "a\r\nb\tc").text, "a\nbc");
  assert.equal(fitText(textField({}), "a­b").text, "a­b"); // 소프트 하이픈은 WinAnsi 에 있다(탐침)
});

test("textLimit: MaxLen 없으면 FORM_TEXT_MAX", () => {
  assert.equal(textLimit(textField({})), 10_000);
  assert.equal(textLimit(textField({ maxLen: 5 })), 5);
});

test("fitText: 단독 \\r 은 줄바꿈으로, U+0085·U+009F 는 뺀다", () => {
  assert.equal(fitText(textField({ multiline: true }), "a\rb").text, "a\nb");
  assert.equal(fitText(textField({}), "a\u0085b\u009fc").text, "abc");
});
