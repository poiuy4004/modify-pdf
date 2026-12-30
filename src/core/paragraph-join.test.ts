import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PARAGRAPH_CHARS } from "./paragraph-limits.ts";
import { cleanParagraphText, joinLines } from "./paragraph-join.ts";

test("joinLines(D16): CJK 끼리는 붙이고, 하이픈 + 라틴 소문자는 하이픈을 빼고 붙이고, 그 밖은 공백 하나", () => {
  assert.equal(joinLines(["문단을 다시 나", "눈다"]), "문단을 다시 나눈다");
  assert.equal(joinLines(["a re-", "flow of text"]), "a reflow of text");
  assert.equal(joinLines(["first line", "second line"]), "first line second line");
  assert.equal(joinLines(["끝 A", "가나"]), "끝 A 가나"); // 한쪽만 CJK 면 공백
  assert.equal(joinLines(["well-", "Known"]), "well- Known"); // 대문자 앞 하이픈은 둔다
  assert.equal(joinLines(["가나。", "다라"]), "가나。 다라"); // 문장 부호는 CJK 범위가 아니다 — 공백(사용자가 고친다)
});

test("joinLines: 줄 끝에 공백이 있는 한글 줄도 공백은 하나만 낸다(조정자 판정)", () => {
  assert.equal(joinLines(["가나 ", "다라"]), "가나 다라");
  assert.equal(joinLines(["가나   ", "  다라"]), "가나 다라");
});

test("joinLines: 빈 줄은 건너뛰고 줄 앞뒤 공백을 걷는다", () => {
  assert.equal(joinLines([" a ", "", "b"]), "a b");
  assert.equal(joinLines([]), "");
});

test("cleanParagraphText(D21): 줄바꿈·탭 → 공백, 제어 문자 제거, 공백 연속 접기, 앞뒤 공백 제거, 상한", () => {
  assert.deepEqual(cleanParagraphText("  a\r\nb\t\tc\u0007  d "), { text: "a b c d", clipped: false });
  const long = cleanParagraphText("가".repeat(MAX_PARAGRAPH_CHARS + 5));
  assert.equal(long.clipped, true);
  assert.equal(long.text.length, MAX_PARAGRAPH_CHARS);
});

test("cleanParagraphText: 이미 정리된 글은 그대로(멱등)", () => {
  const once = cleanParagraphText("a  b\nc").text;
  assert.equal(cleanParagraphText(once).text, once);
});
