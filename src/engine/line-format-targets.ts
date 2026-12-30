// 서식 단계의 줄 범위(4단계 B 과제 3 — 계획 D4·규칙 6-2): 받아들인 편집의 원본 줄 → 글 단계 결과(C1)의 글자 범위.
// first' = shifter(원본 줄, 받아들인 계획)(줄 첫 글자), last' = first' + (줄 글자 수 − 1) + 그 줄 계획의 delta(계획이 없으면 0).
import type { LineFormat } from "../core/line-format.ts";
import type { ApplyResult, PageModel } from "./line-apply.ts";
import type { EditInput } from "./line-plan.ts";
import { shifter } from "./line-shift.ts";

/** 서식을 걸 편집 하나: 편집 자리(edits 의 색인), 원본 줄, C1 범위, 서식 */
export interface FormatJob { readonly i: number; readonly line: number; readonly first: number; readonly last: number; readonly format: LineFormat }

/**
 * result 가 받아들인 편집(keep[j] = result.outcomes[j] 의 edits 색인)의 C1 범위(ranges)와, 그 가운데 서식이 실린 편집(jobs — C1 범위 차례).
 * 줄 전부 지움(글 "")에는 서식이 없다(D1 — 모양 검사가 이미 막는다. 여기서도 서식을 보지 않는다)
 */
export function formatJobs(model: PageModel, edits: readonly EditInput[], keep: readonly number[], result: ApplyResult): { ranges: Map<number, readonly [number, number]>; jobs: FormatJob[] } {
  // shifter 는 늘어나는 차례로만 묻는다
  const byFirst = keep.filter((_, j) => result.outcomes[j]?.ok === true).map((i) => ({ i, e: edits[i]! }))
    .sort((a, b) => model.lines[a.e.line]!.first - model.lines[b.e.line]!.first);
  const shift = shifter(model.lines, result.plans);
  const delta = new Map(result.plans.map((p) => [p.line, p.delta] as const));
  const ranges = new Map<number, readonly [number, number]>();
  const jobs: FormatJob[] = [];
  for (const { e, i } of byFirst) {
    const l = model.lines[e.line]!;
    const first = shift(l.first), last = first + (l.last - l.first) + (delta.get(e.line) ?? 0);
    ranges.set(e.line, [first, last]);
    if (e.format !== undefined && e.text !== "") jobs.push({ i, line: e.line, first, last, format: e.format });
  }
  return { ranges, jobs };
}
