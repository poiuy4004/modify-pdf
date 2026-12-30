// 1A-2 Task 3: 다른 폰트 파일(같은 디자인의 다른 판·형식·포장)로 하는 같은 폰트 판정, 그리고 그 파일로 넣은 글자가 눈에 보이게 다른가.
// 사용: node spike/exp/exp12-font-variants.mjs step2|step4|step6
//   step2 — Type 1(ko-pretendard)에 exp6 과 같은 후보·같은 규칙(윤곽 2‰, 맞는 후보 ≥ 0.99, 틀린 후보 < 0.5).
//   step4 — 7개 fixture(1A 6종 + Noto Sans KR) × 후보(같은 파일 / 같은 디자인 다른 파일 / 이웃 굵기 / 다른 글꼴)의
//           글자별 거리 분포와 허용 오차 2·5·10·20‰ 점수표, 그리고 Step 5 판정.
//   step6 — 같은 디자인 다른 파일마다 exp5 편집(Type 3 문서는 Task 2 방식)을 하고 세 엔진에서 정답과 견준다(판정 없음, 표).
// PDF 쪽 윤곽은 lib/pdf-outline.mjs(PDF.js 경로 / Type 3 CharProcs), 후보 비교는 lib/font-match.mjs.
// 결과: spike/out/exp12/results.json(모드별). FAIL·ERROR·NEEDS_EYE 가 있으면 종료 코드 1.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR } from '../lib/targets.mjs';
import { ext, sys, CANDIDATES, FIXTURE_PDF, TRUTH_PDF, ALL_FIXTURES, GROUPS, GROUP_KO } from '../lib/exp12-candidates.mjs';
import { pdfGlyphOutlinesDetailed, mergeOutlines } from '../lib/pdf-outline.mjs';
import { EXP6_RULE, EXP6_WRONG, openFace, charDistances, scoreAt, emDistance, glyphEm, boxOf, BEYOND_CAP, clearFaceCache } from '../lib/font-match.mjs';
import { makeEdit as makeEditLib, insertedOutlineCheck as insertedOutlineCheckLib, judgeEdit as judgeEditLib, JUDGE_ENGINES } from '../lib/exp12-edit.mjs';

const dir = join(OUT_DIR, 'exp12');
mkdirSync(dir, { recursive: true });
const mode = process.argv[2];
const f2 = (v) => (v === null || v === undefined ? '-' : !Number.isFinite(v) ? '∞' : v > EXP6_RULE.DIST_CAP ? `>${EXP6_RULE.DIST_CAP}` : v.toFixed(2));
const f4 = (v) => (v === null || v === undefined || !Number.isFinite(v) ? '-' : Number(v).toFixed(4));

// ---------- 결과 기록(exp11 과 같은 방식) ----------
function saveResults(name, checks, data) {
  const p = join(dir, 'results.json');
  const all = existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {};
  all[name] = { at: new Date().toISOString(), checks, data };
  writeFileSync(p, JSON.stringify(all, null, 1));
  const tally = {};
  for (const c of checks) tally[c.status] = (tally[c.status] ?? 0) + 1;
  console.log(`results.json[${name}]: ${JSON.stringify(tally)}`);
  if (checks.some((c) => ['FAIL', 'ERROR', 'NEEDS_EYE'].includes(c.status))) process.exitCode = 1;
}


