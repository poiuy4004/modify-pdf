// 내려받기 요약의 양식 줄(5단계 C 과제 10 — D22·D31, 개정 1 I4). 셈만 낸다 — 칸 값·칸 이름은 넣지 않는다(GC21).
// 0 인 부분은 내지 않고, 모두 0 이면 빈 글(noticeLines 가 빈 줄을 거른다 — 개정 2 N5).
import { formatCount as num } from "../core/format-count.ts";
import type { FormBuildCounts } from "../engine/form-notices.ts";

/** 모두 0 인 셈(옛 detail 에 forms 가 없으면 이것으로 읽는다). FormBuildCounts 에 필드를 더하면 여기도 더한다 */
export const ZERO_FORMS: FormBuildCounts = Object.freeze({ filled: 0, substitute: 0, skipped: 0, undrawable: 0, scripted: 0, scrubbed: 0, flattened: 0, flattenLost: 0, signaturesKept: 0, stale: 0, flattenStopped: 0 });

/** "form-filled" 의 문구 */
export function formFillText(c: FormBuildCounts): string {
  const parts = [
    c.filled + c.substitute > 0 ? `칸 ${num(c.filled + c.substitute)}개를 채웠습니다` : null,
    c.substitute > 0 ? `대체 글꼴로 채운 칸 ${num(c.substitute)}개 — 이 앱이 만든 모양으로 보입니다` : null,
    c.skipped > 0 ? `채우지 못한 칸 ${num(c.skipped)}개(문서와 맞지 않는 값)` : null,
    c.undrawable > 0 ? `그릴 수 없는 글자가 있어 채우지 못한 칸 ${num(c.undrawable)}개` : null,
    c.scrubbed > 0 ? `채운 칸 ${num(c.scrubbed)}개의 값이 [찾은 것 지우기]로 지워졌습니다` : null,
    c.scripted > 0 ? `칸의 스크립트는 실행하지 않았습니다(${num(c.scripted)}개)` : null,
  ].filter((p): p is string => p !== null);
  return parts.length === 0 ? "" : `${parts.join(" · ")}.`;
}

/** "form-xfa-removed" 의 문구 */
export const FORM_XFA_TEXT = "XFA 를 쓰는 프로그램에서는 채운 값이 보이지 않을 수 있어 XFA 를 뺐습니다.";

/** "form-flattened" 의 문구 — 굳힌 칸·못 그린 칸·낡은 모양 경고·남긴 서명 칸, 칸 걸음이 다 돌지 못해 굳히지 못한 경우 */
export function formFlattenText(c: FormBuildCounts): string {
  if (c.flattenStopped > 0) return "양식이 너무 커서 굳히지 못했습니다.";
  const parts = [
    c.flattened > 0 ? `칸 ${num(c.flattened)}개를 쪽 내용으로 굳혔습니다` : null,
    c.flattenLost > 0 ? `모양이 없어 굳히지 못한 칸 ${num(c.flattenLost)}개` : null,
    c.stale > 0 ? "뷰어가 양식 칸 모양을 다시 그리게 한 문서라, 굳힌 모양이 입력한 값과 다를 수 있습니다" : null,
    c.signaturesKept > 0 ? `서명 칸 ${num(c.signaturesKept)}개는 굳히지 않고 남겼습니다` : null,
  ].filter((p): p is string => p !== null);
  return parts.length === 0 ? "" : `${parts.join(" · ")}.`;
}
