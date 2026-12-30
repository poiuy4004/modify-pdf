// 지우기 걸이(5단계 B3 과제 9 — 계획 D15·D25·D26): 저장·쪽 미리보기·추출의 다시 쓰기(build.ts rewritePipeline)에서 쓸기(discardRemoved) 바로 뒤에 돈다.
// 자리: 줄·그림 편집 쓰기(writeAllPageEdits)와 가리기 쓰기(objectsThenRedact) 뒤 — 이 차례가 바뀌면 redact-inputs·lineVersion 도 고친다(과제 3 M1).
// report 모드(계획 요청)에서는 부르지 않는다 — 계획은 remnant-plan.ts 가 같은 searchDocSources 를 한 번 돈다(출처를 두 번 훑지 않는다).
// scrubsInEffect 가 거짓이면 아무것도 하지 않고 null(약속 16-①·②). 참이면 state.scrubs.terms(= 계획의 termList)로 출처 걸음을 한 번 돈다 —
// 미리보기 상태(scope "preview")는 화소를 바꾸는 출처만(PIXEL_SOURCES, D25 ⑤). 그다음 깃발마다 지우기(applyScrubs — 과제 10~13), D26 정리 사슬,
// sweepWithReach 로 두 번째 쓸기를 한다. 출처 걸음의 결과를 그대로 지우기에 넘긴다(두 번 훑지 않는다 — 과제 9 M3). 대체 글 깃발이 켜졌으면
// 결과 쪽마다 표시된 내용도 계획과 같은 함수로 훑는다(scrub-scan.ts). 지운 것이 없으면 두 번째 쓸기를 하지 않는다(reach null — 첫 쓸기의 닿음을 그대로).
// D26 정리 사슬(과제 11): 통째로 뺀 주석·팝업(gone)이 있으면 B1 의 settleRedacted 를 그대로 부른다(주석 짝 → 양식 칸 → 동작 → 구조 → 칸 곳을
// 하나라도 지웠으면 XFA — 고침 1 I3). 칸만 고쳤으면(gone 이 빔) 구조 나무를 건드리지 않게 dropXfa 만 부른다(개정 2 m5 — Uncertain 나무가 통째로 빠지지 않게).
// 사슬의 결과(구조·XFA·동작)는 withScrubSettled 로 딸린 것 정리 결과에 합쳐 알림(tags-removed·xfa-removed·actions-removed)에 보인다.
// 저장은 진행을 알리지 않으므로 걸이의 진행 몫은 없다(noTick).
import { buildTermIndex } from "../core/remnant-match.ts";
import type { ScrubCounts, ScrubFlag } from "../core/remnant-report.ts";
import type { DocState } from "../core/doc-state.ts";
import { scrubsInEffect } from "../core/scrubs.ts";
import type { BuildCtx } from "./build-context.ts";
import { settleRedacted, type Settled } from "./build-dependents.ts";
import { dropXfa } from "./build-doc-rights.ts";
import { EMPTY_REDACTED } from "./build-redacted.ts";
import { sweepWithReach, type Reach } from "./build-sweep.ts";
import { ALL_SOURCES, PIXEL_SOURCES } from "./remnant-sources.ts";
import { applyScrubs, removedAny, type ScrubOutcome } from "./scrub-apply.ts";
import { fullDocScan } from "./scrub-scan.ts";

/**
 * 걸이의 결과: 켜진 깃발마다 실제로 지운 셈(D15 — 확인 창의 scrubsIf 와 같은 규칙), 두 번째 쓸기의 닿음(지운 것이 없어 쓸지 않았으면 null —
 * build.ts 는 첫 쓸기의 닿음을 쓴다), PDF/A 표시를 뺐는가(XMP 를 지우기 전 — 과제 10 N6)
 */
export interface ScrubHookResult {
  readonly counts: Partial<Record<ScrubFlag, ScrubCounts>>; readonly reach: Reach | null; readonly pdfaStripped: boolean;
  /** 한도에 걸려 지우지 못한 출처 수(책갈피 — M13) */
  readonly limited: number;
  /** D26 정리 사슬의 결과(사슬을 돌지 않았으면 null) */
  readonly settled: ScrubSettled | null;
}
export type ScrubSettled = Pick<Settled, "structure" | "xfaRemoved" | "removedActions">;

const noTick = async (): Promise<void> => {};

/** 저장·미리보기·추출의 지우기(D15). scrubsInEffect 가 거짓이면 null. report 모드에서는 부르지 않는다 */
export async function scrubAfterSweep(ctx: BuildCtx, state: DocState): Promise<ScrubHookResult | null> {
  if (!scrubsInEffect(state)) return null;
  const preview = state.scrubs.scope === "preview";
  const kept = ctx.rebuilt.kept;
  const scan = await fullDocScan(ctx.pdf, kept, buildTermIndex(state.scrubs.terms), noTick, preview ? PIXEL_SOURCES : ALL_SOURCES, state.scrubs.altText && !preview);
  const outcome = applyScrubs(ctx, state.scrubs, scan, kept);
  const settled = settleScrubbed(ctx, outcome);
  const reach = removedAny(outcome) ? sweepWithReach(ctx.pdf).reach : null;
  return { counts: outcome.done, reach, pdfaStripped: outcome.pdfaStripped, limited: outcome.limited, settled };
}

/** D26 정리 사슬: 뺀 주석이 있으면 B1 사슬 그대로, 값만 지웠으면 XFA 만, 둘 다 없으면 null */
function settleScrubbed(ctx: BuildCtx, o: ScrubOutcome): ScrubSettled | null {
  if (o.gone.size > 0) return settleRedacted(ctx.pdf, ctx.rebuilt, { ...EMPTY_REDACTED, annots: o.gone, widgetGone: o.fieldTouched });
  if (o.fieldTouched) return { structure: { tagsRemoved: false, whole: false }, xfaRemoved: dropXfa(ctx.pdf), removedActions: 0 };
  return null;
}

/** 딸린 것 정리 결과에 지우기 사슬의 결과를 합친다(사슬이 없으면 그대로 — 약속 16-①·②) */
export function withScrubSettled(settled: Settled, scrub: ScrubHookResult | null): Settled {
  const s = scrub?.settled;
  if (s === null || s === undefined) return settled;
  const structure = { tagsRemoved: settled.structure.tagsRemoved || s.structure.tagsRemoved, whole: settled.structure.whole || s.structure.whole };
  return { ...settled, structure, xfaRemoved: settled.xfaRemoved || s.xfaRemoved, removedActions: settled.removedActions + s.removedActions };
}
