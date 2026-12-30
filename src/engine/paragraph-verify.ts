// 도장의 다시 읽기 확인(5단계 D — 계획 D4·D5). 도장 글자는 편집 뒤 색인에서 "ET.next 를 민 자리"부터 count 개다 — 그 색인은 line-shift.ts 의
// shifter 와 같은 규칙으로 셈한다(앞에서 끝난 줄 계획의 delta + 앞선 도장의 count). 하나라도 어긋나면 그 도장을 실은 줄을 알린다(→ verify 거절).
import { PARAGRAPH_STAMP_TOL_PT } from "../core/paragraph-limits.ts";
import type { PageModel } from "./line-apply.ts";
import type { GlyphState, PageRead } from "./line-glyphs.ts";
import { groupLines, type Line } from "./line-group.ts";
import type { Paint } from "./line-paint.ts";
import type { LinePlan } from "./line-plan.ts";

export interface StampRange { readonly plan: LinePlan; readonly first: number }

/** 도장이 든 계획, (자리, 실은 줄 번호) 차례 — 같은 자리 도장은 이 차례로 끼우고(commitPlans) 색인도 이 차례로 셈한다(D5) */
export function stampsOf(plans: readonly LinePlan[]): LinePlan[] {
  return plans.filter((p) => p.stamp !== undefined).sort((a, b) => a.stamp!.at - b.stamp!.at || a.line - b.line);
}

/** 도장마다 편집 뒤 색인의 첫 자리: at + (at 앞에서 끝난 줄 계획의 delta 합) + (앞선 도장의 count 합) */
export function stampRanges(lines: readonly Line[], plans: readonly LinePlan[]): StampRange[] {
  let before = 0;
  return stampsOf(plans).map((plan) => {
    const at = plan.stamp!.at;
    const shifted = plans.reduce((t, p) => t + (lines[p.line]!.last < at ? p.delta : 0), 0);
    const first = at + shifted + before;
    before += plan.stamp!.count;
    return { plan, first };
  });
}

/** 줄 패치가 도장 자리를 품거나 같은 자리에 끼워 넣으면 그 도장의 줄(차례가 모호해진다 — D5) */
export function stampClash(plans: readonly LinePlan[]): number | null {
  const patches = plans.flatMap((p) => p.patches);
  for (const p of stampsOf(plans)) {
    const at = p.stamp!.patch.start;
    if (patches.some((q) => (q.start < at && at < q.end) || (q.start === q.end && q.start === at))) return p.line;
  }
  return null;
}

const STATE_KEYS = ["fill", "size", "hScale", "rise", "tc", "tw", "mode", "clip"] as const satisfies readonly (keyof GlyphState)[];
/** 견주는 칠 상태(검토 I2): 채움 글자(Tr 0)에 닿는 것은 채움 알파와 모르는 gs 키다. 획 상태는 Tr 0 글자에 쓰이지 않는다. BM·SMask 는 Paint 에 없다(엔진 공통 한계) */
const PAINT_KEYS = ["fillAlpha", "unknown"] as const satisfies readonly (keyof Paint)[];

/** 도장 글자마다 글·원점·상태(글꼴 조각은 새 글자 조각일 수 있어 뺀다)·칠 상태·폼 밖. 어긋난 첫 도장의 줄 */
export function verifyStamps(before: PageModel, after: PageRead, plans: readonly LinePlan[]): number | null {
  for (const { plan, first } of stampRanges(before.lines, plans)) {
    const s = plan.stamp!;
    for (let j = 0; j < s.count; j++) {
      const g = after.glyphs[first + j], want = s.glyphs[j]!;
      if (g === undefined || g.text !== want.text || g.inForm) return plan.line;
      if (Math.abs(g.x - want.x) > PARAGRAPH_STAMP_TOL_PT || Math.abs(g.y - want.y) > PARAGRAPH_STAMP_TOL_PT) return plan.line;
      if (STATE_KEYS.some((k) => g.state[k] !== s.state[k]) || PAINT_KEYS.some((k) => g.paint[k] !== s.paint[k])) return plan.line;
    }
  }
  return null;
}

/** 도장 줄마다 다시 묶은 줄 하나와 꼭 맞고(범위·글) 막히지 않았는가. 어긋난 첫 도장의 줄 */
export function stampTextMiss(before: PageModel, after: PageRead, plans: readonly LinePlan[]): number | null {
  const ranges = stampRanges(before.lines, plans);
  if (ranges.length === 0) return null;
  const byFirst = new Map(groupLines(after, before.deps.rotate).map((l) => [l.first, l] as const));
  for (const { plan, first } of ranges) {
    let at = first;
    for (const want of plan.stamp!.lines) {
      const l = byFirst.get(at);
      if (l === undefined || l.last !== at + want.count - 1 || l.text !== want.text || l.block !== null) return plan.line;
      at += want.count;
    }
  }
  return null;
}
