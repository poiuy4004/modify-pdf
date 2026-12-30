// 이름 없는 Type 3 글꼴과 후보 글꼴을 글자 모양으로 대는 짝 비교(1A-2 Task 4 수정 2차 D). 규칙은 exp13c 머리말에 먼저 고정했다.
// 크기비(상자 높이·너비 비의 중앙값) → 후보를 원점 기준 s 배 → 이동(상자 중심 차의 중앙값) → 칠한 모양 거리(‰ em).
// 상자는 font-match.mjs boxOf(경로를 2‰ 간격으로 표본화한 상자, ‰)로 구한다 — 칠한 모양을 만들지 않아 싸다.
// 후보 경로는 비교할 때마다 얕은 사본을 만들어 filled-shape 의 모양 캐시(WeakMap)가 짝 하나를 잰 뒤 풀리게 한다(메모리).
import { filledDistance } from './filled-shape.mjs';
import { boxOf } from './font-match.mjs';

export const MATCH_RULE = { N_CHARS: 150, SCALE_RANGE: [0.90, 1.10], TOL: 6, CAP: 50, MIN_COMMON: 10, BIG: 200, SMALL: 50, MERGE_TOL: 1 };
export const median = (a) => { const s = [...a].sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
export const scalePath = (p, s) => p.map((seg) => (seg[0] === 'Z' ? ['Z'] : [seg[0], ...seg.slice(1).map((v) => v * s)]));
const hasInk = (p) => Array.isArray(p) && p.some((s) => s[0] === 'M');

// rows: [{ tb, cb }] (‰ 상자 [x0,y0,x1,y1]). 반환 { scale, basis }.
export function fitScale(rows, R = MATCH_RULE) {
  for (const [min, basis] of [[R.BIG, `상자 ${R.BIG}‰ 이상`], [R.SMALL, `상자 ${R.SMALL}‰ 이상`]]) {
    const use = rows.filter(({ tb, cb }) => [tb, cb].every((b) => b[2] - b[0] >= min && b[3] - b[1] >= min));
    if (use.length >= (min === R.BIG ? 3 : 1)) {
      const ratios = use.flatMap(({ tb, cb }) => [(tb[3] - tb[1]) / (cb[3] - cb[1]), (tb[2] - tb[0]) / (cb[2] - cb[0])]);
      return { scale: median(ratios), basis, used: use.length };
    }
  }
  return { scale: 1, basis: '크기 추정 불가', used: 0 };
}

// tChars: Map<글자, em 경로>(T), candPath(ch) → em 경로 | null. fit=false 면 크기 1·이동만(수정 1차 방식).
// tBoxes: Map<글자, ‰ 상자>(T 쪽 미리 계산, 없으면 여기서 계산). 반환: 짝의 값과 갈래.
export function comparePair(tChars, candPath, { fit = true, tBoxes = null, R = MATCH_RULE } = {}) {
  const rows = [];
  for (const [ch, tp] of tChars) {
    if (!hasInk(tp)) continue;
    const cp = candPath(ch);
    if (!hasInk(cp)) continue;
    rows.push({ ch, tp, cp, tb: tBoxes?.get(ch) ?? boxOf(tp), cb: boxOf(cp) });
  }
  const out = { common: rows.length };
  if (!rows.length) return { ...out, verdict: '판단 불가' };
  const { scale, basis, used } = fit ? fitScale(rows, R) : { scale: 1, basis: '맞추지 않음', used: 0 };
  const scaleOk = scale >= R.SCALE_RANGE[0] && scale <= R.SCALE_RANGE[1];
  const dx = median(rows.map((r) => (r.tb[0] + r.tb[2]) / 2 - scale * (r.cb[0] + r.cb[2]) / 2));
  const dy = median(rows.map((r) => (r.tb[1] + r.tb[3]) / 2 - scale * (r.cb[1] + r.cb[3]) / 2));
  const d = rows.map((r) => {
    const edge = Math.max(...r.tb.map((v, i) => Math.abs(v - scale * r.cb[i] - (i % 2 === 0 ? dx : dy))));
    if (edge > R.CAP + 3) return R.CAP + 1; // 상자 변 차이보다 거리가 작을 수 없다(여유 3‰)
    const v = filledDistance(r.tp, scalePath(r.cp, scale), { dx, dy, stopAbove: R.CAP });
    return Number.isFinite(v) && v <= R.CAP ? v : R.CAP + 1;
  });
  const med = median(d), share = d.filter((x) => x <= R.TOL).length / d.length;
  const verdict = rows.length < R.MIN_COMMON ? '판단 불가' : scaleOk && med <= R.TOL ? '일치' : '불일치';
  return { ...out, scale, scaleBasis: basis, scaleUsed: used, scaleOk, shift: [dx, dy], median: med, share, verdict, chars: rows.map((r) => r.ch).join(''), dists: d.map((x) => +x.toFixed(2)) };
}
