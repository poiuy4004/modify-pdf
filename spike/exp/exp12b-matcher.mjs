// 1A-2 Task 3 수정 1차 B — 판정기(같은 폰트 매처) 설계 탐색과 검증.
// 사용: node --max-old-space-size=12288 spike/exp/exp12b-matcher.mjs explore|validate|matched|shiftcap
//   matched  — (수정 2차) 판을 맞춘 Noto Serif KR 2.003 fixture 로 같은 규칙을 다시 잰다(조사, B4 판정은 그대로).
//   shiftcap — (수정 2차) 이동을 추정해 빼는 대신 이동량에 상한을 둔 경우의 점수표(results-b.json 의 쌍을 다시 셈, 판정 없음).
//   explore  — Step 4 의 쌍(7 fixture, results.json[step4] 의 글리프 선택)을 B1(칠한 모양 거리)+B2(일률 이동 분리)로 다시 재고
//              Step 5b 규칙으로 허용 오차를 찾는다. 이 규칙은 Step 5 결과를 본 뒤 만든 것이므로 PASS 라고 부르지 않는다("탐색 결과").
//   validate — 탐색에서 고른 허용 오차(CHOSEN_TOL, 커밋으로 먼저 고정)를 이 실험에 쓰지 않았던 글꼴 집안에 그대로 적용한다.
// 결과: spike/out/exp12/results-b.json(모드별).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/targets.mjs';
import { CANDIDATES, FIXTURE_PDF, GROUP_KO } from '../lib/exp12-candidates.mjs';
import { pdfGlyphOutlinesDetailed, mergeOutlines } from '../lib/pdf-outline.mjs';
import { openFace, glyphEm, charDistances, EXP6_RULE } from '../lib/font-match.mjs';
import { filledDistance, shapeOf, shapeCenter } from '../lib/filled-shape.mjs';

const dir = join(OUT_DIR, 'exp12');
mkdirSync(dir, { recursive: true });
const f2 = (v) => (v === null || v === undefined ? '-' : !Number.isFinite(v) ? '∞' : v > EXP6_RULE.DIST_CAP ? `>${EXP6_RULE.DIST_CAP}` : v.toFixed(2));
const f4 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '-' : Number(v).toFixed(4));

// ---------- Step 5b 규칙(2026-12-03, Step 5 결과를 본 뒤, 탐색 측정 전에 고정) ----------
export const TOLS_B = [3, 4, 5, 6, 8]; // ‰ em
export const VARIANT_MIN = 0.95; // 같은 디자인 다른 파일 쌍 모두 ≥
export const WRONG_MAX = 0.5; // 이웃 굵기·다른 글꼴 쌍 모두 <
// 거리: 글자마다 후보 글리프 = { cmap 글리프 } ∪ { Step 4 의 모든 글리프 찾기가 고른 글리프(있으면) } 중 칠한 모양 거리가 작은 것.
// 이동량: 그 쌍의 글자들(양쪽 모두 잉크가 있는 글자)에서 (PDF 쪽 칠한 모양 상자 중심 − cmap 글리프 상자 중심)의 중앙값(dx, dy ‰).
// 모양 점수(tol) = (이동량을 뺀 거리 ≤ tol 인 글자) / (비교한 글자). 이동량은 점수와 따로 낸다.
// 허용 오차 고르기: 조건을 만족하는 허용 오차가 여럿이면 그 목록의 중앙값(짝수 개면 작은 쪽). 하나도 없으면 고르지 않는다.
export function chooseTol(satisfied) { return satisfied.length ? satisfied[Math.floor((satisfied.length - 1) / 2)] : null; }
export function step5bVerdict(pairs, tols = TOLS_B) {
  const perTol = {};
  for (const t of tols) {
    const badVariant = pairs.filter((p) => p.group === 'variant' && !(p.shape[t] >= VARIANT_MIN));
    const badWrong = pairs.filter((p) => (p.group === 'neighbor' || p.group === 'other') && !(p.shape[t] < WRONG_MAX));
    const minVariant = Math.min(...pairs.filter((p) => p.group === 'variant').map((p) => p.shape[t]));
    const maxWrong = Math.max(...pairs.filter((p) => p.group === 'neighbor' || p.group === 'other').map((p) => p.shape[t]));
    perTol[t] = { ok: !badVariant.length && !badWrong.length && pairs.some((p) => p.group === 'variant'), minVariant, maxWrong, badVariant: badVariant.map((p) => `${p.fixture}/${p.label}(${f4(p.shape[t])})`), badWrong: badWrong.map((p) => `${p.fixture}/${p.label}(${f4(p.shape[t])})`) };
  }
  const satisfied = tols.filter((t) => perTol[t].ok);
  return { satisfied, chosen: chooseTol(satisfied), perTol };
}

