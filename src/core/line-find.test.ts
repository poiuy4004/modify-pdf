import { test } from "node:test";
import assert from "node:assert/strict";
import { findInLine, replaceInLine } from "./line-find.ts";

test("줄 안 찾기는 화면 찾기와 같이 접는다(대소문자·NFC·공백 묶음·가운뎃점)", () => {
  // 공백 둘은 접은 본문에서 한 칸이지만 자리는 원래 글의 [4, 8) — 두 공백을 모두 덮는다
  assert.deepEqual(findInLine("Hello  World", "o w"), [[4, 8]]);
  assert.deepEqual(findInLine("가나다 가나다", "나다"), [[1, 3], [5, 7]]);
  assert.deepEqual(findInLine("abc", ""), []);
  assert.deepEqual(findInLine("abc", "   "), [], "공백만 든 찾을 말은 접으면 빈 말");
  assert.deepEqual(findInLine("ABC", "b"), [[1, 2]]);
  assert.deepEqual(findInLine("값•값", "·"), [[1, 2]], "글머리 • 는 가운뎃점으로 접힌다(화면 찾기와 같다)");
  assert.deepEqual(findInLine("ΟΔΟΣ", "οδος"), [[0, 4]], "끝 시그마 ς 는 σ 로");
});

test("자리는 줄 글의 UTF-16 자리다: 결합 문자·서로게이트 쌍·한글 NFD", () => {
  assert.deepEqual(findInLine("café!", "café"), [[0, 5]], "결합 부호까지 덮는다");
  assert.deepEqual(findInLine("café!", "!"), [[5, 6]]);
  assert.deepEqual(findInLine("a😀b😀", "b😀"), [[3, 6]]);
  assert.deepEqual(findInLine("a😀b😀", "😀"), [[1, 3], [4, 6]]);
  // NFD 자모 셋(ㅎ ㅏ ㄴ)이 음절 하나로 접힌다 — 자리는 자모 셋을 모두 덮는다
  assert.deepEqual(findInLine("한글", "한글"), [[0, 4]]);
  assert.deepEqual(findInLine("한글", "글"), [[3, 4]]);
});

test("묶음의 일부에만 맞는 일치는 버린다(바꿀 자리를 확신할 수 없다)", () => {
  // é(e + 결합 부호)에서 e 만 찾으면 접은 본문 "é" 에 e 가 없다 — 화면 찾기도 찾지 않는다
  assert.deepEqual(findInLine("café", "e"), []);
  // 터키어 İ 는 소문자로 접으면 두 글자(i + 윗점)다. "i" 는 그 앞 절반에만 맞는다 — 화면 찾기는 İ 전체를 강조하지만 줄 안 찾기는 버린다
  assert.deepEqual(findInLine("İx", "i"), []);
  assert.deepEqual(findInLine("İxi", "i"), [[2, 3]], "버린 뒤에도 다음 자리부터 계속 찾는다");
  assert.deepEqual(findInLine("İx", "i̇x"), [[0, 2]], "묶음 전체에 맞으면 받는다");
  // 버린 일치 뒤에는 일치 끝부터 다시 찾는다(화면 찾기와 같다 — 과제 7 재검토 r1). 접은 본문 "i̇i̇i" 에서 0 의 일치(İ + 다음 İ 의 앞 절반)를
  // 버린 뒤 한 칸 뒤(k+1)부터 찾으면 [1, 3) 을 찾지만, 화면 찾기는 그 겹친 자리를 건너뛴다
  assert.deepEqual(findInLine("İİi", "i̇i"), []);
});

test("겹치는 일치는 앞에서부터 하나만(화면 찾기와 같다), 줄을 넘지 않는다", () => {
  assert.deepEqual(findInLine("aaaa", "aa"), [[0, 2], [2, 4]]);
  assert.deepEqual(findInLine("aaa", "aa"), [[0, 2]]);
  assert.deepEqual(findInLine("ab", "abc"), []);
});

test("오른쪽부터 갈아 끼운다", () => {
  assert.equal(replaceInLine("aXbXc", [[1, 2], [3, 4]], "YY"), "aYYbYYc");
  assert.equal(replaceInLine("aXbXc", [[3, 4], [1, 2]], ""), "abc", "곳의 차례와 무관하다");
  assert.equal(replaceInLine("abc", [], "Z"), "abc");
  const text = "Hello  World";
  assert.equal(replaceInLine(text, findInLine(text, "o w"), "0-W"), "Hell0-World");
});