// ---------- Step 2 ----------
// exp6 과 같은 후보(맞는 후보 Pretendard-Regular + EXP6_WRONG['ko-pretendard'])·같은 규칙(EXP6_RULE: 윤곽 2‰, cmap 글리프만,
// 맞는 후보 ≥ 0.99, 틀린 후보 모두 < 0.5, 비교 글자 ≥ 5, 맞는 후보 비교 범위 ≥ 80%, 읽지 못한 글자 ≤ 20%). 모든 글리프 찾기는 참고로만.
// 일부러 틀린 양성 대조: 맞는 후보 자리에 Pretendard-Medium 을 두면 '못 가름' 이어야 한다(아니면 ERROR).
function exp6Verdict(rows, total) {
  const R = EXP6_RULE;
  const right = rows.find((r) => r.right);
  if (right.compared / total < R.MIN_COVERAGE) return { verdict: '불가', reason: `맞는 후보 비교 범위 ${right.compared}/${total}` };
  const few = rows.filter((r) => r.compared < R.MIN_CHARS);
  if (few.length) return { verdict: '불가', reason: `비교 글자 ${R.MIN_CHARS} 미만: ${few.map((r) => r.label).join(',')}` };
  const bad = rows.filter((r) => !r.right && r.score >= R.DIFF_MAX);
  if (right.score >= R.SAME_MIN && !bad.length) return { verdict: '갈림', reason: '' };
  const why = [];
  if (right.score < R.SAME_MIN) why.push(`맞는 후보 ${right.score.toFixed(2)} < ${R.SAME_MIN}`);
  if (bad.length) why.push(`틀린 후보 중 ${R.DIFF_MAX} 이상: ${bad.map((r) => `${r.label}(${r.score.toFixed(2)})`).join(', ')}`);
  return { verdict: '못 가름', reason: why.join('; ') };
}
function step2Rows(pdfMap, rightPs, fixture = 'ko-pretendard') {
  const cands = [{ ps: rightPs, kind: '맞음', right: true }, ...EXP6_WRONG[fixture].filter((w) => w.ps !== rightPs).map((w) => ({ ...w, right: false }))];
  return cands.map((c) => {
    const rows = charDistances(pdfMap, openFace(sys(c.ps)));
    const plain = scoreAt(rows, EXP6_RULE.OUTLINE_TOL, { useSearch: false });
    const srch = scoreAt(rows, EXP6_RULE.OUTLINE_TOL, { useSearch: true });
    const d = rows.filter((r) => r.dCmap !== undefined).map((r) => r.dCmap).sort((a, b) => a - b);
    return { label: c.ps, kind: c.kind, right: c.right, score: plain.score, compared: plain.compared, missing: plain.missing, searchScore: srch.score, medianDist: d[Math.floor(d.length / 2)], misses: rows.filter((r) => r.dCmap > EXP6_RULE.OUTLINE_TOL).map((r) => `${r.ch}(${f2(r.dCmap)})`) };
  });
}
async function step2() {
  const id = 'ko-pretendard';
  const d = await pdfGlyphOutlinesDetailed(FIXTURE_PDF(id));
  const pdfMap = mergeOutlines(d.fonts);
  const total = pdfMap.size;
  const checks = [];
  console.log(`${id}: PDF 쪽 폰트 ${d.meta.map((m) => `${m.format}(${m.name}, ${m.source}, ${m.chars}글자)`).join(' + ')}; 문자 ${total}개; 읽기 문제 ${d.problems.length}${d.problems.length ? ': ' + d.problems.join(' | ') : ''}`);
  const unreadableShare = d.problems.length / total;
  const rows = step2Rows(pdfMap, 'Pretendard-Regular');
  console.table(rows.map((r) => ({ 후보: r.label, 구분: r.kind, 윤곽점수: r.score.toFixed(2), 비교글자: `${r.compared}/${total}`, 중앙거리: f2(r.medianDist), 찾기포함_참고: r.searchScore.toFixed(2) })));
  const v = unreadableShare > EXP6_RULE.MAX_UNREADABLE ? { verdict: '불가', reason: '읽지 못한 글자 20% 초과' } : exp6Verdict(rows, total);
  console.log(`  윤곽 방법: ${v.verdict}${v.reason ? ' — ' + v.reason : ''}`);
  const ctl = exp6Verdict(step2Rows(pdfMap, 'Pretendard-Medium'), total);
  console.log(`  양성 대조(맞는 후보 자리에 Medium): ${ctl.verdict} — ${ctl.reason}`);
  checks.push({ name: 'Step 2: Type 1(ko-pretendard) 윤곽 판정(exp6 규칙)', status: v.verdict === '갈림' ? 'PASS' : v.verdict === '불가' ? 'ERROR' : 'FAIL', detail: `${v.verdict} ${v.reason}` });
  checks.push({ name: 'Step 2 양성 대조: 맞는 후보를 Medium 으로 바꾸면 못 가름', status: ctl.verdict === '못 가름' ? 'PASS' : 'ERROR', detail: `${ctl.verdict} ${ctl.reason}` });
  // (수정 1차) 이 검사가 PASS 를 낼 수 있음을 보이는 대조: 같은 규칙·같은 코드를 TrueType fixture(ko-nanumgothic, exp6 후보)에 쓰면 '갈림'.
  const pm2 = mergeOutlines((await pdfGlyphOutlinesDetailed(FIXTURE_PDF('ko-nanumgothic'))).fonts);
  const ok2 = exp6Verdict(step2Rows(pm2, 'NanumGothic', 'ko-nanumgothic'), pm2.size);
  console.log(`  통과 가능 대조(ko-nanumgothic 에 같은 규칙): ${ok2.verdict}${ok2.reason ? ' — ' + ok2.reason : ''}`);
  checks.push({ name: 'Step 2 통과 가능 대조: 같은 규칙을 ko-nanumgothic(TrueType)에 쓰면 갈림', status: ok2.verdict === '갈림' ? 'PASS' : 'ERROR', detail: `${ok2.verdict} ${ok2.reason}` });
  for (const c of checks) console.log(`${c.status} ${c.name}: ${c.detail}`);
  saveResults('step2', checks, { meta: d.meta, problems: d.problems, rows });
}