// ---------- 측정 ----------
const glyphMemo = new Map();
function candPath(entry, id) {
  const k = `${entry.key}#${id}`;
  if (!glyphMemo.has(k)) glyphMemo.set(k, glyphEm(entry.face, entry.face.getGlyph(id)));
  return glyphMemo.get(k);
}
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
// rows: charDistances 와 같은 모양의 행({ ch, gid, alt } | { missing } | { empty }). pdfMap: Map<글자, em 경로>.
export function measurePairB(pdfMap, entry, rows) {
  const use = rows.filter((r) => !r.missing && !r.empty);
  const cs = [];
  for (const r of use) {
    const a = shapeOf(pdfMap.get(r.ch)), b = shapeOf(candPath(entry, r.gid));
    if (a && b) { const ca = shapeCenter(a), cb = shapeCenter(b); cs.push([ca[0] - cb[0], ca[1] - cb[1]]); }
  }
  const dx = med(cs.map((c) => c[0])), dy = med(cs.map((c) => c[1]));
  const out = use.map((r) => {
    const p = pdfMap.get(r.ch);
    const ids = [r.gid, ...(r.alt ? [r.alt.id] : [])];
    let dShape = Infinity, dNoShift = Infinity, pick = r.gid;
    for (const id of ids) {
      const d = filledDistance(p, candPath(entry, id), { dx, dy, stopAbove: EXP6_RULE.DIST_CAP });
      if (d < dShape) { dShape = d; pick = id; }
      dNoShift = Math.min(dNoShift, filledDistance(p, candPath(entry, id), { stopAbove: EXP6_RULE.DIST_CAP }));
    }
    return { ch: r.ch, pick, dShape: Math.min(dShape, 1e9), dNoShift: Math.min(dNoShift, 1e9) };
  });
  const score = (t, key) => (out.length ? out.filter((r) => r[key] <= t).length / out.length : null);
  return { dx, dy, rows: out, shape: Object.fromEntries(TOLS_B.map((t) => [t, score(t, 'dShape')])), noShift: Object.fromEntries(TOLS_B.map((t) => [t, score(t, 'dNoShift')])), compared: out.length };
}

function pctl(sorted, q) { return sorted.length ? sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] : null; }
function distOf(values) { const s = [...values].sort((a, b) => a - b); return { n: s.length, min: s[0], median: pctl(s, 0.5), p95: pctl(s, 0.95), max: s.at(-1) }; }

function report(name, pairs, v) {
  for (const p of pairs) {
    const ds = p.rows.map((r) => r.dShape).sort((a, b) => a - b);
    console.log(`  ${p.fixture.padEnd(24)} ${GROUP_KO[p.group].padEnd(12)} ${p.label.padEnd(36)} 이동 (${p.dx.toFixed(1)}, ${p.dy.toFixed(1)})‰ | 모양 점수 ${TOLS_B.map((t) => `${t}‰ ${f4(p.shape[t])}`).join(' ')} | 이동 안 뺀 칠한 모양 ${TOLS_B.map((t) => f4(p.noShift[t])).join(' ')} | 거리 중앙 ${f2(pctl(ds, 0.5))} 95% ${f2(pctl(ds, 0.95))} 최대 ${f2(ds.at(-1))} | 비교 ${p.compared}`);
  }
  console.log(`\n${name} 집단별 칠한 모양 거리(이동 뺀 뒤, ‰):`);
  console.table(['same', 'variant', 'neighbor', 'other'].map((g) => { const d = distOf(pairs.filter((p) => p.group === g).flatMap((p) => p.rows.map((r) => r.dShape))); return { 집단: GROUP_KO[g], 쌍: pairs.filter((p) => p.group === g).length, 글자: d.n, 최소: f2(d.min), 중앙: f2(d.median), '95%': f2(d.p95), 최대: f2(d.max) }; }));
  console.log(`${name} 허용 오차별:`);
  for (const t of TOLS_B) { const q = v.perTol[t]; console.log(`  ${t}‰: ${q.ok ? '조건 만족' : '불만족'}; variant 최소 ${f4(q.minVariant)} 이웃·다른 최대 ${f4(q.maxWrong)}; 0.95 미만 variant [${q.badVariant.join(', ')}]; 0.5 이상 이웃·다른 [${q.badWrong.join(', ')}]`); }
}

