// 채우기 셈을 저장 알림·세부로(5단계 C 과제 10 — D22·D31). 셈과 깃발뿐이라 칸 값·이름이 없다(GC21). 화면 문구는 app/form-download-text.ts.
import type { BuildDetail, BuildNotice } from "./build-notices.ts";
import type { FormFillReport } from "./form-fill.ts";
import type { FormFinishReport } from "./form-finish.ts";

export interface FormBuildCounts {
  filled: number; substitute: number; skipped: number; undrawable: number; scripted: number; scrubbed: number;
  /** 칸 굳히기(과제 11): 굳힌 칸·모양이 없어 못 그린 칸·남긴 서명 칸, stale·flattenStopped 는 0|1 깃발 */
  flattened: number; flattenLost: number; signaturesKept: number; stale: number; flattenStopped: number;
}

/**
 * form-filled: 채운·대체·채우지 못한·지워진 칸이 하나라도 있다(채운 셈은 지우기로 빠진 칸을 뺀 값 — D31). form-xfa-removed: 채워서 /XFA 를 뺐다(D14).
 * form-flattened: 굳힌·못 그린 칸이 있거나 칸 걸음이 다 돌지 못해 굳히지 못했다(서명 칸만 남긴 것은 알리지 않는다). forms 는 셈이 하나라도 0 이 아닐 때만. 스크립트 줄은 빼고 남은 채운 칸이 있을 때만(D22)
 */
export function formNotices(fill: FormFillReport, finish: FormFinishReport): { notices: BuildNotice[]; forms?: FormBuildCounts } {
  const filled = fill.filled - finish.subtracted.filled, substitute = fill.substitute - finish.subtracted.substitute;
  const counts: FormBuildCounts = {
    filled, substitute, skipped: fill.skipped, undrawable: fill.undrawable, scripted: filled + substitute > 0 ? fill.scripted : 0, scrubbed: finish.scrubbed,
    flattened: finish.flatten.flattened, flattenLost: finish.flatten.lost, signaturesKept: finish.flatten.signaturesKept,
    stale: finish.flatten.stale ? 1 : 0, flattenStopped: finish.flatten.stopped ? 1 : 0,
  };
  const notices: BuildNotice[] = [];
  if (filled + substitute + counts.skipped + counts.undrawable + counts.scrubbed > 0) notices.push("form-filled");
  if (counts.flattened + counts.flattenLost + counts.flattenStopped > 0) notices.push("form-flattened");
  if (fill.xfaRemoved || finish.flatten.xfaRemoved) notices.push("form-xfa-removed");
  return Object.values(counts).some((n) => n !== 0) ? { notices, forms: counts } : { notices };
}

/** buildDocument 의 알림 모음에 양식 알림·세부를 더한다(build.ts 걸이 한 줄) */
export function withFormNotices(out: { notices: BuildNotice[]; detail: BuildDetail }, report: { readonly forms: FormFillReport; readonly formsFinish: FormFinishReport }): { notices: BuildNotice[]; detail: BuildDetail } {
  const f = formNotices(report.forms, report.formsFinish);
  return { notices: [...out.notices, ...f.notices], detail: f.forms === undefined ? out.detail : { ...out.detail, forms: f.forms } };
}
