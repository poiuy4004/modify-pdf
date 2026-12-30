// 지우기 토글이 확인 창에 보이는가(5단계 B3 과제 15 고침 1 — 검토 M3·I1). 보기(ui/redact-remnants-view.ts)와 리듀서(redact-remnant-reduce.ts)가
// 같은 조건을 쓴다 — 보이지 않는 토글을 리듀서가 받으면 사용자가 본 적 없는 지우기가 켜진다(scrubsIf 는 걸린 곳이 0 이어도 0 이 아닐 수 있다).
import type { RemnantDocSource, RemnantReport, ScrubFlag } from "../core/remnant-report.ts";
import { anyScrub, type ScrubChoice, type Scrubs } from "../core/scrubs.ts";
import { appliableIds, pendingCandidates, type ApplyState } from "./redact-state.ts";

/** 토글마다 셈 줄에 보이는 출처(첨부는 출처가 아니라 보고의 attachments 로 본다) */
export const SCRUB_SOURCES = {
  docInfo: ["info", "xmp"], altText: ["alt", "marked"], found: ["annot", "field", "outline", "dest", "label", "layer"], attachments: [],
} as const satisfies Record<ScrubFlag, readonly RemnantDocSource[]>;

/** 그 토글로 지울 것이 보고에 걸려 있는가 */
export function scrubHit(r: RemnantReport, flag: ScrubFlag): boolean {
  return flag === "attachments" ? r.attachments > 0 : SCRUB_SOURCES[flag].some((k) => r.sources[k].hits > 0);
}

/** 토글이 보이는가: 걸린 곳이 있거나, 앞 적용에서 켰거나(잠김 — D13), 이번에 켜 두었다(다시 계산 뒤 셈이 0 이 되어도 끌 수 있게 — 고침 1 I1) */
export const scrubShown = (r: RemnantReport, current: Scrubs, chosen: ScrubChoice, flag: ScrubFlag): boolean =>
  scrubHit(r, flag) || current[flag] || chosen[flag];

/**
 * 그 토글이 잠겼는가(D13 — 최종 고침 판정 3): scrubsInEffect(expected) && expected.scrubs[flag]. current = 계산한 문서의 scrubs
 * (scrubsInEffect(state) 는 anyScrub(state.scrubs) 와 같다). 리듀서와 보기가 함께 쓴다
 */
export const scrubLocked = (current: Scrubs, flag: ScrubFlag): boolean => anyScrub(current) && current[flag];

/** 그 결과에 적용할 수 있는 후보 영역이 있는가(최종 고침 M-1 — 없으면 [적용]이 없으므로 토글을 막는다). 리듀서와 보기가 함께 쓴다 */
export const canApplyAny = (apply: Extract<ApplyState, { kind: "review" }>): boolean =>
  Object.keys(appliableIds(apply.result, pendingCandidates(apply.expected))).length > 0;
