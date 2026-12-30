// 나누기 조각들의 양식 셈 합치기(5단계 C 과제 10 — 개정 2 N5). split-text.ts mergeNotices 가 부른다.
import type { BuildDetail } from "../engine/build-notices.ts";
import type { FormBuildCounts } from "../engine/form-notices.ts";

/**
 * 필드별 합. 다만 scripted 는 조각마다 같은 바탕 문서의 스크립트 칸 수라 더하면 부풀어 Math.max(0|1 깃발 stale·flattenStopped 도 Math.max).
 * 한쪽이 없으면 다른 쪽, 둘 다 없으면 undefined
 */
export function mergeFormCounts(a?: FormBuildCounts, b?: FormBuildCounts): FormBuildCounts | undefined {
  if (a === undefined) return b;
  if (b === undefined) return a;
  return {
    filled: a.filled + b.filled, substitute: a.substitute + b.substitute, skipped: a.skipped + b.skipped,
    undrawable: a.undrawable + b.undrawable, scripted: Math.max(a.scripted, b.scripted), scrubbed: a.scrubbed + b.scrubbed,
    flattened: a.flattened + b.flattened, flattenLost: a.flattenLost + b.flattenLost, signaturesKept: a.signaturesKept + b.signaturesKept,
    stale: Math.max(a.stale, b.stale), flattenStopped: Math.max(a.flattenStopped, b.flattenStopped),
  };
}

/** 조각들의 detail.forms 를 합친 칸(어느 조각에도 없으면 칸이 없다) */
export function mergeFormDetail(details: readonly BuildDetail[]): Pick<BuildDetail, "forms"> {
  const forms = details.reduce<FormBuildCounts | undefined>((f, d) => mergeFormCounts(f, d.forms), undefined);
  return forms === undefined ? {} : { forms };
}
