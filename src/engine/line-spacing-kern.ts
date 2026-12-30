// 쌍 커닝 문서 판별(실험 spike/lib/spacing-model.mjs pairKerned 를 다시 짬 — 과제 8): 같은 서식의 같은 글자 쌍이 두 번 이상 나온 묶음들이
// 대부분 고르고(퍼짐 ≤ 0.02pt) 그 값이 여러 가지면, 그 쪽은 쌍마다 커닝을 준 문서다 — 이어받기는 같은 글자 쌍을 먼저 본다.
import type { PairSampleAt } from "./line-spacing.ts";
import { classOf, median } from "./line-spacing.ts";
import { KERN_CONSIST_PT, KERN_CONSIST_SHARE, KERN_DISTINCT, KERN_MIN_GROUPS } from "./line-limits.ts";

export function pairKerned(samples: readonly PairSampleAt[]): boolean {
  const byPair = new Map<string, PairSampleAt[]>();
  for (const s of samples) {
    if (classOf(s.left) === "blank" || classOf(s.right) === "blank") continue;
    const key = `${s.style}|${s.left}|${s.right}`;
    const list = byPair.get(key);
    if (list === undefined) byPair.set(key, [s]);
    else list.push(s);
  }
  const groups = [...byPair.values()].filter((xs) => xs.length >= 2);
  if (groups.length < KERN_MIN_GROUPS) return false;
  const spread = (xs: readonly PairSampleAt[]): number => Math.max(...xs.map((x) => x.v)) - Math.min(...xs.map((x) => x.v));
  const steady = groups.filter((xs) => spread(xs) * xs[0]!.unitPt <= KERN_CONSIST_PT);
  const values = new Set(steady.map((xs) => Math.round(median(xs.map((x) => x.v))! * 2) / 2));
  return steady.length / groups.length >= KERN_CONSIST_SHARE && values.size >= KERN_DISTINCT;
}
