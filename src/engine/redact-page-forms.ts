// 쪽 계획이 보는 폼 쪽(5단계 B2 과제 8a — 계획 D12·D16·D29, 개정 1 I9). 쪽 판정(redact-page.ts)에 넘길 것:
// 영역마다 FormSide(불투명 상자·손댄 폼 Do 범위)와 폼 쪽 까닭. 두 갈래:
//  - 펼침: 호출 나무를 judgeFormCalls 로 판정한 것. 불투명 = 쪽의 짝 없는 폼 Do(/Subtype 없는 XObject).
//  - 물러섬(I9 — 호출·바이트 상한 form-limit, 또는 사본 수 상한): 폼 사본을 만들지 않고 상자들(폼 상자 ∪ 폼 안 글자 대체 상자)과 겹치는 영역만 form-limit.
//    불투명은 /Subtype /Form 이 아닌 XObject Do 만(진짜 폼은 form-limit 이 막는다).
import type { Box } from "../core/coords.ts";
import { boxesOverlap } from "../core/redact-geometry.ts";
import type { RedactBlockReason } from "../core/redact-report.ts";
import { judgeFormCalls, subtypeLessBoxes, unmatchedFormBoxes, type FormJudgement } from "./redact-form-plan.ts";
import type { RedactArea, RedactPageInput } from "./redact-page.ts";
import { safeBox, type FormSide, type PageFacts } from "./redact-page-judge.ts";
import type { PageSurvey } from "./redact-survey.ts";

export interface PageForms {
  /** 펼친 판정(물러섬이면 null — 폼 사본 없음) */
  readonly judgement: FormJudgement | null;
  /** 영역 하나의 FormSide */
  side(area: RedactArea): FormSide;
  /** 영역 하나를 폼 쪽에서 막는 까닭(D29 차례) */
  reasons(area: RedactArea): readonly RedactBlockReason[];
}

/** 물러섬: limit 상자와 겹치는 영역만 form-limit, 폼 사본 없음 */
export function fallbackForms(input: RedactPageInput, f: PageFacts, limit: readonly Box[]): PageForms {
  const opaque = subtypeLessBoxes(input.ctx, input.resources, f.items);
  return {
    judgement: null,
    side: () => ({ opaque, touched: [] }),
    reasons: (a) => (limit.some((b) => boxesOverlap(safeBox(b), a.rect)) ? ["form-limit"] : []),
  };
}

/** 그 쪽의 폼 쪽: 펼친 나무면 호출 판정, 상한 물러섬이면 fallbackForms */
export function pageForms(input: RedactPageInput, s: PageSurvey): PageForms {
  const tree = s.forms;
  if (!("calls" in tree)) return fallbackForms(input, s.facts, tree.boxes);
  const judgement = judgeFormCalls(input.ctx, tree.calls, input.areas);
  const opaque = unmatchedFormBoxes(s.facts.items, tree.calls.filter((c) => c.parent === 0));
  return {
    judgement,
    side: (a) => ({ opaque, touched: judgement.pageTouched.get(a.id) ?? [] }),
    reasons: (a) => judgement.reasons.get(a.id) ?? [],
  };
}