// B5: 글자 단위 여유 — fixture 마다, 글자마다 가장 가까운 이웃 굵기 글리프의 거리(이동 뺀 칠한 모양).
function neighborMargin(pairs) {
  const byFix = {};
  for (const p of pairs.filter((x) => x.group === 'neighbor')) for (const r of p.rows) {
    const k = `${p.fixture}|${r.ch}`;
    byFix[k] = Math.min(byFix[k] ?? Infinity, r.dShape);
  }
  const fixtures = [...new Set(pairs.map((p) => p.fixture))];
  const rows = fixtures.map((f) => { const d = distOf(Object.entries(byFix).filter(([k]) => k.startsWith(`${f}|`)).map(([, v]) => v)); return { fixture: f, 글자: d.n, 최소: f2(d.min), '5%': f2(d.n ? [...Object.entries(byFix).filter(([k]) => k.startsWith(`${f}|`)).map(([, v]) => v)].sort((a, b) => a - b)[Math.max(0, Math.ceil(0.05 * d.n) - 1)] : null), 중앙: f2(d.median), 최대: f2(d.max) }; });
  console.log('\nB5 글자 단위 여유: 글자마다 가장 가까운 이웃 굵기와의 거리(이동 뺀 칠한 모양, ‰):');
  console.table(rows.filter((r) => r.글자));
  return { perChar: byFix, table: rows };
}

function save(name, data) {
  const p = join(dir, 'results-b.json');
  const all = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {};
  all[name] = { at: new Date().toISOString(), ...data };
  writeFileSync(p, JSON.stringify(all, null, 1));
}

async function explore() {
  const step4 = JSON.parse(readFileSync(join(dir, 'results.json'), 'utf8')).step4;
  if (!step4) throw new Error('results.json[step4] 없음 — exp12 step4 를 먼저 돌릴 것');
  const pairs = [];
  for (const fx of step4.data.fixtures) {
    const t0 = Date.now();
    const pdfMap = mergeOutlines((await pdfGlyphOutlinesDetailed(FIXTURE_PDF(fx.id))).fonts);
    const cands = CANDIDATES[fx.id]();
    for (const sp of fx.pairs) {
      const c = cands.find((x) => x.spec.label === sp.label && x.group === sp.group);
      if (!c) throw new Error(`후보표에 없는 쌍 ${fx.id}/${sp.label}`);
      const m = measurePairB(pdfMap, openFace(c.spec), sp.rows);
      pairs.push({ fixture: fx.id, group: sp.group, label: sp.label, ...m });
    }
    console.log(`  [${fx.id}] ${Date.now() - t0}ms`);
  }
  const v = step5bVerdict(pairs);
  report('탐색', pairs, v);
  const nm = neighborMargin(pairs);
  // 대조(기대 고정): 같은 파일 쌍은 모든 허용 오차에서 모양 점수 1, 이동량 |dx|,|dy| ≤ 0.5‰.
  const sameBad = pairs.filter((p) => p.group === 'same' && (TOLS_B.some((t) => p.shape[t] !== 1) || Math.abs(p.dx) > 0.5 || Math.abs(p.dy) > 0.5));
  console.log(`대조 같은 파일: ${sameBad.length ? 'ERROR ' + sameBad.map((p) => `${p.fixture}/${p.label}`).join(',') : 'PASS(모든 허용 오차 1, 이동 0.5‰ 안)'}`);
  // 일부러 틀린 양성 대조: 나눔고딕을 Pretendard 의 variant 로 붙이면 어떤 허용 오차도 만족하면 안 된다.
  const ctl = step5bVerdict(pairs.map((p) => (p.fixture === 'ko-pretendard' && p.label === 'NanumGothic' ? { ...p, group: 'variant' } : p)));
  console.log(`양성 대조(나눔고딕을 Pretendard variant 로): ${ctl.satisfied.length ? 'ERROR 만족 ' + ctl.satisfied.join(',') : 'PASS(만족하는 허용 오차 없음)'}`);
  console.log(`\n탐색 결과(PASS 아님): 조건을 만족하는 허용 오차 [${v.satisfied.join(', ')}]‰ → 고른 값 ${v.chosen ?? '없음'}‰`);
  save('explore', { verdict: v, sameControl: sameBad.length ? 'ERROR' : 'PASS', wrongControl: ctl.satisfied.length ? 'ERROR' : 'PASS', neighborMargin: nm.table, pairs });
}