// ---------- Step 4·5 ----------
export const TOLS = [2, 5, 10, 20]; // ‰ em
export const VARIANT_MIN = 0.95; // 같은 디자인 다른 파일 쌍의 점수 하한(모든 쌍)
export const WRONG_MAX = 0.5; // 이웃 굵기·다른 글꼴 쌍의 점수 상한(모든 쌍, 미만이어야 함)

function pctl(sorted, q) { return sorted.length ? sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] : null; }
function dist(values) {
  const s = [...values].sort((a, b) => a - b);
  return { n: s.length, min: s[0], median: pctl(s, 0.5), p95: pctl(s, 0.95), max: s.at(-1) };
}

// Step 5 규칙: 어떤 허용 오차 하나에서 variant 쌍이 모두 ≥ VARIANT_MIN 이고 neighbor·other 쌍이 모두 < WRONG_MAX 이면 PASS.
// pairs: [{ group, scores: { [tol]: 점수 } }]. 반환: { pass, at: [통과한 허용 오차], perTol: { tol: { ok, badVariant, badWrong } } }
export function step5Verdict(pairs) {
  const perTol = {};
  for (const t of TOLS) {
    const badVariant = pairs.filter((p) => p.group === 'variant' && !(p.scores[t] >= VARIANT_MIN));
    const badWrong = pairs.filter((p) => (p.group === 'neighbor' || p.group === 'other') && !(p.scores[t] < WRONG_MAX));
    perTol[t] = { ok: badVariant.length === 0 && badWrong.length === 0 && pairs.some((p) => p.group === 'variant'), badVariant: badVariant.map((p) => `${p.fixture}/${p.label}(${f4(p.scores[t])})`), badWrong: badWrong.map((p) => `${p.fixture}/${p.label}(${f4(p.scores[t])})`) };
  }
  const at = TOLS.filter((t) => perTol[t].ok);
  return { pass: at.length > 0, at, perTol };
}

// 조사(판정에 쓰지 않음): 쌍 전체에 하나의 평행 이동(글자별 상자 중심 차의 중앙값)을 주면 cmap 글리프 거리가 얼마가 되는가.
// "모양은 같고 글자 전체가 옮겨진 판"(예: 원점·기준선을 바꾼 재포장)을 "모양이 다른 판"과 가르려는 것이다.
function shiftProbe(pdfMap, entry) {
  const face = entry.face, pairs = [];
  for (const [ch, p] of pdfMap) {
    const g = face.glyphForCodePoint(ch.codePointAt(0));
    if (!g || g.id === 0 || !p.some((s) => s[0] === 'M')) continue;
    const cp = glyphEm(face, g);
    if (!cp.some((s) => s[0] === 'M')) continue;
    pairs.push({ ch, p, cp });
  }
  const med = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
  const ctr = (path) => { const b = boxOf(path); return [(b[0] + b[2]) / 2000, -(b[1] + b[3]) / 2000]; }; // ‰·y 아래 → em·y 위
  const dx = med(pairs.map((q) => ctr(q.p)[0] - ctr(q.cp)[0])), dy = med(pairs.map((q) => ctr(q.p)[1] - ctr(q.cp)[1]));
  const mv = (path) => path.map((s) => (s[0] === 'Z' ? s : [s[0], ...s.slice(1).map((v, i) => v + (i % 2 === 0 ? dx : dy))]));
  const d = pairs.map((q) => Math.min(emDistance(q.p, mv(q.cp), { stopAbove: EXP6_RULE.DIST_CAP }), BEYOND_CAP));
  const scores = Object.fromEntries(TOLS.map((t) => [t, d.length ? d.filter((v) => v <= t).length / d.length : null]));
  const sd = [...d].sort((x, y) => x - y);
  return { dxPermille: dx * 1000, dyPermille: dy * 1000, scores, median: pctl(sd, 0.5), max: sd.at(-1) };
}

