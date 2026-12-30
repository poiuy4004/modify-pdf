// 찾을 말 상한(D3 ⑤ — remnant-text.ts 에서 나눔, 최종 고침). 말 목록을 room 개까지 남긴다.
import { REMNANT_TERMS_MAX } from "./redact-limits.ts";
import type { RemnantTerm } from "./remnant-text.ts";

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** 글자 묶음 수(D3 ② 의 "두 글자"·상한의 "짧은"이 쓰는 잣대) */
export const clusters = (s: string): number => [...graphemes.segment(s)].length;

/**
 * 상한: 말을 room 개까지 남긴다. 줄 말부터, 그래도 넘으면 짧은 낱말(이음 포함)부터 버린다(D3 ⑤).
 * "짧은"은 D3 ② 와 같은 글자 묶음 수로 잰다(검토 M1). 길이가 같으면 먼저 나온 것을 남긴다(안정 정렬).
 * 결과는 원래 차례를 지킨다(줄 말은 낱말 뒤). 앞 말을 먼저 두고 남은 자리만큼 새 말을 자르는 쪽(D15)도 room 을 주어 쓴다(검토 M4).
 */
export function capTerms(
  all: readonly RemnantTerm[],
  room: number = REMNANT_TERMS_MAX,
): { terms: readonly RemnantTerm[]; dropped: number } {
  const keep = Math.max(0, room);
  if (all.length <= keep) return { terms: all, dropped: 0 };
  const lines = all.filter((t) => t.kind === "line");
  const rest = all.filter((t) => t.kind !== "line");
  if (rest.length < keep) {
    const terms = [...rest, ...lines.slice(0, keep - rest.length)];
    return { terms, dropped: all.length - terms.length };
  }
  const kept = new Set(
    rest
      .map((t, i) => ({ i, n: clusters(t.folded) }))
      .sort((a, b) => b.n - a.n)
      .slice(0, keep)
      .map((x) => x.i),
  );
  const terms = rest.filter((_t, i) => kept.has(i)); // 남긴 말은 원래 차례대로
  return { terms, dropped: all.length - terms.length };
}

