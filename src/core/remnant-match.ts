// 남은 곳 찾기(스펙 6.5) — build-remnant.ts 와 무관. 두 글자 색인 일치(계획 D5). 말과 건초 더미는 모두 foldRemnant 로 접은 글이다.
// 자리마다 가장 긴 말 하나만 낸다(최종 고침 I2 — 곳은 합친 구간이라 같은 자리의 짧은 말은 곳 수를 바꾸지 않는다. 객체 수 ≤ 건초 더미 길이).
// 색인은 요청 하나의 일 예산(REMNANT_MATCH_WORK_MAX)을 품는다 — 다 쓰면 spent, 그 뒤는 찾지 않는다(부르는 쪽이 limited·unreadPages 로 센다).
import { REMNANT_MATCH_WORK_MAX } from "./redact-limits.ts";

/**
 * 말의 앞 두 UTF-16 단위로 나눈 묶음. 묶음 안은 다시 나눈다(검토 M6 — 앞 두 단위가 같은 말이 몰려도 후보가 적게):
 * 네 단위보다 짧은 말은 short 에, 나머지는 앞 네 단위로 byQuad 에.
 */
interface PairBucket { readonly short: readonly number[]; readonly byQuad: ReadonlyMap<string, readonly number[]> }
/** 일 예산: left = 남은 대조 길이, spent = 모자라 대조를 건너뛴 적이 있다 */
interface WorkBudget { left: number; spent: boolean }
/** 말 색인. 말 번호는 terms 의 자리다. 묶음 안 목록은 긴 말부터 */
export interface TermIndex { readonly terms: readonly string[]; readonly byPair: ReadonlyMap<string, PairBucket>; readonly budget: WorkBudget }
/** 일치 하나: 말 번호와 접은 글 기준 구간(to 는 끝 다음) */
export interface TermHit { readonly term: number; readonly from: number; readonly to: number }

const QUAD = 4;

function pushTo(m: Map<string, number[]>, k: string, i: number): void {
  const list = m.get(k);
  if (list === undefined) m.set(k, [i]);
  else list.push(i);
}

/** 말 색인을 만든다(work = 일 예산). 두 단위보다 짧은 말은 색인하지 않는다(말은 늘 2 글자 묶음 이상이다 — D3) */
export function buildTermIndex(terms: readonly string[], work: number = REMNANT_MATCH_WORK_MAX): TermIndex {
  const byPair = new Map<string, { short: number[]; byQuad: Map<string, number[]> }>();
  terms.forEach((t, i) => {
    if (t.length < 2) return;
    const k = t.slice(0, 2);
    let bucket = byPair.get(k);
    if (bucket === undefined) byPair.set(k, (bucket = { short: [], byQuad: new Map() }));
    if (t.length < QUAD) bucket.short.push(i);
    else pushTo(bucket.byQuad, t.slice(0, QUAD), i);
  });
  const longFirst = (list: number[]) => list.sort((x, y) => terms[y]!.length - terms[x]!.length || x - y);
  for (const b of byPair.values()) {
    longFirst(b.short);
    for (const list of b.byQuad.values()) longFirst(list);
  }
  return { terms, byPair, budget: { left: work, spent: false } };
}

/** 일 예산을 다 써 대조를 건너뛴 적이 있다 */
export const indexSpent = (index: TermIndex): boolean => index.budget.spent;

/** 자리 p 에서 걸리는 가장 긴 말 번호(없으면 −1, 예산이 모자라면 −2). 네 단위 묶음의 말이 짧은 말보다 길다 */
function longestAt(index: TermIndex, bucket: PairBucket, hay: string, p: number): number {
  const quad = p + QUAD <= hay.length ? bucket.byQuad.get(hay.slice(p, p + QUAD)) : undefined;
  for (const list of [quad ?? [], bucket.short]) {
    for (const i of list) {
      const t = index.terms[i]!;
      if (index.budget.left < t.length) return (index.budget.spent = true), -2;
      index.budget.left -= t.length;
      if (hay.startsWith(t, p)) return i;
    }
  }
  return -1;
}

/** 건초 더미의 자리마다 그 앞 두·네 글자로 후보 말만 보고 가장 긴 말 하나를 낸다(자리 순). 예산을 다 쓰면 거기서 멈춘다 */
export function findTerms(index: TermIndex, hay: string): readonly TermHit[] {
  const out: TermHit[] = [];
  for (let p = 0; p + 1 < hay.length && !index.budget.spent; p++) {
    const bucket = index.byPair.get(hay.slice(p, p + 2));
    if (bucket === undefined) continue;
    const i = longestAt(index, bucket, hay, p);
    if (i >= 0) out.push({ term: i, from: p, to: p + index.terms[i]!.length });
  }
  return out;
}

/** 겹치거나 닿는 구간을 합친다 — "곳" 수는 이 결과의 길이다 */
export function mergeSpans(hits: readonly TermHit[]): readonly (readonly [number, number])[] {
  const sorted = [...hits].sort((a, b) => a.from - b.from || a.to - b.to);
  const out: [number, number][] = [];
  for (const h of sorted) {
    const last = out.at(-1);
    if (last !== undefined && h.from <= last[1]) last[1] = Math.max(last[1], h.to);
    else out.push([h.from, h.to]);
  }
  return out;
}