async function measureFixture(id) {
  const t0 = Date.now();
  const d = await pdfGlyphOutlinesDetailed(FIXTURE_PDF(id));
  const pdfMap = mergeOutlines(d.fonts);
  const out = { id, meta: d.meta, problems: d.problems, chars: pdfMap.size, pairs: [] };
  for (const c of CANDIDATES[id]()) {
    const t1 = Date.now();
    const rows = charDistances(pdfMap, openFace(c.spec));
    const scores = {}, plain = {};
    for (const t of TOLS) { scores[t] = scoreAt(rows, t, { useSearch: true }).score; plain[t] = scoreAt(rows, t, { useSearch: false }).score; }
    const cmp = scoreAt(rows, 2, { useSearch: true });
    const shift = shiftProbe(pdfMap, openFace(c.spec));
    const pair = { fixture: id, group: c.group, label: c.spec.label, file: c.spec.file, scores, plain, shift, compared: cmp.compared, missing: cmp.missing, rows: rows.map((r) => ({ ...r, dCmap: r.dCmap === Infinity ? 'Infinity' : r.dCmap, dBest: r.dBest === Infinity ? 'Infinity' : r.dBest })), ms: Date.now() - t1 };
    out.pairs.push(pair);
    console.log(`  ${id.padEnd(22)} ${GROUP_KO[c.group].padEnd(12)} ${c.spec.label.padEnd(34)} 비교 ${cmp.compared}/${pdfMap.size}(없음 ${cmp.missing}) | 점수(찾기) ${TOLS.map((t) => `${t}‰ ${f4(scores[t])}`).join(' ')} | cmap만 ${TOLS.map((t) => f4(plain[t])).join(' ')} | [조사] 평행 이동 (${shift.dxPermille.toFixed(1)}, ${shift.dyPermille.toFixed(1)})‰ 뒤 cmap ${TOLS.map((t) => f4(shift.scores[t])).join(' ')} 최대 ${f2(shift.max)} | 대체 글리프 ${rows.filter((r) => r.alt).map((r) => `${r.ch}→${r.alt.id}(${f2(r.dCmap)}→${f2(r.alt.dist)})`).join(' ') || '-'} | ${pair.ms}ms`);
  }
  console.log(`  ${id}: PDF 쪽 ${d.meta.map((m) => `${m.format}(${m.source}, ${m.chars}글자)`).join(' + ')}; 문자 ${pdfMap.size}; 읽기 문제 ${d.problems.length}; ${Date.now() - t0}ms`);
  return out;
}