// 수정 2차 조사(결과를 보고 정하는 것이므로 다음 단계의 설계 후보로만): 이동 상한 cap(‰).
// max(|dx|,|dy|) ≤ cap 이면 이동 뺀 모양 점수를, 넘으면 이동을 빼지 않은 점수를 쓴다. 넘는데 이동 뺀 점수가 ≥ 0.95 인 쌍은
// '모양은 같으나 이동 있음'으로 따로 센다(같은 폰트로도, 다른 폰트로도 세지 않음).
function shiftCap(tol = 6, caps = [1, 2]) {
  const all = JSON.parse(readFileSync(join(dir, 'results-b.json'), 'utf8'));
  const sets = [['탐색', all.explore?.pairs], ['검증', all.validate?.pairs], ['판을 맞춘 Serif', all.matched?.pairs?.filter((p) => p.group !== 'oldversion')]];
  const rows = [];
  for (const cap of caps) for (const [name, pairs] of sets) {
    if (!pairs) { console.log(`${name}: results-b.json 에 없음`); continue; }
    for (const p of pairs.filter((x) => x.group !== 'same')) {
      const off = Math.max(Math.abs(p.dx), Math.abs(p.dy));
      const within = off <= cap;
      const score = within ? p.shape[tol] : p.noShift[tol];
      const cls = score >= VARIANT_MIN ? '같음' : !within && p.shape[tol] >= VARIANT_MIN ? '모양 같음·이동 있음' : score < WRONG_MAX ? '다름' : '애매(0.5~0.95)';
      rows.push({ cap, set: name, fixture: p.fixture, group: p.group, label: p.label, off, shape: p.shape[tol], noShift: p.noShift[tol], score, cls });
    }
  }
  for (const cap of caps) {
    console.log(`\n이동 상한 ${cap}‰ (허용 오차 ${tol}‰):`);
    console.table(['탐색', '검증', '판을 맞춘 Serif'].flatMap((set) => ['variant', 'neighbor', 'other'].map((g) => {
      const r = rows.filter((x) => x.cap === cap && x.set === set && x.group === g);
      const c = (k) => r.filter((x) => x.cls === k).length;
      return { 집합: set, 집단: GROUP_KO[g], 쌍: r.length, 같음: c('같음'), '모양 같음·이동 있음': c('모양 같음·이동 있음'), '애매': c('애매(0.5~0.95)'), 다름: c('다름') };
    }).filter((x) => x.쌍)));
    for (const x of rows.filter((y) => y.cap === cap && ((y.group === 'variant' && y.cls !== '같음') || (y.group !== 'variant' && y.cls !== '다름')))) console.log(`  ${x.set} ${x.fixture} ${GROUP_KO[x.group]} ${x.label}: 이동 ${x.off.toFixed(2)}‰, 이동 뺀 ${x.shape.toFixed(4)}, 안 뺀 ${x.noShift.toFixed(4)} → ${x.cls}`);
  }
  save('shiftcap', { tol, caps, rows });
}

const mode = process.argv[2];
if (mode === 'explore') await explore();
else if (mode === 'validate') { const { validate } = await import('./exp12b-validate.mjs'); await validate({ measurePairB, step5bVerdict, report, neighborMargin, save, TOLS_B }); }
else if (mode === 'matched') { const { validateMatched } = await import('./exp12b-validate.mjs'); await validateMatched({ measurePairB, step5bVerdict, report, save, TOLS_B }); }
else if (mode === 'shiftcap') shiftCap();
else { console.error('사용: explore|validate|matched|shiftcap'); process.exit(2); }
