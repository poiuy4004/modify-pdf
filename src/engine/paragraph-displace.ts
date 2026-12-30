// 문단이 이미 받은 줄 편집을 밀어내는가(5단계 D 과제 9 — 계획 D7, 검토 I1·m5). 밀어냄 = 줄 편집만 계산하면 받아지던 줄 편집의 결과가 문단과 함께면
// 달라짐: 거절되거나 판정(갈래·지움·넘침·새 글자·남는 글)이 바뀜. 범인은 남은 문단을 차례대로 하나씩 "줄 편집 + 그 문단"으로 계산해 혼자서 결과를
// 바꾸는 첫 문단이다(결정적). 홀로 범인인 문단이 없으면(여러 문단이 함께 일으킴) 뒤 문단부터 뺀다.
import { relayoutLine, type ApplyResult, type EditOutcome, type PageModel } from "./line-apply.ts";
import { applyLineFormats } from "./line-format-apply.ts";
import type { EditInput } from "./line-plan.ts";
import type { ParagraphPlan } from "./paragraph-plan.ts";

/** 견주는 열쇠: 받아졌으면 판정·그대로·남는 글, 거절이면 하나로 */
const keyOf = (o: EditOutcome | undefined): string => (o?.ok === true ? JSON.stringify([o.verdict, o.unchanged, o.text ?? null]) : "refused");

/** 줄 편집만의 결과(alone — lineEdits 차례)에서 받아지던 것 가운데 outcomeOf(줄 번호)의 결과가 달라진 것이 있는가 */
export function displaced(lineEdits: readonly EditInput[], alone: ApplyResult, outcomeOf: (line: number) => EditOutcome | undefined): boolean {
  return lineEdits.some((e, k) => alone.outcomes[k]?.ok === true && keyOf(alone.outcomes[k]) !== keyOf(outcomeOf(e.line)));
}

/** 함께 계산한 결과에서 줄 번호의 결과를 찾는 함수 */
export function outcomesBy(edits: readonly EditInput[], r: ApplyResult): (line: number) => EditOutcome | undefined {
  const at = new Map(edits.map((e, k) => [e.line, k] as const));
  return (line) => r.outcomes[at.get(line)!];
}

/** 뺄 문단(plans 의 열쇠): 혼자서 줄 편집 결과를 바꾸는 첫 문단, 없으면 가장 뒤 문단 */
export function culpritOf(model: PageModel, lineEdits: readonly EditInput[], alone: ApplyResult, plans: ReadonlyMap<number, ParagraphPlan>): number {
  for (const [i, plan] of plans) {
    const mix = [...lineEdits, ...plan.edits].sort((a, b) => a.line - b.line);
    if (displaced(lineEdits, alone, outcomesBy(mix, applyLineFormats(model, mix, relayoutLine)))) return i;
  }
  return Math.max(...plans.keys());
}