async function step4() {
  const only = process.argv[3]; // 조사용: fixture 하나만(판정을 내지 않음)
  const fixtures = only ? [only] : ALL_FIXTURES;
  const results = [];
  for (const id of fixtures) {
    results.push(await measureFixture(id));
    // (수정 1차, 조사 스위치) EXP12_CLEAR_FACE_CACHE=1 이면 fixture 마다 폰트 캐시를 비운다 — 메모리 부족의 원인을 가리려는 것. 측정값은 바뀌지 않는다.
    if (process.env.EXP12_CLEAR_FACE_CACHE === '1') { const n = clearFaceCache(); console.log(`  [조사] 폰트 캐시 ${n}개 비움; heapUsed ${(process.memoryUsage().heapUsed / 2 ** 20).toFixed(0)}MB`); }
  }
  const pairs = results.flatMap((r) => r.pairs);
  const num = (v) => (v === 'Infinity' ? Infinity : v);
  // 분포: 집단별로 모든 쌍의 글자별 거리(빈 글자·없는 글자 제외)를 모은다. dBest(정식: 모든 글리프 찾기 포함)와 dCmap(참고).
  const distTable = GROUPS.map((g) => {
    const rs = pairs.filter((p) => p.group === g).flatMap((p) => p.rows.filter((r) => r.dCmap !== undefined));
    return { group: g, pairs: pairs.filter((p) => p.group === g).length, best: dist(rs.map((r) => num(r.dBest))), cmap: dist(rs.map((r) => num(r.dCmap))) };
  });
  console.log('\n집단별 글자 거리 분포(‰ em; 정식 = 후보 폰트의 모든 글리프 중 가장 가까운 것, 참고 = cmap 글리프):');
  console.table(distTable.map((t) => ({ 집단: GROUP_KO[t.group], 쌍: t.pairs, 글자: t.best.n, 최소: f2(t.best.min), 중앙: f2(t.best.median), '95%': f2(t.best.p95), 최대: f2(t.best.max), cmap_중앙: f2(t.cmap.median), cmap_95: f2(t.cmap.p95), cmap_최대: f2(t.cmap.max) })));
  // 쌍별 글자 거리 최댓값(그 쌍이 모든 글자에서 같다고 볼 수 있는 가장 작은 허용 오차)
  console.log('쌍별 글자 거리 최댓값·95%(정식):');
  for (const p of pairs) {
    const v = p.rows.filter((r) => r.dCmap !== undefined).map((r) => num(r.dBest)).sort((a, b) => a - b);
    p.maxBest = v.at(-1); p.p95Best = pctl(v, 0.95); p.medBest = pctl(v, 0.5);
    console.log(`  ${p.fixture.padEnd(22)} ${GROUP_KO[p.group].padEnd(12)} ${p.label.padEnd(34)} 중앙 ${f2(p.medBest)} 95% ${f2(p.p95Best)} 최대 ${f2(p.maxBest)}`);
  }
  const checks = [];
  // 대조 1(기대 고정): 같은 파일 쌍은 2‰ 에서 점수 1. 아니면 측정을 믿을 수 없으므로 ERROR.
  for (const p of pairs.filter((x) => x.group === 'same')) checks.push({ name: `대조: 같은 파일 ${p.fixture}/${p.label} 2‰ 점수 1`, status: p.scores[2] === 1 ? 'PASS' : 'ERROR', detail: `${f4(p.scores[2])}` });
  // 비교 글자가 너무 적으면 그 쌍의 점수를 믿을 수 없음(exp6 의 MIN_CHARS)
  for (const p of pairs.filter((x) => x.compared < EXP6_RULE.MIN_CHARS)) checks.push({ name: `비교 글자 부족 ${p.fixture}/${p.label}`, status: 'ERROR', detail: `${p.compared}` });
  const v = step5Verdict(pairs);
  console.log('\nStep 5 허용 오차별:');
  for (const t of TOLS) console.log(`  ${t}‰: ${v.perTol[t].ok ? '조건 만족' : '불만족'}; 0.95 미만 variant ${v.perTol[t].badVariant.length}쌍 [${v.perTol[t].badVariant.join(', ')}]; 0.5 이상 이웃·다른 ${v.perTol[t].badWrong.length}쌍 [${v.perTol[t].badWrong.join(', ')}]`);
  // 일부러 틀린 양성 대조: 다른 글꼴(나눔고딕)을 Pretendard fixture 의 variant 로 잘못 붙이면 어느 허용 오차에서도 통과하면 안 된다.
  const wrongLabel = pairs.map((p) => (p.fixture === 'ko-pretendard' && p.label === 'NanumGothic' ? { ...p, group: 'variant' } : p));
  const ctl = step5Verdict(wrongLabel);
  // (수정 1차) 이 판정이 PASS 를 낼 수 있음을 보이는 대조: variant 를 빼고 같은 파일 쌍을 variant 로 붙이면 통과해야 한다.
  const sameAsVariant = pairs.filter((p) => p.group !== 'variant').map((p) => (p.group === 'same' ? { ...p, group: 'variant' } : p));
  const ctlPass = step5Verdict(sameAsVariant);
  // 모든 글리프 찾기 때문에 틀린 후보 점수가 오르는가
  const raised = pairs.filter((p) => p.group === 'neighbor' || p.group === 'other').flatMap((p) => TOLS.filter((t) => p.scores[t] > p.plain[t]).map((t) => `${p.fixture}/${p.label}@${t}‰ ${f4(p.plain[t])}→${f4(p.scores[t])}`));
  console.log(`모든 글리프 찾기로 이웃·다른 후보 점수가 오른 곳: ${raised.length ? raised.join(', ') : '없음'}`);
  if (only) {
    checks.push({ name: `조사용 실행(${only}만): Step 5 판정 안 냄`, status: 'ERROR', detail: '전체 fixture 로 돌려야 판정' });
  } else {
    if (!ctl.pass && wrongLabel.some((p) => p.fixture === 'ko-pretendard' && p.label === 'NanumGothic')) checks.push({ name: '양성 대조: 나눔고딕을 Pretendard 의 variant 로 붙이면 Step 5 불통과', status: 'PASS', detail: `통과 허용 오차 없음` });
    else checks.push({ name: '양성 대조: 나눔고딕을 Pretendard 의 variant 로 붙이면 Step 5 불통과', status: 'ERROR', detail: `통과 허용 오차 [${ctl.at.join(',')}]` });
    checks.push({ name: 'Step 5 통과 가능 대조: 같은 파일 쌍을 variant 로 붙이면 통과', status: ctlPass.pass ? 'PASS' : 'ERROR', detail: `통과 허용 오차 [${ctlPass.at.join(',')}]` });
    checks.push({ name: 'Step 5: 한 허용 오차에서 variant 모두 ≥ 0.95, 이웃·다른 모두 < 0.5', status: v.pass ? 'PASS' : 'FAIL', detail: v.pass ? `만족하는 허용 오차 ${v.at.join(', ')}‰` : '만족하는 허용 오차 없음' });
  }
  for (const c of checks) console.log(`${c.status} ${c.name}: ${c.detail}`);
  saveResults(only ? `step4-${only}` : 'step4', checks, { distTable, verdict: v, raised, fixtures: results });
}

