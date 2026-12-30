// 글 패치와 그림 패치의 겹침(5단계 A 과제 3 — 계획 D12, 개정 1 D12′). 둘 다 원본 쪽 내용 기준이라 저장(과제 4)은 둘을 이어 붙여 한 번에 적용한다 —
// 그래서 서로의 바이트에 닿거나 적용 차례가 모호하면(같은 자리의 끼워 넣기 둘, 바꾸는 범위 안의 끼워 넣기) 겹침으로 본다. 범위의 끝에 맞닿은 끼워 넣기는
// 겹침이 아니다(applyPatches 의 자리 차례 정렬이 하나로 정한다).
// avoidImages: 글 판정 요청(line-judge·line-info·line-replace)이 그 쪽 그림 편집을 실어 오면 그림 패치와 겹치는 글 편집을 image-overlap 으로 거절하고
// 남은 편집으로 다시 계산한다(D12′ — 겹친 상태가 이력에 들지 않게). 그림 편집이 없으면 부르지 않는다(지금과 같은 계산).
import type { LineEditInput } from "./protocol.ts";
import type { ApplyResult, EditOutcome } from "./line-apply.ts";
import type { Patch } from "./line-patch.ts";
import type { PageView } from "./line-shelf.ts";

const byStart = (ps: readonly Patch[]): Patch[] => [...ps].sort((a, b) => a.start - b.start || a.end - b.end);

/** 패치 둘이 겹치는가: 바이트 범위가 겹치거나, 끼워 넣기가 상대 범위 안(끝 제외)이거나, 같은 자리의 끼워 넣기 둘 */
function clash(p: Patch, q: Patch): boolean {
  if (Math.max(p.start, q.start) < Math.min(p.end, q.end)) return true;
  const pin = p.start === p.end, qin = q.start === q.end;
  if (pin && qin) return p.start === q.start;
  if (pin) return q.start < p.start && p.start < q.end;
  if (qin) return p.start < q.start && q.start < p.end;
  return false;
}

/** 두 패치 묶음(각 묶음 안에서는 겹치지 않는다) 사이에 겹침이 있는가 */
export function patchesClash(a: readonly Patch[], b: readonly Patch[]): boolean {
  if (a.length === 0 || b.length === 0) return false;
  const bs = byStart(b);
  for (const p of a) {
    for (const q of bs) {
      if (q.start > p.end) break; // 자리 차례 — 뒤의 것은 더 뒤에서 시작한다
      if (clash(p, q)) return true;
    }
  }
  return false;
}

const ordered = (edits: readonly LineEditInput[]): LineEditInput[] => [...edits].sort((a, b) => a.line - b.line);
const OVERLAP: EditOutcome = { ok: false, reason: "image-overlap" };

/**
 * 겹치게 한 편집들(줄 번호): 글 계획의 패치가 겹치는 줄. 없으면(서식 단계의 패치 — 줄마다 나뉘지 않는다) 받아진 서식 편집 모두, 그것도 없으면 받아진 편집 모두
 * (안전 쪽 — 받아진 편집이 없으면 패치도 없어 여기 오지 않는다)
 */
export function culprits(result: ApplyResult, alive: readonly LineEditInput[], images: readonly Patch[]): number[] {
  const own = new Set(alive.map((e) => e.line)); // 5단계 D: 문단 계획(줄 편집이 아닌 줄)은 고르지 않는다 — 문단은 paragraph-images.ts 가 뺀다
  const planned = result.plans.filter((p) => own.has(p.line)).filter((p) => patchesClash(p.stamp === undefined ? p.patches : [...p.patches, p.stamp.patch], images)).map((p) => p.line); // 5단계 D: 도장도
  if (planned.length > 0) return planned;
  const accepted = alive.filter((_, i) => result.outcomes[i]?.ok === true);
  const formatted = accepted.filter((e) => e.format !== undefined);
  return (formatted.length > 0 ? formatted : accepted).map((e) => e.line);
}

/** 거절한 줄을 image-overlap 으로 끼운 결과(outcomes 는 edits 의 줄 번호 차례). 남은 편집이 없어 계산이 null 이면 원본 모형 그대로의 결과 */
export function merged(view: PageView, result: ApplyResult | null, edits: readonly LineEditInput[], refused: ReadonlySet<number>): ApplyResult {
  const all = ordered(edits);
  const alive = all.filter((e) => !refused.has(e.line));
  const base: ApplyResult = result ?? { content: view.model!.content, patches: [], outcomes: [], after: view.model!.read, plans: [] };
  const outcomes = all.map((e) => (refused.has(e.line) ? OVERLAP : base.outcomes[alive.indexOf(e)]!));
  return { ...base, outcomes };
}

/**
 * 그림 패치와 겹치는 글 편집을 빼며 다시 계산한다(겹침이 없어질 때까지 — 차례마다 한 줄 이상 빠지므로 편집 수만큼에서 끝난다).
 * 진행 보장(최종 검토 M1): 겹치게 한 줄을 새로 하나도 고르지 못하면 남은 편집을 모두 뺀다. 남은 편집이 없는데도 겹침이 남으면
 * (계산이 어긋남 — 편집이 없으면 패치도 없다) 같은 계산을 되풀이하지 않고 오류로 끝낸다(세션이 internal 로 답한다).
 * first = 모든 편집의 계산, compute = 편집 목록의 계산(computeLines 의 그림 없는 길)
 */
export async function avoidImages<C extends { readonly view: PageView; readonly result: ApplyResult | null }>(
  first: C, edits: readonly LineEditInput[], images: readonly Patch[], compute: (edits: readonly LineEditInput[]) => Promise<C>,
): Promise<C> {
  const refused = new Set<number>();
  let now = first;
  while (now.result !== null && patchesClash(now.result.patches, images)) {
    const alive = ordered(edits.filter((e) => !refused.has(e.line)));
    const before = refused.size;
    for (const line of culprits(now.result, alive, images)) refused.add(line);
    if (refused.size === before) for (const e of alive) refused.add(e.line);
    if (refused.size === before) throw new Error("글 편집이 없는데 그림 패치와 겹친다 — 계산이 어긋났다");
    now = await compute(edits.filter((e) => !refused.has(e.line)));
  }
  return refused.size === 0 ? now : { ...now, result: merged(now.view, now.result, edits, refused) };
}
