// 5단계 C 과제 10 — D22: 내려받기 요약의 양식 줄.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formFillText, formFlattenText, FORM_XFA_TEXT, ZERO_FORMS } from "./form-download-text.ts";
import { noticeLines } from "./download-text.ts";
import { EMPTY_DETAIL } from "../engine/build-notices.ts";

const ZERO = ZERO_FORMS; // 손으로 쓴 0 묶음은 과제 11 이 FormBuildCounts 에 필드를 더할 때 typecheck 가 깨진다(개정 2 m4)
test("요약: 채운 칸(대체 포함 합)·대체 글꼴·채우지 못한 칸·지워진 칸·스크립트(D22)", () => {
  assert.equal(formFillText({ ...ZERO, filled: 1, substitute: 2, skipped: 1, undrawable: 1, scripted: 1, scrubbed: 1 }),
    "칸 3개를 채웠습니다 · 대체 글꼴로 채운 칸 2개 — 이 앱이 만든 모양으로 보입니다 · 채우지 못한 칸 1개(문서와 맞지 않는 값) · 그릴 수 없는 글자가 있어 채우지 못한 칸 1개 · 채운 칸 1개의 값이 [찾은 것 지우기]로 지워졌습니다 · 칸의 스크립트는 실행하지 않았습니다(1개).");
  assert.equal(FORM_XFA_TEXT, "XFA 를 쓰는 프로그램에서는 채운 값이 보이지 않을 수 있어 XFA 를 뺐습니다.");
});
test("요약: 셈이 0 인 부분은 내지 않는다", () => {
  assert.equal(formFillText({ ...ZERO, skipped: 2 }), "채우지 못한 칸 2개(문서와 맞지 않는 값).");
  assert.equal(formFillText(ZERO), ""); // 모두 0 이면 빈 글 → noticeLines 가 줄을 내지 않는다(개정 2 N5)
});
test("noticeLines: 빈 문구 줄은 거르고, forms 가 없는 옛 detail 은 0 으로 읽는다", () => {
  const nameOf = () => "";
  assert.deepEqual(noticeLines(["form-filled"], EMPTY_DETAIL, nameOf), []);
  assert.deepEqual(noticeLines(["form-filled", "form-xfa-removed"], { ...EMPTY_DETAIL, forms: { ...ZERO, filled: 2 } }, nameOf), ["칸 2개를 채웠습니다.", FORM_XFA_TEXT]);
});

test("요약: 굳힌 칸 — 못 그린 칸·낡은 모양·서명 칸·너무 커서 굳히지 못함", () => {
  assert.equal(formFlattenText({ ...ZERO, flattened: 9, flattenLost: 1, signaturesKept: 1, stale: 1, flattenStopped: 0 }),
    "칸 9개를 쪽 내용으로 굳혔습니다 · 모양이 없어 굳히지 못한 칸 1개 · 뷰어가 양식 칸 모양을 다시 그리게 한 문서라, 굳힌 모양이 입력한 값과 다를 수 있습니다 · 서명 칸 1개는 굳히지 않고 남겼습니다.");
  assert.equal(formFlattenText({ ...ZERO, flattenStopped: 1 }), "양식이 너무 커서 굳히지 못했습니다.");
  assert.equal(formFlattenText(ZERO), "");
});
