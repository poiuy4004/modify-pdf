// Task 6 수정 2차 1: 누적 위치 반올림 모형. 한 줄의 구획(틈 < 1em) 글자들의 원점을
//   x_k = Q( x_0 + A_k + α + ρ·A_k + J·B_k + φ )
// 로 본다. A_k = 앞 글자들의 이름상 전진폭 합(엔진의 adv: 글리프 폭·Tf·Tc·Tw·Tz 포함), B_k = 앞의 빈칸 낀 쌍 수.
// α·ρ·J 는 편집 구간 밖 글자들에서 최소제곱으로, φ 는 같은 글자들에서 정확히 맞는 수가 가장 큰 값으로 고른다(구간 글자는 쓰지 않음).
// Q(양자화)는 내용에서 찾는다:
//  'abs' — 줄 글자 원점의 GRID_SHARE 이상이 글자 공간 단위 u(= scaleOf, 원점 CTM e)의 정수배(한컴 1/600in 격자). Q = 그 격자에 반올림.
//  'rel' — 줄의 빈칸 아닌 쌍 간격 g 가 c + q·n(정수 n) 꼴(GRID_SHARE 이상, 허용 QUANT_TOL_PT): 앞 글자 원점에서 시작한 보정량만
//          q 단위로 반올림(Word 처럼 TJ 숫자로 보정). c = 간격 최빈값, q = (g − c) 의 0 아닌 최빈값.
//  둘 다 아니면 null(모형 없음 — 호출자는 이어받기 규칙으로 돌아감).
// 맞는 정도: 구간 밖 글자들 중 Q 로 정확히(0.01 단위 안) 맞는 비율 fitShare. FIT_MIN 미만이면 uncertain.
import { isBlank, scaleOf } from './edit-width.mjs';

export const GRID_SHARE = 0.9, GRID_TOL = 0.01, QUANT_TOL_PT = 0.004, FIT_MIN = 0.9, MIN_TRAIN = 6;

const roundTo = (x, o, u) => o + u * Math.round((x - o) / u);
function mode(xs, key = (x) => x.toFixed(3)) {
  const m = new Map();
  for (const x of xs) { const k = key(x); m.set(k, (m.get(k) ?? [0, x])); m.get(k)[0]++; }
  let best = null; for (const [, [n, x]] of m) if (!best || n > best[0]) best = [n, x];
  return best ? best[1] : null;
}

// 양자화 찾기. seg: 구획 글자(진행 순), along(g): 진행 방향 좌표, skip: 쓰지 않을 글자 k 집합
export function findQuant(seg, along, skip) {
  const nb = seg.filter((g) => !isBlank(g.text) && !skip.has(g.k));
  if (nb.length < MIN_TRAIN) return null;
  const run = nb[0].run, u = scaleOf(run), o = run.ctm[4];
  const sameFrame = nb.every((g) => g.run.ctm[4] === o && Math.abs(scaleOf(g.run) - u) < 1e-9);
  if (sameFrame && u > 0 && u < 1) {
    const on = nb.filter((g) => { const t = (along(g) - o) / u; return Math.abs(t - Math.round(t)) < GRID_TOL; }).length;
    if (on / nb.length >= GRID_SHARE) return { kind: 'abs', o, u, q: u };
  }
  const gaps = [];
  for (let i = 0; i + 1 < seg.length; i++) {
    const a = seg[i], b = seg[i + 1];
    if (isBlank(a.text) || isBlank(b.text) || skip.has(a.k) || skip.has(b.k)) continue;
    gaps.push(along(b) - (along(a) + a.adv));
  }
  if (gaps.length < MIN_TRAIN) return null;
  const c = mode(gaps);
  const off = gaps.map((g) => g - c).filter((d) => Math.abs(d) > 0.02 && Math.abs(d) < 0.3);
  if (off.length < 2) return null;
  const q = Math.abs(mode(off));
  const fit = gaps.filter((g) => { const n = (g - c) / q; return Math.abs(n - Math.round(n)) * q < QUANT_TOL_PT; }).length;
  if (fit / gaps.length < GRID_SHARE) return null;
  return { kind: 'rel', c, q };
}

