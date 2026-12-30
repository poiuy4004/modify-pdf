import { test } from "node:test";
import assert from "node:assert/strict";
import { isLineEdit, type LineEdit, type LineVerdict } from "../core/line-edits.ts";
import type { LineInfo, LinePageInfo } from "../core/line-info.ts";
import { recheck } from "./line-recheck.ts";

const PRINT = "0000000000000001";
const font = { key: "owned:sans-400", tag: "fallback", name: "본고딕 보통" } as const;
const verdict = (added: number): LineVerdict => ({ tags: ["fallback"], erased: 0, overflow: false, added, fontName: "본고딕 보통" });
const edit: LineEdit = { line: 0, print: PRINT, text: "가나", font, verdict: verdict(2) };
const info = (v: LineVerdict | null): LinePageInfo => ({ block: null, lines: [{ line: 0, print: PRINT, verdict: v } as unknown as LineInfo] });

test("recheck: 판정이 같으면 같은 객체, 새 글자 수가 달라지면 added·fontName 을 이어받아 정규형을 지킨다(검토 I2)", () => {
  assert.equal(recheck([edit], info(verdict(2))).kept[0], edit);
  const next = recheck([edit], info(verdict(1))).kept[0]!;
  assert.equal(next.verdict.added, 1);
  assert.equal(next.verdict.fontName, "본고딕 보통");
  assert.deepEqual(next.font, font);
  assert.equal(isLineEdit(next), true);
});

test("recheck: 글꼴 갈래·added 가 사라진 새 판정이면 font 도 뺀다(정규형)", () => {
  const next = recheck([edit], info({ tags: ["shifted"], erased: 0, overflow: false })).kept[0]!;
  assert.equal(Object.hasOwn(next, "font"), false);
  assert.equal(isLineEdit(next), true);
});

test("recheck(조정자 판정): 새 판정에 added 가 있는데 편집의 font 와 맞지 않으면 편집을 통째로 뺀다", () => {
  const otherName = recheck([edit], info({ ...verdict(2), fontName: "본명조 보통" }));
  assert.deepEqual(otherName, { kept: [], dropped: 1 });
  const otherTag = recheck([edit], info({ ...verdict(2), tags: ["imported"] }));
  assert.deepEqual(otherTag, { kept: [], dropped: 1 });
  const { font: _f, ...noFont } = edit;
  const bare: LineEdit = { ...noFont, verdict: { tags: [], erased: 0, overflow: false } };
  assert.deepEqual(recheck([bare], info(verdict(1))), { kept: [], dropped: 1 });
});
