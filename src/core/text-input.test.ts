// 텍스트 상자에 들어갈 글 거르기(과제 15 수정 1회차 M4·M5)
import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_LINE_CHARS, MAX_SIGNATURE_CHARS, MAX_TEXT_BOX_CHARS } from "./limits.ts";
import { cleanBoxText, cleanLineText, cleanSignatureText, stripControls } from "./text-input.ts";

test("stripControls: 줄바꿈 밖의 C0·DEL·C1 제어 문자와 방향 제어 문자를 지우고, 탭은 공백 하나, \\r\\n·\\r 은 \\n", () => {
  assert.equal(stripControls("a\u0000b\u0007c\u001bd\u007fe\u0085f\u009fg"), "abcdefg");
  assert.equal(stripControls("가\t나\t\t다"), "가 나  다");
  assert.equal(stripControls("1\r\n2\r3\n4"), "1\n2\n3\n4");
  assert.equal(stripControls("보고서‮fdp.exe‎‏‪‫‬‭⁦⁧⁨⁩؜끝"), "보고서fdp.exe끝");
});

test("stripControls: ZWJ·ZWNJ·이체 선택자·결합 문자는 그대로(이모지·철자를 깨지 않는다 — 과제 7 줄 나눔과 같다)", () => {
  const keep = "👩‍💻 م‌ی 葛󠄀 ❤️ é 한";
  assert.equal(stripControls(keep), keep);
});

test("cleanBoxText: 상한을 넘으면 글자(grapheme)를 쪼개지 않고 자르고 clipped", () => {
  const ok = "가".repeat(MAX_TEXT_BOX_CHARS);
  assert.deepEqual(cleanBoxText(ok), { text: ok, clipped: false });
  assert.deepEqual(cleanBoxText(ok + "나"), { text: ok, clipped: true });
  const emoji = "a".repeat(MAX_TEXT_BOX_CHARS - 1) + "👩‍💻";
  const r = cleanBoxText(emoji);
  assert.equal(r.clipped, true);
  assert.equal(r.text, "a".repeat(MAX_TEXT_BOX_CHARS - 1));
  assert.deepEqual(cleanBoxText("a\u0000".repeat(MAX_TEXT_BOX_CHARS)), { text: "a".repeat(MAX_TEXT_BOX_CHARS), clipped: false }, "거른 뒤 길이로 센다");
});

test("cleanSignatureText(과제 17): 같은 걷기(제어·방향 문자) + 줄바꿈·탭은 공백 하나(한 줄 서명) + 글자 단위로 60자 상한", () => {
  assert.equal(MAX_SIGNATURE_CHARS, 60);
  assert.deepEqual(cleanSignatureText("홍\u202e길\u0000동"), { text: "홍길동", clipped: false });
  assert.deepEqual(cleanSignatureText("홍\r\n길\n동\t님"), { text: "홍 길 동 님", clipped: false });
  assert.deepEqual(cleanSignatureText("가".repeat(61)), { text: "가".repeat(60), clipped: true });
  const family = "👨‍👩‍👧";
  const r = cleanSignatureText("a".repeat(59) + family);
  assert.deepEqual(r, { text: "a".repeat(59), clipped: true }, "이모지 묶음을 쪼개지 않는다");
  assert.deepEqual(cleanSignatureText(""), { text: "", clipped: false });
});

test("cleanLineText(4단계 A): 한 줄 — 줄바꿈 하나하나가 공백 한 칸, 결합 문자·ZWJ 는 남기고, 상한에서 글자를 쪼개지 않는다", () => {
  assert.deepEqual(cleanLineText("a\n\nb"), { text: "a  b", clipped: false });
  assert.deepEqual(cleanLineText("e\u0301 👩\u200d💻"), { text: "e\u0301 👩\u200d💻", clipped: false });
  assert.deepEqual(cleanLineText(""), { text: "", clipped: false });
  const exact = "가".repeat(MAX_LINE_CHARS);
  assert.deepEqual(cleanLineText(exact), { text: exact, clipped: false });
  // 상한 직전에서 결합 글자가 걸치면 그 글자 전체를 뺀다
  const cut = cleanLineText(`${"x".repeat(MAX_LINE_CHARS - 1)}e\u0301`);
  assert.equal(cut.text, "x".repeat(MAX_LINE_CHARS - 1));
  assert.equal(cut.clipped, true);
});