// 3×3 최소제곱(정규방정식). rows: [[a1,a2,a3], y]
function lsq(rows, n) {
  const M = Array.from({ length: n }, () => Array(n + 1).fill(0));
  for (const [a, y] of rows) for (let i = 0; i < n; i++) { for (let j = 0; j < n; j++) M[i][j] += a[i] * a[j]; M[i][n] += a[i] * y; }
  for (let i = 0; i < n; i++) M[i][i] += 1e-9;
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= f * M[c][j]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

// 구획 모형 맞추기. 반환 { quant, predict(k 번째 자리의 A,B,P,x0) , fitShare, n } 또는 null.
export function fitSegment(seg, along, skip) {
  const quant = findQuant(seg, along, skip);
  if (!quant) return null;
  const x0 = along(seg[0]);
  const A = [0], B = [0], P = [0];
  for (let i = 0; i + 1 < seg.length; i++) {
    const bl = isBlank(seg[i].text) || isBlank(seg[i + 1].text);
    A.push(A[i] + seg[i].adv); B.push(B[i] + (bl ? 1 : 0)); P.push(P[i] + (bl ? 0 : 1));
  }
  const train = seg.map((g, k) => k).filter((k) => !skip.has(seg[k].k) && !isBlank(seg[k].text));
  if (train.length < MIN_TRAIN) return null;
  const y = (k) => along(seg[k]) - x0 - A[k];
  const cP = quant.kind === 'rel' ? quant.c : 0;
  const [alpha, rho, J] = lsq(train.map((k) => [[1, A[k], B[k]], y(k) - cP * P[k]]), 3);
  const ideal = (a, b, p, phi) => x0 + a + alpha + rho * a + J * b + cP * p + phi;
  const Q = (a, b, p, phi) => {
    const v = ideal(a, b, p, phi);
    if (quant.kind === 'abs') return roundTo(v, quant.o, quant.u);
    const base = x0 + a + cP * p; // 보정량만 q 단위로
    return base + quant.q * Math.round((v - base) / quant.q);
  };
  let best = { phi: 0, hits: -1 };
  for (let s = -25; s < 25; s++) {
    const phi = (s / 50) * quant.q;
    const hits = train.filter((k) => Math.abs(Q(A[k], B[k], P[k], phi) - along(seg[k])) < GRID_TOL * quant.q).length;
    if (hits > best.hits) best = { phi, hits };
  }
  const fitShare = best.hits / train.length;
  return { quant, alpha, rho, J, phi: best.phi, fitShare, n: train.length, x0, A, B, P, Q: (a, b, p) => Q(a, b, p, best.phi) };
}

// ---------- 'abs' 격자 줄의 토막 위상 모형 (수정 2차 1, 한컴) ----------
// 격자 한 칸(u)을 SUB 개로 나눈 정수 누적 h 를 가정한다(한컴 1/7200in = 1/600in 의 1/12). 글자 원점 X = round(h / SUB) (격자 단위).
// 글자의 h 전진폭 W(g) = round(adv/u · SUB · k), k = 그 줄의 (빈칸 아닌 이웃 쌍 실제 간격 합 / 이름상 전진폭 합)(구간 밖 쌍만).
// 토막(빈칸 사이 글자 무리)마다 첫 글자 X 에서 위상 ph ∈ [−SUB/2, SUB/2) 중 토막 안 모든 글자 X 와 맞는 것들 F.
// 빈칸 폭 s(h 단위) = 다음 토막 시작 h − (앞 토막 마지막 글자 h + W). 이웃 토막 쌍마다 가능한 s 집합을 내고, 가장 많은 쌍이
// 지지하는 s 들(S*)을 줄의 빈칸 폭으로 본다. 편집 토막의 위상 = 왼쪽 이웃(있으면)과 오른쪽 이웃(있으면)에서 S* 로 이어지는 것.
export const SUB = 12;
export function hwpLine(L, skip, { u, o }) {
  const X = (g) => Math.round((g.o[0] - o) / u);
  let num = 0, den = 0;
  for (let i = 0; i + 1 < L.length; i++) {
    const a = L[i], b = L[i + 1];
    if (isBlank(a.text) || isBlank(b.text) || skip.has(a.k) || skip.has(b.k)) continue;
    num += b.o[0] - a.o[0]; den += a.adv;
  }
  if (!(den > 0)) return null;
  const k0 = num / den;
  const toks = [];
  let tok = [];
  for (const g of L) { if (isBlank(g.text)) { if (tok.length) toks.push(tok); tok = []; } else tok.push(g); }
  if (tok.length) toks.push(tok);
  // k 다듬기: k0 둘레(±0.4%, 0.05% 간격)에서 구간 밖 토막의 위상이 하나라도 맞는 토막 수가 가장 큰 k(같으면 k0 에 가까운 것)
  const feasW = (t, W) => {
    for (let ph = -SUB / 2; ph < SUB / 2; ph++) {
      let h = X(t[0]) * SUB + ph, ok = true;
      for (let i = 1; i < t.length && ok; i++) { h += W(t[i - 1].adv); if (Math.round(h / SUB) !== X(t[i])) ok = false; }
      if (ok) return true;
    }
    return false;
  };
  const trainToks = toks.filter((t) => t.length > 1 && !t.some((g) => skip.has(g.k)));
  let k = k0, bestN = -1;
  for (let e = -8; e <= 8; e++) {
    const kk = k0 * (1 + e * 0.0005);
    const Wk = (adv) => Math.round((adv / u) * SUB * kk);
    const n = trainToks.filter((t) => feasW(t, Wk)).length;
    if (n > bestN || (n === bestN && Math.abs(kk - k0) < Math.abs(k - k0))) { bestN = n; k = kk; }
  }
  const W = (adv) => Math.round((adv / u) * SUB * k);
  const feas = (t) => {
    const F = [];
    for (let ph = -SUB / 2; ph < SUB / 2; ph++) {
      let h = X(t[0]) * SUB + ph, ok = true;
      for (let i = 1; i < t.length && ok; i++) { h += W(t[i - 1].adv); if (Math.round(h / SUB) !== X(t[i])) ok = false; }
      if (ok) F.push(ph);
    }
    return F;
  };
  const T = toks.map((t) => ({ g: t, skip: t.some((g) => skip.has(g.k)), X0: X(t[0]), w: t.slice(0, -1).reduce((a, g) => a + W(g.adv), 0) + W(t.at(-1).adv) }));
  for (const t of T) t.F = t.skip ? null : feas(t.g);
  const votes = new Map();
  for (let j = 1; j < T.length; j++) {
    const a = T[j - 1], b = T[j];
    if (a.skip || b.skip || !a.F.length || !b.F.length) continue;
    const S = new Set();
    for (const pa of a.F) for (const pb of b.F) S.add(b.X0 * SUB + pb - (a.X0 * SUB + pa + a.w));
    for (const s of S) votes.set(s, (votes.get(s) ?? 0) + 1);
  }
  const mx = Math.max(0, ...votes.values());
  const Sstar = [...votes].filter(([, v]) => v === mx && mx > 0).map(([s]) => s);
  return { k, W, X, T, Sstar, u, o };
}
// 편집 토막 ti 의 글자 위치를 낸다. advs: 토막 글자들의 이름상 전진폭(편집 뒤 글자열, pt), 첫 글자 X 는 X0(격자 단위).
// 반환 { xs(사용자 좌표, 진행 방향), uncertain, how, phases }
export function hwpPlace(m, ti, X0, advs) {
  const t = m.T[ti];
  const cand = new Set();
  const all = [];
  for (let ph = -SUB / 2; ph < SUB / 2; ph++) all.push(ph);
  const fromLeft = new Set(), fromRight = new Set();
  const L = m.T[ti - 1], R = m.T[ti + 1];
  const wWord = advs.reduce((a, x) => a + m.W(x), 0);
  if (L && !L.skip && L.F?.length) for (const pa of L.F) for (const s of m.Sstar) { const ph = L.X0 * SUB + pa + L.w + s - X0 * SUB; if (ph >= -SUB / 2 && ph < SUB / 2) fromLeft.add(ph); }
  if (R && !R.skip && R.F?.length) for (const pb of R.F) for (const s of m.Sstar) { const ph = R.X0 * SUB + pb - s - wWord - X0 * SUB; if (ph >= -SUB / 2 && ph < SUB / 2) fromRight.add(ph); }
  let how;
  if (fromLeft.size && fromRight.size) { for (const p of fromLeft) if (fromRight.has(p)) cand.add(p); how = cand.size ? 'both' : 'conflict'; if (!cand.size) for (const p of fromLeft) cand.add(p); }
  else if (fromLeft.size) { for (const p of fromLeft) cand.add(p); how = 'left'; }
  else if (fromRight.size) { for (const p of fromRight) cand.add(p); how = 'right'; }
  else { for (const p of all) cand.add(p); how = 'none'; }
  const pattern = (ph) => { const xs = []; let h = X0 * SUB + ph; advs.forEach((a, i) => { if (i) h += m.W(advs[i - 1]); xs.push(Math.round(h / SUB)); }); return xs; };
  const pats = new Map();
  for (const ph of cand) { const key = pattern(ph).join(','); if (!pats.has(key)) pats.set(key, []); pats.get(key).push(ph); }
  let best = null; for (const [key, phs] of pats) if (!best || phs.length > best[1].length) best = [key, phs];
  const xs = best[0].split(',').map((v) => m.o + m.u * Number(v));
  return { xs, uncertain: pats.size > 1 || how === 'conflict' || how === 'none', how, patterns: pats.size, cand: [...cand] };
}

// 줄 전체 연결 판(수정 2차 1 대안 B): 빈칸 폭 s 가 줄에서 일정하다고 보고 (s, 첫 토막 위상 φ0) 를 같이 고른다.
// 토막 j 의 시작 h_j = h_0 + Σ_{i<j}(w_i + s). 구간 밖 토막 중 위상이 [−SUB/2, SUB/2) 이고 F_j 에 드는 토막 수가 가장 큰 (s, φ0).
// 반환 { s, phi0, fit: 맞은 토막 수 / 구간 밖 토막 수, ties: 최댓값을 내는 (s,φ0) 이 주는 편집 토막 위상들 }
export function hwpChain(m, ti, advsWord) {
  const T = m.T;
  const wOf = (j) => (j === ti ? advsWord.reduce((a, x) => a + m.W(x), 0) : T[j].w);
  const train = T.map((t, j) => j).filter((j) => j !== ti && T[j].F?.length);
  if (train.length < 3) return null;
  // s 범위: 이웃 쌍 X 차에서
  const sGuess = [];
  for (let j = 1; j < T.length; j++) if (j !== ti && j - 1 !== ti) sGuess.push((T[j].X0 - T[j - 1].X0) * SUB - T[j - 1].w);
  if (!sGuess.length) return null;
  const lo = Math.min(...sGuess) - SUB, hi = Math.max(...sGuess) + SUB;
  let best = -1, ties = [];
  for (let s = lo; s <= hi; s++) for (let p0 = -SUB / 2; p0 < SUB / 2; p0++) {
    let h = T[0].X0 * SUB + p0, n = 0, phw = null;
    for (let j = 0; j < T.length; j++) {
      const ph = h - T[j].X0 * SUB;
      if (j === ti) phw = ph; else if (T[j].F?.includes(ph)) n++;
      h += wOf(j) + s;
    }
    if (n > best) { best = n; ties = [phw]; } else if (n === best) ties.push(phw);
  }
  return { fit: best / train.length, phases: [...new Set(ties)], n: train.length };
}

// 엔진용: 편집 토막의 글자 자리(수정 2차 1, 측정 전 고정한 결정 규칙).
//  1) 줄 전체 연결(hwpChain)이 구간 밖 토막의 CHAIN_FIT 이상을 맞히고, 그때의 편집 토막 위상들이 낳는 자리 무늬가 하나면 그것(확실).
//  2) 아니면 이웃 토막 연결(hwpPlace). 무늬가 하나이고 이웃이 서로 어긋나지 않으면 확실, 아니면 가장 많은 위상의 무늬 + 불확실.
// advsFull: 편집 뒤 토막 글자들의 이름상 전진폭(pt, 토막 첫 글자부터 끝까지). 반환 { xs(사용자 좌표), uncertain, how }.
export const CHAIN_FIT = 0.9;
export function gridTokenPlace(m, ti, advsFull) {
  const X0 = m.T[ti].X0;
  const pattern = (ph) => { let h = X0 * SUB + ph; return advsFull.map((a, j) => { if (j) h += m.W(advsFull[j - 1]); return Math.round(h / SUB); }); };
  const ch = hwpChain(m, ti, advsFull);
  if (ch && ch.fit >= CHAIN_FIT && ch.phases.every((ph) => ph >= -SUB / 2 && ph < SUB / 2)) {
    const pats = new Set(ch.phases.map((ph) => pattern(ph).join(',')));
    if (pats.size === 1) return { xs: [...pats][0].split(',').map((v) => m.o + m.u * Number(v)), uncertain: false, how: 'grid-chain' };
  }
  const p = hwpPlace(m, ti, X0, advsFull);
  // 수정 3차 1: 위상 근거가 없으면(none) 또는 이웃이 서로 어긋나면(conflict) 격자 모형을 쓰지 않는다(호출 쪽이 이어받기로 감, conflict 는 표시).
  if (p.how === 'none' || p.how === 'conflict') return { fallback: true, uncertain: p.how === 'conflict', how: `grid-${p.how}` };
  return { xs: p.xs, uncertain: p.uncertain, how: `grid-${p.how}` };
}
