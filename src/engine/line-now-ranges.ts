// 받아들인 편집의 지금 글자 범위(4단계 B 과제 6 — line-apply.ts 에서 옮김): 줄 정보(linePageInfo)의 지금 상자와 바꾸기의 곳 상자(line-replace-places.ts)가
// 함께 쓴다(4단계 B 과제 7).
import type { ApplyResult, PageModel } from "./line-apply.ts";
import type { EditInput } from "./line-plan.ts";
import { shifter } from "./line-shift.ts";

/**
 * 받아들인 편집(edits 색인 i)의 지금 글자 범위 [첫, 끝](result.after 색인 — 줄 전부 지움이면 끝 = 첫 − 1). 서식 단계가 실은 ranges 가 있으면
 * 그것으로 — 계획이 없는 서식만 편집도 든다(unchanged 인 "그대로" 편집은 A 처럼 뺀다). 없으면(서식 편집이 없는 쪽) A 의 계획 길 그대로
 */
export function nowRanges(model: PageModel, edits: readonly EditInput[], result: ApplyResult): { readonly i: number; readonly range: readonly [number, number] }[] {
  const out: { i: number; range: readonly [number, number] }[] = [];
  const ranges = result.ranges;
  if (ranges !== undefined) {
    edits.forEach((e, i) => {
      const o = result.outcomes[i], range = ranges.get(e.line);
      if (o?.ok === true && !o.unchanged && range !== undefined) out.push({ i, range });
    });
    return out;
  }
  const plans = [...result.plans].sort((a, b) => model.lines[a.line]!.first - model.lines[b.line]!.first);
  const shift = shifter(model.lines, result.plans); // 늘어나는 차례로만 묻는다
  for (const plan of plans) {
    const line = model.lines[plan.line]!, first = shift(line.first);
    const i = edits.findIndex((e, j) => e.line === plan.line && result.outcomes[j]?.ok === true);
    if (i >= 0) out.push({ i, range: [first, first + line.last - line.first + plan.delta] });
  }
  return out;
}
