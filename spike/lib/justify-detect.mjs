// M2.5: 양쪽 정렬로 보이는 줄 가려내기(측정 전 고정 규칙 — 1A-2 §3.2 의 추정(눈 분류와 9/20)을 갈음할 후보).
//   단 = 같은 쪽에서 구획 시작이 COL_START_TOL_PT 안으로 같은 줄들 가운데, 대상 줄에서 위아래로 줄 간격 ≤ COL_GAP_EM·em 으로 이어진 묶음.
//   단의 오른쪽 가장자리 R = 그 묶음 줄 끝의 최댓값.
//   justify = 줄 끝이 R 에서 max(EDGE_MIN_PT, EDGE_EM·em) 안 + 같은 단에 끝이 R 에 맞는 다른 줄이 1개 이상 + 묶음의 마지막 줄이 아님.
//   묶음의 마지막 줄이거나 끝이 R 에 못 미치면 left. 단에 줄이 2개 미만이면 unknown.
// 구획 = edit-context.mjs pageSegments(빈칸 아닌 글자, 틈 ≥ 1em 에서 끊음).
import { pageSegments } from './edit-context.mjs';

export const COL_START_TOL_PT = 0.5, COL_GAP_EM = 2.5, EDGE_EM = 0.02, EDGE_MIN_PT = 0.3;

// segs: pageSegments 결과, me: 대상 구획, em: 글자 크기(pt). 반환 { kind, R, end, lines, slack }
export function classifySegment(segs, me, em, fr) {
  const perpOf = (s) => fr.perp(s.glyphs[0].o);
  const same = segs.filter((s) => Math.abs(s.start - me.start) <= COL_START_TOL_PT).sort((a, b) => perpOf(b) - perpOf(a));
  const at = same.indexOf(me);
  let lo = at, hi = at;
  while (lo > 0 && Math.abs(perpOf(same[lo - 1]) - perpOf(same[lo])) <= COL_GAP_EM * em) lo--;
  while (hi + 1 < same.length && Math.abs(perpOf(same[hi]) - perpOf(same[hi + 1])) <= COL_GAP_EM * em) hi++;
  const col = same.slice(lo, hi + 1);
  if (col.length < 2) return { kind: 'unknown', R: me.end, end: me.end, lines: col.length, slack: 0 };
  const R = Math.max(...col.map((s) => s.end));
  const tol = Math.max(EDGE_MIN_PT, EDGE_EM * em);
  const atEdge = (s) => R - s.end <= tol;
  const isLast = at === hi;
  const kind = atEdge(me) && !isLast && col.some((s) => s !== me && atEdge(s)) ? 'justify' : 'left';
  return { kind, R, end: me.end, lines: col.length, slack: R - me.end, isLast };
}

// G: flatGlyphs 의 글자, fr: { dir, along, perp }, ref: 대상 줄의 글자 하나. 반환 classifySegment 결과(구획을 못 찾으면 unknown).
export function detectJustify(G, fr, ref) {
  const segs = pageSegments(G, fr);
  const me = segs.find((s) => s.glyphs.some((g) => g.k === ref.k));
  if (!me) return { kind: 'unknown', R: null, end: null, lines: 0, slack: 0 };
  const em = ref.run.size * Math.hypot(ref.run.textMatrix[0] * ref.run.ctm[0] + ref.run.textMatrix[1] * ref.run.ctm[2], ref.run.textMatrix[0] * ref.run.ctm[1] + ref.run.textMatrix[1] * ref.run.ctm[3]);
  return { ...classifySegment(segs, me, em, fr), em };
}