// ---------- Step 6 ----------
// 편집마다: exp5 편집(이웃이 Type 3 이면 Task 2 방식)을 후보 파일로 하고, '해지' 를 세 엔진에서 정답과 견준다.
// 대조(기대 고정): same 은 1A 와 같은 파일(기준), neighbor 는 일부러 틀린 양성 대조 — 세 엔진 모두 VISIBLE 이어야 한다(아니면 ERROR).
const FIND = '기간', REPLACE = '해지';
const STEP6_EDITS = () => [
  ...['ko-nanumgothic', 'ko-chrome-nanumgothic'].flatMap((id) => [
    { id, group: 'same', spec: sys('NanumGothic') }, { id, group: 'variant', spec: ext('gf-nanumgothic-regular') }, { id, group: 'neighbor', spec: ext('gf-nanumgothic-bold') }]),
  { id: 'ko-nanummyeongjo', group: 'same', spec: sys('NanumMyeongjo') },
  { id: 'ko-nanummyeongjo', group: 'variant', spec: ext('gf-nanummyeongjo-regular') },
  ...['ko-pretendard', 'ko-chrome-pretendard'].flatMap((id) => [
    { id, group: 'same', spec: sys('Pretendard-Regular') },
    { id, group: 'variant', spec: ext('pretendard-1.3.9-ttf-regular') },
    { id, group: 'variant', spec: ext('pretendard-1.3.9-variable', { wght: 400, instance: 'Regular' }) },
    { id, group: 'variant', spec: ext('pretendard-1.3.9-woff2-regular') },
    { id, group: 'variant', spec: ext('pretendard-1.3.8-otf-regular') },
    { id, group: 'neighbor', spec: ext('pretendard-1.3.9-ttf-medium') }]),
  { id: 'ko-notosanskr', group: 'same', spec: ext('noto-cjk-notosanskr-regular') },
  { id: 'ko-notosanskr', group: 'variant', spec: ext('source-han-sans-kr-regular') },
  { id: 'ko-notosanskr', group: 'variant', spec: ext('source-han-sans-k-regular') },
  { id: 'ko-notosanskr', group: 'variant', spec: ext('gf-notosanskr-variable', { wght: 400, instance: 'Regular' }) },
  { id: 'ko-notosanskr', group: 'neighbor', spec: ext('noto-cjk-notosanskr-medium') },
];
// 사람이 stacked 비교 그림(spike/out/exp12/step6/sheets/<편집>-all.png)을 열어 본 결과. 키 = `${편집 태그}:${엔진}`,
// 값 = { see: 'same'(구별 안 됨) | 'different'(구별됨) | 'unclear'(판단 어려움), note }. variant 칸은 모두 본다(도구가 같은 굵기의
// 고딕↔고딕 교체를 보증하지 못하므로 — instrument-notes). same·neighbor 칸은 limits/positionSuspect 가 선 칸만.
// 2026-12-03 실행분 그림을 보고 기록.
export const EYE = {
  'ko-nanumgothic--gf-nanumgothic-regular:poppler': { see: 'unclear', note: '결과·정답 칸을 나란히 보면 거의 같아 보이나 차이 칸에 글자 위·아래 가장자리 띠(넣은 글자가 0.53pt 위로 뜸: 44‰×12pt)' },
  'ko-nanumgothic--gf-nanumgothic-regular:mac': { see: 'unclear', note: '결과·정답 칸을 나란히 보면 거의 같아 보이나 차이 칸에 글자 위·아래 가장자리 띠(넣은 글자가 0.53pt 위로 뜸: 44‰×12pt)' },
  'ko-nanumgothic--gf-nanumgothic-regular:pdfjs': { see: 'unclear', note: '결과·정답 칸을 나란히 보면 거의 같아 보이나 차이 칸에 글자 위·아래 가장자리 띠(넣은 글자가 0.53pt 위로 뜸: 44‰×12pt)' },
  'ko-chrome-nanumgothic--gf-nanumgothic-regular:poppler': { see: 'unclear', note: '결과·정답 칸을 나란히 보면 거의 같아 보이나 차이 칸에 글자 위·아래 가장자리 띠(넣은 글자가 0.53pt 위로 뜸: 44‰×12pt)' },
  'ko-chrome-nanumgothic--gf-nanumgothic-regular:mac': { see: 'unclear', note: '결과·정답 칸을 나란히 보면 거의 같아 보이나 차이 칸에 글자 위·아래 가장자리 띠(넣은 글자가 0.53pt 위로 뜸: 44‰×12pt)' },
  'ko-chrome-nanumgothic--gf-nanumgothic-regular:pdfjs': { see: 'unclear', note: '결과·정답 칸을 나란히 보면 거의 같아 보이나 차이 칸에 글자 위·아래 가장자리 띠(넣은 글자가 0.53pt 위로 뜸: 44‰×12pt)' },
  'ko-nanumgothic--gf-nanumgothic-bold:poppler': { see: 'different', note: '굵기 차이가 바로 보임' },
  'ko-nanumgothic--gf-nanumgothic-bold:mac': { see: 'different', note: '굵기 차이가 바로 보임' },
  'ko-nanumgothic--gf-nanumgothic-bold:pdfjs': { see: 'different', note: '굵기 차이가 바로 보임' },
  'ko-chrome-nanumgothic--gf-nanumgothic-bold:poppler': { see: 'different', note: '굵기 차이가 바로 보임' },
  'ko-chrome-nanumgothic--gf-nanumgothic-bold:mac': { see: 'different', note: '굵기 차이가 바로 보임' },
  'ko-chrome-nanumgothic--gf-nanumgothic-bold:pdfjs': { see: 'different', note: '굵기 차이가 바로 보임' },
  'ko-nanummyeongjo--gf-nanummyeongjo-regular:poppler': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-nanummyeongjo--gf-nanummyeongjo-regular:mac': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-nanummyeongjo--gf-nanummyeongjo-regular:pdfjs': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-pretendard--pretendard-1.3.9-ttf-regular:poppler': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-pretendard--pretendard-1.3.9-ttf-regular:mac': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-pretendard--pretendard-1.3.9-ttf-regular:pdfjs': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-chrome-pretendard--pretendard-1.3.9-ttf-regular:poppler': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-chrome-pretendard--pretendard-1.3.9-ttf-regular:mac': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-chrome-pretendard--pretendard-1.3.9-ttf-regular:pdfjs': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-chrome-pretendard--pretendard-1.3.9-variable@wght400:poppler': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-chrome-pretendard--pretendard-1.3.9-variable@wght400:mac': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-chrome-pretendard--pretendard-1.3.9-variable@wght400:pdfjs': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-chrome-pretendard--pretendard-1.3.9-woff2-regular:poppler': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-chrome-pretendard--pretendard-1.3.9-woff2-regular:mac': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-chrome-pretendard--pretendard-1.3.9-woff2-regular:pdfjs': { see: 'same', note: '결과·정답 같아 보임. 차이 칸은 ㅇ·ㅅ 가장자리 몇 화소' },
  'ko-pretendard--pretendard-1.3.8-otf-regular:poppler': { see: 'same', note: '결과·정답 같아 보임. poppler 행 차이 칸의 빨강은 글자 전체 가장자리의 안티에일리어싱 차이(Type 1→CFF 내장 형식 변화로 보임), 모양·위치 차이는 안 보임' },
  'ko-pretendard--pretendard-1.3.8-otf-regular:mac': { see: 'same', note: '결과·정답 같아 보임. poppler 행 차이 칸의 빨강은 글자 전체 가장자리의 안티에일리어싱 차이(Type 1→CFF 내장 형식 변화로 보임), 모양·위치 차이는 안 보임' },
  'ko-pretendard--pretendard-1.3.8-otf-regular:pdfjs': { see: 'same', note: '결과·정답 같아 보임. poppler 행 차이 칸의 빨강은 글자 전체 가장자리의 안티에일리어싱 차이(Type 1→CFF 내장 형식 변화로 보임), 모양·위치 차이는 안 보임' },
  'ko-chrome-pretendard--pretendard-1.3.8-otf-regular:poppler': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-chrome-pretendard--pretendard-1.3.8-otf-regular:mac': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-chrome-pretendard--pretendard-1.3.8-otf-regular:pdfjs': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-chrome-pretendard--Pretendard-Regular:poppler': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-notosanskr--noto-cjk-notosanskr-regular:poppler': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-notosanskr--noto-cjk-notosanskr-regular:mac': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-notosanskr--noto-cjk-notosanskr-regular:pdfjs': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-notosanskr--source-han-sans-kr-regular:poppler': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-notosanskr--source-han-sans-kr-regular:mac': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-notosanskr--source-han-sans-kr-regular:pdfjs': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-notosanskr--source-han-sans-k-regular:poppler': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-notosanskr--source-han-sans-k-regular:mac': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-notosanskr--source-han-sans-k-regular:pdfjs': { see: 'same', note: '차이 칸에 빨강 없음' },
  'ko-notosanskr--noto-cjk-notosanskr-medium:poppler': { see: 'different', note: '나란히 보면 해지가 약간 굵음' },
  'ko-notosanskr--noto-cjk-notosanskr-medium:mac': { see: 'different', note: '나란히 보면 해지가 약간 굵음' },
  'ko-notosanskr--noto-cjk-notosanskr-medium:pdfjs': { see: 'different', note: '나란히 보면 해지가 약간 굵음' },
};

