import { test } from "node:test";
import assert from "node:assert/strict";
import { foldText, itemAt, prepareText } from "./find-text.ts";

test("foldText: NFC, 소문자, ς → σ", () => {
  assert.equal(foldText("ABC"), "abc");
  assert.equal(foldText("한".normalize("NFD")), "한");
  assert.equal(foldText("ΟΔΟΣ"), "οδοσ");
});

test("prepareText: 접은 본문과 위치 대응표(공백 묶음·줄 끝·맨 앞 공백)", () => {
  const p = prepareText([
    { str: " A  b", hasEOL: true },
    { str: "C", hasEOL: false },
  ]);
  assert.equal(p.text, "a b c");
  assert.deepEqual([...p.from], [1, 2, 4, 5, 5]);
  assert.deepEqual([...p.to], [2, 3, 5, 5, 6]);
  assert.deepEqual([...p.itemStarts], [0, 5, 6]);
});

test("prepareText: NFD 자모 묶음은 음절 하나로, 원래 [시작, 끝)을 가리킨다", () => {
  const p = prepareText([{ str: "x한".normalize("NFD"), hasEOL: false }]);
  assert.equal(p.text, "x한");
  assert.deepEqual([...p.from], [0, 1]);
  assert.deepEqual([...p.to], [1, 4]);
});

test("itemAt: 빈 항목을 건너 그 글자가 든 항목을 찾는다", () => {
  const starts = Int32Array.from([0, 0, 1, 1, 3]); // 항목: '', 'x', '', 'yz'
  assert.equal(itemAt(starts, 0, false), 1);
  assert.equal(itemAt(starts, 1, false), 3);
  assert.equal(itemAt(starts, 1, true), 1);
  assert.equal(itemAt(starts, 3, true), 3);
});

test("가운뎃점 변종 9종은 · 로 접는다(길이 그대로)", () => {
  for (const dot of ["·", "ᆞ", "ㆍ", "・", "･", "‧", "•", "∙", "․"]) assert.equal(foldText(`예${dot}적금`), "예·적금", dot);
});

test("⋅(U+22C5, 수학 점 연산자)는 가운뎃점으로 접지 않는다(표본에서 0건·수학 연산자 — 과제 13 Ruling)", () => {
  assert.equal(foldText("a⋅b"), "a⋅b");
  assert.equal(foldText("예⋅적금"), "예⋅적금");
});

test("종성 자모는 받침 없는 완성 음절(LV) 뒤에서 묶이고, 받침 있는 음절(LVT) 뒤에서는 묶이지 않는다(과제 13 검토 2)", () => {
  // 가(U+AC00, LV) + ᆨ(U+11A8) → 한 묶음, NFC 로 각
  const lv = prepareText([{ str: "가\u11A8", hasEOL: false }]);
  assert.equal(lv.text, "각");
  assert.deepEqual([...lv.to], [2]);
  // 각(U+AC01, LVT) + ᆨ → 두 묶음(따로)
  const lvt = prepareText([{ str: "각\u11A8", hasEOL: false }]);
  assert.equal(lvt.text, "각\u11A8");
  assert.deepEqual([...lvt.to], [1, 2]);
  // 힣(U+D7A3, 마지막 LVT) 뒤도 묶지 않는다, 하(U+D558, LV) 뒤는 묶는다
  assert.equal(prepareText([{ str: "힣\u11A8", hasEOL: false }]).text.length, 2);
  assert.equal(prepareText([{ str: "하\u11AB", hasEOL: false }]).text, "한");
});

test("ᆞ(U+119E)는 초성 뒤에서만 앞 글자와 묶는다 — 완성 음절 뒤의 ᆞ 는 따로(가운뎃점)", () => {
  const p = prepareText([{ str: "가ᆞ나", hasEOL: false }]);
  assert.equal(p.text, "가·나");
  assert.deepEqual([...p.from], [0, 1, 2]);
  assert.deepEqual([...p.to], [1, 2, 3]);
  // 옛한글(초성 + ᆞ)은 한 글자 묶음
  const old = prepareText([{ str: "ᄒᆞᆫ", hasEOL: false }]);
  assert.deepEqual([...old.to], new Array(old.text.length).fill(3));
});

test("공백 뒤 결합 부호는 공백 묶음에 든다(공백 묶음이 깨지지 않음)", () => {
  assert.equal(prepareText([{ str: "a ́ b", hasEOL: false }]).text, "a b");
  assert.equal(prepareText([{ str: "a  ᆞb", hasEOL: false }]).text, "a ·b");
});
