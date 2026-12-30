import { test } from "node:test";
import assert from "node:assert/strict";
import { displayText, fieldFont, isSubstitute, needsSans } from "./form-font.ts";
import { textField } from "./test-support/form-fields.ts";

test("displayText·needsSans: 목록은 모든 선택지 라벨로 정한다 — 영문만 골라도 한글 라벨이 있으면 sans(개정 1 I3)", () => {
  const list = textField({ kind: "list", options: [{ value: "A", label: "A" }, { value: "E", label: "기타" }], original: { kind: "choice", values: [] } });
  assert.equal(displayText(list, { kind: "choice", values: ["A"] }), "A\n기타");
  assert.equal(needsSans(list, { kind: "choice", values: ["A"] }), true);
  const combo = textField({ kind: "combo", options: list.options, original: { kind: "choice", values: [] } });
  assert.equal(needsSans(combo, { kind: "choice", values: ["A"] }), false);
});

test("fieldFont: WinAnsi 면 같은 집안 표준 14, 아니면 sans-400", () => {
  assert.deepEqual(fieldFont("abc", { family: "times", bold: true, standard: true }), { kind: "standard", name: "Times-Bold" });
  assert.deepEqual(fieldFont("abc", { family: null, bold: false, standard: false }), { kind: "standard", name: "Helvetica" });
  assert.deepEqual(fieldFont("홍", { family: "courier", bold: false, standard: true }), { kind: "sans-400" });
});

test("isSubstitute: sans-400 이거나 원래 글꼴이 넣지 않은 표준 14 가 아니면 대체", () => {
  assert.equal(isSubstitute({ kind: "standard", name: "Helvetica" }, { family: "helvetica", bold: false, standard: true }), false);
  assert.equal(isSubstitute({ kind: "standard", name: "Times-Roman" }, { family: "times", bold: false, standard: false }), true);
  assert.equal(isSubstitute({ kind: "sans-400" }, { family: "helvetica", bold: false, standard: true }), true);
});
