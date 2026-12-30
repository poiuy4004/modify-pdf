import { test } from "node:test";
import assert from "node:assert/strict";
import { expectedText, judgeReadableEdit, norm, offPage, readableVerdictB } from "./line-readable-b.mjs";

const VIEW = [0, 0, 200, 200];
const glyph = (text, x, y = 100, w = 6) => ({ text, x, y, w });
const items = (s) => [{ str: s, hasEOL: false }];
/** 편집 하나의 입력: 글자층·pdftotext 를 한 덩이로 */
const input = (over = {}) => ({
  page: 0, line: 3, from: "Hello World", text: "Hello World", overflow: false, glyphs: null, view: VIEW,
  pdfjsBefore: "xx Hello World yy", items: items("xx Hello World yy"), layoutBefore: "xx Hello World yy", layoutAfter: "xx Hello World yy", rawAfter: "xx Hello World yy",
  ...over,
});

test("norm: 공백·부드러운 붙임표·폭 없는 공백(U+200B)을 뺀다", () => {
  assert.equal(norm("요소를 ​​변혁­하고"), "요소를변혁하고");
});

test("offPage: PDF.js 의 viewBox 규칙 — 원점이 위·아래·오른쪽 밖이거나 글자 끝(원점 + 폭)이 왼쪽 밖", () => {
  assert.equal(offPage(glyph("a", 199), VIEW), false);
  assert.equal(offPage(glyph("a", 200.5), VIEW), true);
  assert.equal(offPage(glyph("a", -5, 100, 6), VIEW), false);
  assert.equal(offPage(glyph("a", -7, 100, 6), VIEW), true);
  assert.equal(offPage(glyph("a", 10, 200.1), VIEW), true);
  assert.equal(offPage(glyph("a", 10, -0.1), VIEW), true);
});

test("expectedText: 쪽 밖 글자가 줄 끝이면 그만큼 뺀 글, 없으면 줄 글 그대로", () => {
  const line = [glyph("A", 180), glyph("B", 192), glyph("C", 204), glyph("D", 216)];
  assert.deepEqual(expectedText("A B CD", line, VIEW), { want: "AB", off: 2 });
  assert.deepEqual(expectedText("A B CD", line.slice(0, 2), VIEW), { want: "ABCD", off: 0 });
  // 쪽 밖 글자가 줄 끝이 아니면 쪽 안 글자만 이은 글
  const mid = [glyph("A", 10), glyph("B", 10, 250), glyph("C", 30)];
  assert.deepEqual(expectedText("ABC", mid, VIEW), { want: "AC", off: 1 });
});

test("judgeReadableEdit: PDF.js 글·앱 찾기·pdftotext(-layout) 모두 새 글이면 통과", () => {
  const r = judgeReadableEdit(input({ text: "Hallo World", items: items("xx Hallo World yy"), layoutAfter: "xx Hallo World yy" }));
  assert.deepEqual([r.pdfjs, r.find, r.poppler], [true, true, "pass"]);
});

test("judgeReadableEdit: 앱 찾기는 접기(소문자·NFC)를 거친 비교 — 글자층에 새 글이 없으면 PDF.js·찾기 모두 실패", () => {
  const r = judgeReadableEdit(input({ text: "Hallo World", items: items("xx Hello World yy"), layoutAfter: "xx Hallo World yy" }));
  assert.deepEqual([r.pdfjs, r.find], [false, false]);
});

test("judgeReadableEdit: U+200B 가 든 줄 글도 글자층(U+200B 없음)에서 찾는다", () => {
  const t = "요소를 ​​변혁하고, 지털디";
  const r = judgeReadableEdit(input({ from: "요소를 \u200b\u200b변혁하고, 디지털", text: t, items: items("요소를 변혁하고, 지털디"), pdfjsBefore: "요소를 변혁하고, 디지털", layoutBefore: "", layoutAfter: "", rawAfter: "" }));
  assert.deepEqual([r.pdfjs, r.find, r.origMissing], [true, true, false]);
});

test("judgeReadableEdit: 쪽 밖 글자는 빼고 견주며(건수), 엔진 넘침 표시와 함께 돌려준다", () => {
  const glyphs = [glyph("A", 180), glyph("B", 192), glyph("C", 204)];
  const r = judgeReadableEdit(input({ from: "ABC", text: "ABC", overflow: true, glyphs, items: items("ABx"), pdfjsBefore: "ABC", layoutBefore: "ABC", layoutAfter: "AB", rawAfter: "AB" }));
  assert.deepEqual([r.pdfjs, r.find, r.poppler, r.off, r.overflow], [true, true, "pass", 1, true]);
});

test("judgeReadableEdit: pdftotext 는 원본 -layout 에 원래 줄 글이 이어져 있던 편집만 판정하고, -layout 이 갈라도 -raw 가 이으면 통과", () => {
  const unchecked = judgeReadableEdit(input({ layoutBefore: "Hello\nxx World", layoutAfter: "" }));
  assert.equal(unchecked.poppler, "unchecked");
  const rescued = judgeReadableEdit(input({ layoutAfter: "Hello 2 World", rawAfter: "Hello World" }));
  assert.deepEqual([rescued.poppler, rescued.rawRescue], ["pass", true]);
  const failed = judgeReadableEdit(input({ layoutAfter: "Hello 2 World", rawAfter: "Hello 2 World" }));
  assert.equal(failed.poppler, "fail");
});

test("judgeReadableEdit: 줄 전부 지움(빈 글)은 견줄 글이 없어 empty", () => {
  assert.equal(judgeReadableEdit(input({ text: "" })).empty, true);
});

test("readableVerdictB: PDF.js·찾기·pdftotext(판정 대상) 실패는 통과 기준 실패, 쪽 밖·넘침 대조와 건수를 적는다", () => {
  const ok = { page: 0, line: 1, text: "a", empty: false, pdfjs: true, find: true, poppler: "pass", rawRescue: false, off: 0, overflow: false, origMissing: false };
  const off = { ...ok, line: 2, off: 3, overflow: true };
  const offNoFlag = { ...ok, line: 4, off: 1, overflow: false };
  const flagOnly = { ...ok, line: 5, overflow: true };
  const pass = readableVerdictB([{ label: "b-size", rows: [ok, off, offNoFlag, flagOnly, { ...ok, poppler: "unchecked" }, { ...ok, empty: true }] }]);
  assert.equal(pass.status, "PASS");
  assert.equal(pass.count, 6);
  assert.deepEqual(pass.off, { lines: 2, glyphs: 4, withOverflow: 1, withoutOverflow: 1, overflowNotOff: 1 });
  assert.deepEqual(pass.poppler, { checked: 4, unchecked: 1, rawRescued: 0 });
  const fail = readableVerdictB([{ label: "b-replace", rows: [{ ...ok, pdfjs: false }, { ...ok, line: 9, find: false }, { ...ok, line: 7, poppler: "fail" }] }]);
  assert.equal(fail.status, "FAIL");
  assert.deepEqual(fail.failures.map((f) => [f.page, f.line]), [[1, 1], [1, 9], [1, 7]]);
  assert.match(fail.failures[0].reason, /b-replace: PDF\.js 글자층에 새 글 없음/);
  assert.match(fail.failures[1].reason, /앱 찾기/);
  assert.match(fail.failures[2].reason, /pdftotext/);
  assert.equal(readableVerdictB([]).status, "NONE");
});
