// 문단 입력란의 키 판단 시험(5단계 D 과제 14 — paragraph-editor-keys.ts)
import assert from "node:assert/strict";
import { test } from "node:test";
import { paragraphKey, pasteText } from "./paragraph-editor-keys.ts";

test("paragraphKey: 조합 중이 아닌 Enter = 끝내기, Escape = 취소", () => {
  assert.equal(paragraphKey({ key: "Enter", isComposing: false }, false), "finish"); // 줄바꿈은 없다(D22) — Shift+Enter 도 같다
  assert.equal(paragraphKey({ key: "Escape", isComposing: false }, false), "cancel");
  assert.equal(paragraphKey({ key: "a", isComposing: false }, false), "none");
});

test("paragraphKey: 조합의 세 겹 — ref 만 참이어도, isComposing 만 참이어도, keyCode 229 만이어도 Enter·Escape 는 입력기의 것", () => {
  assert.equal(paragraphKey({ key: "Enter", isComposing: false }, true), "none"); // ref 만 참(compositionstart~end 사이)
  assert.equal(paragraphKey({ key: "Enter", isComposing: true }, false), "none");
  assert.equal(paragraphKey({ key: "Enter", isComposing: false, keyCode: 229 }, false), "none");
  assert.equal(paragraphKey({ key: "Escape", isComposing: false }, true), "none"); // 조합 취소는 입력기가 한다
});

test("pasteText: 붙여 넣은 줄바꿈·탭은 공백", () => {
  assert.equal(pasteText("가나\r\n다라\n마\t바"), "가나 다라 마 바");
});
