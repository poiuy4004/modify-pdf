// 5단계 C 과제 10 — 개정 2 N5: 나누기 조각의 양식 셈을 더한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeFormCounts } from "./split-forms.ts";
import { ZERO_FORMS } from "./form-download-text.ts";
import { mergeNotices } from "./split-text.ts";
import { EMPTY_DETAIL } from "../engine/build-notices.ts";

test("mergeFormCounts: 두 조각의 셈 합, 한쪽이 없으면 다른 쪽, 둘 다 없으면 undefined", () => {
  assert.deepEqual(mergeFormCounts({ ...ZERO_FORMS, filled: 1, skipped: 1 }, { ...ZERO_FORMS, filled: 2, scrubbed: 1 }), { ...ZERO_FORMS, filled: 3, skipped: 1, scrubbed: 1 });
  assert.deepEqual(mergeFormCounts(undefined, { ...ZERO_FORMS, filled: 2 }), { ...ZERO_FORMS, filled: 2 });
  assert.equal(mergeFormCounts(undefined, undefined), undefined);
});

test("mergeNotices: 조각들의 detail.forms 를 더하고, 아무 조각에도 없으면 칸이 없다", () => {
  const a = { notices: ["form-filled" as const], detail: { ...EMPTY_DETAIL, forms: { ...ZERO_FORMS, filled: 1 } } };
  const b = { notices: [], detail: { ...EMPTY_DETAIL, forms: { ...ZERO_FORMS, filled: 2, skipped: 1 } } };
  assert.deepEqual(mergeNotices([a, b]).detail.forms, { ...ZERO_FORMS, filled: 3, skipped: 1 });
  assert.equal(Object.hasOwn(mergeNotices([{ notices: [], detail: EMPTY_DETAIL }]).detail, "forms"), false);
});

test("고침 M2: scripted 는 조각 중 최댓값(같은 바탕 문서의 스크립트 칸 수 — 더하면 부푼다)", () => {
  assert.equal(mergeFormCounts({ ...ZERO_FORMS, filled: 1, scripted: 2 }, { ...ZERO_FORMS, filled: 1, scripted: 2 })?.scripted, 2);
});
