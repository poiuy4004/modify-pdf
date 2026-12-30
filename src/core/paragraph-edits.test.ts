// src/core/paragraph-edits.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { createDocState, type DocState } from "./doc-state.ts";
import { ownedKey, type LineFontChoice } from "./glyph-font-key.ts";
import { lineEditsOn, putLineEdit } from "./line-edits.ts";
import { FONT_KEYS } from "./objects.ts";
import { isParagraphEdit, isParagraphEditList } from "./paragraph-edit-shape.ts";
import { dropParagraphEdit, putParagraphEdit, sameParagraphEdit } from "./paragraph-edit-ops.ts";
import { paragraphCounts, paragraphEditsKey, paragraphEditsOn, paragraphLines, toParagraphInput, type ParagraphEdit } from "./paragraph-edits.ts";

const P = "0123456789abcdef";
const state = (): DocState => createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 2 });
const edit = (lines: number[], text = "가 나", over: Partial<ParagraphEdit> = {}): ParagraphEdit =>
  ({ lines, prints: lines.map(() => P), text, verdict: { lines: lines.length, grown: 0, overlap: false }, ...over });

test("isParagraphEdit: 줄 둘 이상·겹침 없음·지문 수 같음·정리된 글·판정 정규형", () => {
  assert.equal(isParagraphEdit(edit([3, 4])), true);
  assert.equal(isParagraphEdit(edit([3])), false);
  assert.equal(isParagraphEdit(edit([3, 3])), false);
  assert.equal(isParagraphEdit({ ...edit([3, 4]), prints: [P] }), false);
  assert.equal(isParagraphEdit(edit([3, 4], "가  나")), false); // 공백 연속 — cleanParagraphText 와 다르다
  assert.equal(isParagraphEdit(edit([3, 4], "")), false);
  assert.equal(isParagraphEdit({ ...edit([3, 4]), extra: 1 }), false);
  assert.equal(isParagraphEdit(edit([3, 4], "가", { verdict: { lines: 0, grown: 0, overlap: false } })), false);
  assert.equal(isParagraphEdit(edit([3, 4], "가", { verdict: { lines: 2, grown: 0, overlap: false, added: 1 } })), false); // added 와 fontName 은 함께
});

test("isParagraphEdit: 글꼴 선택 ⇔ 새 글자(added·fontName)", () => {
  const font: LineFontChoice = { key: ownedKey(FONT_KEYS[0]!), tag: "fallback", name: "Noto Sans KR" };
  assert.equal(isParagraphEdit(edit([1, 2], "가", { font, verdict: { lines: 1, grown: 0, overlap: false, added: 1, fontName: "Noto Sans KR" } })), true);
  assert.equal(isParagraphEdit(edit([1, 2], "가", { font })), false);
});

test("putParagraphEdit: 첫 줄 오름차순, 겹치는 문단 편집을 갈고, 그 줄들의 줄 편집을 함께 없앤다(D10)", () => {
  let s = putLineEdit(state(), "s:0", { line: 4, print: P, text: "x", verdict: { tags: [], erased: 0, overflow: false } });
  s = putLineEdit(s, "s:0", { line: 9, print: P, text: "y", verdict: { tags: [], erased: 0, overflow: false } });
  s = putParagraphEdit(s, "s:0", edit([6, 7]));
  s = putParagraphEdit(s, "s:0", edit([3, 4, 5]));
  assert.deepEqual(paragraphEditsOn(s, "s:0").map((e) => e.lines[0]), [3, 6]);
  assert.deepEqual(lineEditsOn(s, "s:0").map((e) => e.line), [9]); // 4 는 접혀 사라졌다
  s = putParagraphEdit(s, "s:0", edit([5, 6])); // 두 문단에 걸친다 — 둘 다 갈린다
  assert.deepEqual(paragraphEditsOn(s, "s:0").map((e) => e.lines), [[5, 6]]);
  assert.deepEqual([...paragraphLines(paragraphEditsOn(s, "s:0"))], [5, 6]);
});

test("dropParagraphEdit: 없으면 같은 객체, 마지막을 빼면 쪽 키가 사라진다", () => {
  const s = putParagraphEdit(state(), "s:0", edit([3, 4]));
  assert.equal(dropParagraphEdit(s, "s:0", 9), s);
  assert.deepEqual(dropParagraphEdit(s, "s:0", 3).paragraphEdits, {});
});

test("열쇠·같음·입력 꼴·셈", () => {
  const a = edit([3, 4]), b = edit([3, 4]);
  assert.equal(sameParagraphEdit(a, b), true);
  assert.match(paragraphEditsKey([a, b]), /^p[0-9a-z]+\.p[0-9a-z]+$/);
  assert.equal(paragraphEditsKey([]), "");
  assert.equal(paragraphEditsKey([a]), paragraphEditsKey([a])); // 같은 객체 = 같은 열쇠
  assert.deepEqual(Object.keys(toParagraphInput(a)), ["lines", "prints", "text"]); // font 가 없으면 키도 없다
  assert.equal(isParagraphEditList([edit([6, 7]), edit([3, 4])]), false); // 첫 줄 오름차순이 아니다
  assert.equal(isParagraphEditList([edit([3, 4]), edit([4, 5])]), false); // 줄이 겹친다
  let s = putParagraphEdit(state(), "s:0", edit([3, 4], "가", { verdict: { lines: 3, grown: 1, overlap: true } }));
  s = putParagraphEdit(s, "s:1", edit([1, 2]));
  assert.deepEqual(paragraphCounts(s), { total: 2, fallback: 0, overlap: 1 });
});

test("paragraphCounts: fallback 은 대체 글꼴 꼬리표만 센다, 소유 글꼴은 세지 않는다", () => {
  const owned: LineFontChoice = { key: ownedKey(FONT_KEYS[0]!), tag: "imported", name: "x" };
  const fb: LineFontChoice = { key: ownedKey(FONT_KEYS[0]!), tag: "fallback", name: "Noto Sans KR" };
  const v = { lines: 1, grown: 0, overlap: false, added: 1, fontName: "n" };
  let s = putParagraphEdit(state(), "s:0", edit([1, 2], "가", { font: owned, verdict: v }));
  assert.equal(paragraphCounts(s).fallback, 0);
  s = putParagraphEdit(s, "s:1", edit([1, 2], "가", { font: fb, verdict: v }));
  assert.deepEqual(paragraphCounts(s), { total: 2, fallback: 1, overlap: 0 });
});

test("sameParagraphEdit: 글꼴이 다르면 다른 편집이다", () => {
  const f = (name: string): LineFontChoice => ({ key: ownedKey(FONT_KEYS[0]!), tag: "fallback", name });
  const v = { lines: 1, grown: 0, overlap: false, added: 1, fontName: "n" };
  const a = edit([3, 4], "가", { font: f("A"), verdict: v });
  assert.equal(sameParagraphEdit(a, edit([3, 4], "가", { font: f("A"), verdict: v })), true);
  assert.equal(sameParagraphEdit(a, edit([3, 4], "가", { font: f("B"), verdict: v })), false);
  assert.equal(sameParagraphEdit(a, edit([3, 4], "가", { verdict: { lines: 1, grown: 0, overlap: false } })), false);
});
