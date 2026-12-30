// M2: 합친 엔진의 새 쌍 간격 규칙(1A-2 §5.1 첫 줄의 제안 순서를 한 규칙으로). replaceWidth 의 opts.spacing 공장으로 넘긴다.
//   (i)  한컴식 절대 격자 줄이면 격자 모형 — spacing-model.mjs pageSpacingV2 의 fn.grid 를 그대로 쓴다.
//   (ii) 폰트 파일(커닝 함수)이 있으면 v = 폰트 커닝(l, r) + 줄 잔차. 줄 잔차 = 같은 줄·같은 폰트·크기·Tz·Tc 의 빈칸 아닌 이웃 쌍에서 잰
//        (실제 간격 − 폰트 커닝)의 중앙값. 줄에 근거가 MIN_EVIDENCE 쌍 미만이면 쪽, 그것도 없으면 0.
//        근거가 MIN_EVIDENCE 쌍 미만이거나 잔차 퍼짐이 UNCERTAIN_SPREAD_PT 를 넘으면 spacing-uncertain.
//   (iii) 폰트 파일이 없으면 이웃 간격 이어받기 v2(pageSpacingV2 그대로).
// v 의 단위와 부호는 spacing-model.mjs 와 같다(1/1000 글자 크기, +면 벌어짐). 구간 글자가 낀 쌍은 근거에서 뺀다.
import { pageSpacingV2, pairSamples, pageLines, median, MIN_EVIDENCE, UNCERTAIN_SPREAD_PT } from './spacing-model.mjs';

const styleOf = (font, size, th, tc) => `${font}|${size}|${th}|${tc}`;

// 잔차 표본 xs(값 배열)로 { v, n, spreadPt, uncertain }
function residualOf(xs, unitPt) {
  if (!xs.length) return { v: 0, n: 0, spreadPt: 0, uncertain: true };
  const spreadPt = (Math.max(...xs) - Math.min(...xs)) * unitPt;
  // 고침(한 번, m2-report.md 5절): 잔차 중앙값이 그 근거의 퍼짐보다 작으면 치우침이 아니라 잡음(조판기의 자리 반올림)으로 보고 0 을 쓴다.
  // 고치기 전에는 Quartz fixture 에서 ±1~2/1000em 반올림 보정의 중앙값(1)이 새 쌍마다 더해져 뒤 글자가 0.024pt 더 밀렸다.
  const m = median(xs);
  const v = Math.abs(m) * unitPt < spreadPt ? 0 : m;
  return { v, n: xs.length, spreadPt, uncertain: xs.length < MIN_EVIDENCE || spreadPt > UNCERTAIN_SPREAD_PT };
}

// runs: 쪽 내용 흐름의 조각. kern: (왼 글자, 오른 글자) → 1/1000em 또는 null(폰트 파일 없음).
export function unifiedSpacing(runs, { kern = null, grid = true } = {}) {
  const v2 = pageSpacingV2(runs, { grid });
  if (!kern) return v2;
  const S = pairSamples(runs, { page: 0 }).filter((s) => s.lc !== 'blank' && s.rc !== 'blank');
  return ({ G, spanG, fr }) => {
    const base = v2({ G, spanG, fr });
    const ks = new Set(spanG.map((g) => g.k));
    const li = pageLines(G).findIndex((L) => L.includes(spanG[0]));
    const r0 = spanG[0].run;
    const key = styleOf(r0.font, r0.size, r0.hScale, r0.charSpacing ?? 0);
    const mine = S.filter((s) => !ks.has(s.gk) && !ks.has(s.hk) && styleOf(s.font, s.size, s.th, s.tc) === key);
    const res = (xs) => xs.map((s) => s.v - kern(s.l, s.r));
    const lineRes = res(mine.filter((s) => s.line === `0:${li}`)), pageRes = res(mine);
    const fn = (l, r, ctx) => {
      const k = kern(l.text, r.text);
      const useLine = lineRes.length >= MIN_EVIDENCE;
      const q = residualOf(useLine ? lineRes : pageRes, ctx.unitPt);
      return { v: k + q.v, how: `kern+${useLine ? 'line' : q.n ? 'page' : 'none'}`, kern: k, residual: q.v, n: q.n, spreadPt: q.spreadPt, uncertain: q.uncertain };
    };
    if (base.grid) fn.grid = base.grid;
    fn.order = ['kern+residual'];
    return fn;
  };
}