const editTag = (e) => `${e.id}--${e.spec.label}`.replace(/[^A-Za-z0-9가-힣@.-]+/g, '_');
// 편집 하나를 만든다. 반환: { out, route, record }
// 편집·판정은 lib/exp12-edit.mjs(수정 1차에서 옮김). 여기서는 Step 6 의 편집 정의를 넘긴다.
const toEdit = (e) => ({ fixturePdf: FIXTURE_PDF(e.id), spec: e.spec, type3: e.id === 'ko-chrome-pretendard' });
const makeEdit = (e, out) => makeEditLib(toEdit(e), out, { find: FIND, replace: REPLACE });
const insertedOutlineCheck = (e, out) => insertedOutlineCheckLib(toEdit(e), out, { replace: REPLACE, origSpec: STEP6_EDITS().find((x) => x.id === e.id && x.group === 'same').spec });
const judgeEdit = (tag, out, truth, sheetDir) => judgeEditLib(tag, out, truth, sheetDir, REPLACE);

function cellStatus(e, tag, engine, c) {
  const rec = EYE[`${tag}:${engine}`];
  const needEye = e.group === 'variant' || c.spanLimits.length || c.positionSuspect;
  return { needEye, eye: rec ?? null };
}

async function step6() {
  const sd = join(dir, 'step6');
  rmSync(sd, { recursive: true, force: true });
  mkdirSync(join(sd, 'sheets'), { recursive: true });
  const checks = [], data = [];
  for (const e of STEP6_EDITS()) {
    const tag = editTag(e);
    const out = join(sd, `${tag}.pdf`);
    const row = { id: e.id, group: e.group, label: e.spec.label, tag };
    try {
      Object.assign(row, await makeEdit(e, out));
      row.inserted = await insertedOutlineCheck(e, out);
      const j = await judgeEdit(tag, out, TRUTH_PDF(e.id), join(sd, 'sheets'));
      row.pos = j.pos; row.cells = j.cells; row.stacked = j.stacked;
    } catch (err) {
      row.error = String(err.stack ?? err);
    }
    data.push(row);
    const cellTxt = row.cells ? JUDGE_ENGINES.map((en) => { const c = row.cells[en]; const s = cellStatus(e, tag, en, c); return `${en} ${c.verdict}${c.spanLimits.length ? `[${c.spanLimits}]` : ''}${c.positionSuspect ? ' 위치의심' : ''} hiInk ${f4(c.metrics?.hiInkRatio)} hiRes ${f4(c.metrics?.hiResidual)}${s.eye ? ` 눈:${s.eye.see}` : s.needEye ? ' 눈:필요' : ''}`; }).join(' | ') : '';
    const ins = row.inserted ? Object.entries(row.inserted).map(([ch, v]) => (v.error ? `${ch} ${v.error}` : `${ch} 후보와 ${f2(v.vsCandidate)}‰ 원래와 ${f2(v.vsOriginal)}‰ 폭 ${v.advCand.toFixed(1)}/${v.advOrig.toFixed(1)}`)).join('; ') : '';
    console.log(`${e.id.padEnd(22)} ${GROUP_KO[e.group].padEnd(12)} ${e.spec.label.padEnd(34)} ${row.route ?? ''} | 위치 ${row.pos ? (row.pos.error ?? `최대 ${row.pos.maxDistPt.toFixed(4)}pt(dx ${row.pos.maxDxPt.toFixed(4)}) ${row.pos.at}`) : '-'} | ${cellTxt} | 넣은 글자 ${ins}${row.error ? ' | ERROR ' + row.error.split('\n')[0] : ''}`);
  }
  // 상태: ERROR(편집·측정 실패), 대조 기대 위반은 ERROR, 눈 확인 기록이 없는 칸은 NEEDS_EYE, 나머지 INFO(판정 없음).
  for (const r of data) {
    const e = STEP6_EDITS().find((x) => editTag(x) === r.tag);
    if (r.error || r.pos?.error) { checks.push({ name: `step6 ${r.tag}`, status: 'ERROR', detail: r.error ?? r.pos.error }); continue; }
    const vis = JUDGE_ENGINES.map((en) => r.cells[en].verdict);
    if (vis.includes('ERROR')) { checks.push({ name: `step6 ${r.tag}`, status: 'ERROR', detail: vis.join(',') }); continue; }
    if (r.group === 'neighbor') { checks.push({ name: `step6 양성 대조 ${r.tag}: 세 엔진 모두 VISIBLE`, status: vis.every((v) => v === 'VISIBLE') ? 'PASS' : 'ERROR', detail: vis.join(',') }); continue; }
    const missingEye = JUDGE_ENGINES.filter((en) => { const s = cellStatus(e, r.tag, en, r.cells[en]); return s.needEye && !s.eye; });
    const eyeDiff = JUDGE_ENGINES.filter((en) => EYE[`${r.tag}:${en}`]?.see === 'different');
    checks.push({ name: `step6 ${r.group} ${r.tag}`, status: missingEye.length ? 'NEEDS_EYE' : 'INFO', detail: `도구 ${JUDGE_ENGINES.map((en, k) => `${en} ${vis[k]}`).join(', ')}; 위치 최대 ${r.pos.maxDistPt.toFixed(4)}pt ${r.pos.ok ? 'ok' : '초과'}; 눈 ${JUDGE_ENGINES.map((en) => `${en} ${EYE[`${r.tag}:${en}`]?.see ?? '-'}`).join(', ')}${eyeDiff.length ? ' ← 눈으로 구별됨' : ''}${missingEye.length ? ` (눈 확인 기록 없음: ${missingEye.join(',')})` : ''}` });
  }
  for (const c of checks) console.log(`${c.status} ${c.name}: ${c.detail}`);
  saveResults('step6', checks, data);
}

if (mode === 'step2') await step2();
else if (mode === 'step4') await step4();
else if (mode === 'step6') await step6();
else { console.error('사용: step2|step4 [fixture]|step6'); process.exit(2); }
