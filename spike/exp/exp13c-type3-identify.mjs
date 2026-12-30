// 1A-2 Task 4 D(수정 2차): 이름 없는 한컴 Type 3 글꼴의 원 폰트를, 그 폰트(또는 그 부분집합)가 후보에 있을 때 모양으로 찾을 수 있는가.
// 이전 이름 exp15-type3-identify.mjs(수정 1차, 커밋 53735ff·3d39f68). 수정 1차의 측정은 크기를 em 하나로 고정했고 양성 대조가 없어
// 재검토에서 근거 없음으로 판정됐다(task-4-findings-r2.md 1절). 아래 규칙·기대·대조는 수정 2차 측정 코드보다 먼저 커밋한다.
// 재검토자의 수치(inha 109·392 가 Batang @mois-2025plan-coop 와 크기비 0.97 에서 중앙 2.2·2.3‰)는 사후 탐색이고, 이것을 보고
// 규칙을 정했다는 사실을 그대로 적는다. 결과를 본 뒤 아래 값을 바꾸지 않는다.
//
// ===== 대상(고정) =====
// Type 3 글꼴: 수정 1차와 같은 6개 문서(inha-2013-07, bccard-user_sound_1703, samsungfire-ca_d54, hri-2022418113722,
//   seoul-gil-privacy-130415, kebhana-notice_1526221)의 처음 20쪽 Type 3 글꼴 전부(49개). 경로는 lib/type3-glyphs.mjs readType3Font
//   (CharProcs × FontMatrix, 칠하기 연산자와 상관없이 경로 자체 — B(채우기+선)의 선 두께는 비교에 들어가지 않는다).
// 글자: 글꼴마다 ToUnicode 부호 순서로 잉크 있는 글자 처음 N_CHARS = 150 개.
//
// ===== 후보(고정, 새로 내려받지 않음) =====
// (P) 표본 58개 전체의 처음 20쪽에 내장된 비-Type 3 글꼴(PDF.js 경로, lib/pdf-outline.mjs). 같은 집안 = 정리한 이름(부분집합 접두를 떼고
//     EUC-KR 을 푼 이름에서 공백·대소문자 무시)이 같은 것. 문서들의 부분집합을 합친다: 새 문서의 글자 중 이미 합친 쪽과 겹치는 글자가
//     모두 MERGE_TOL = 1‰ 안에서 같으면(칠한 모양 거리, 크기·이동 맞춤 없음) 합치고, 하나라도 넘으면 따로 둔다(이름#2 …).
//     겹치는 글자가 0개면 확인 없이 합치고 그 사실(unverifiedMerges)을 남긴다. 같은 Type 3 문서의 글꼴도 후보에 든다(E2 판단용).
// (M) 이 기기 fc-list ':charset=ac00' 의 얼굴 전부와 spike/fixtures/fonts-ext.json 42개(가변 폰트는 기본 인스턴스).
//
// ===== 재는 값(고정) =====
// 짝(Type 3 글꼴 T, 후보 집안 C)마다 공통 글자(둘 다 잉크 있음)로:
//   크기비 s = 공통 글자의 (T 상자 높이 / C 상자 높이), (T 너비 / C 너비)를 한데 모은 중앙값. 상자 높이·너비가 모두 200‰ 이상인
//     글자만 쓴다. 그런 글자가 3개 미만이면 50‰ 이상인 글자로, 그것도 없으면 s = 1 로 두고 '크기 추정 불가'로 적는다.
//     s 가 SCALE_RANGE = [0.90, 1.10] 밖이면 '크기 불일치'(일치가 될 수 없음). 상자는 filled-shape.mjs shapeOf 의 칠한 모양 상자(‰).
//   C 를 원점 기준 s 배 한 뒤 이동 = 글자별 상자 중심 차(T − sC)의 중앙값.
//   거리 = filledDistance(T, sC, 이동), ‰ em, CAP = 50(넘으면 51 로 셈).
//   중앙값과 6‰ 이하 몫을 낸다. TOL = 6‰ 은 Task 3 에서 고른 탐색값이고 **검증되지 않은 문턱**이다.
//   같은 값을 크기 1·이동만(수정 1차 방식)으로도 함께 낸다(비교용).
// 짝의 갈래: 공통 글자 < MIN_COMMON = 10 → '판단 불가'. 아니면 크기비가 범위 안이고 중앙값 ≤ TOL → '일치', 그 밖 → '불일치'.
// Type 3 글꼴의 갈래: '일치'인 짝이 하나라도 있으면 일치(집안·근거 글자 수 모두 적음) / 아니고 공통 글자 ≥ 10 인 짝이 있으면 불일치
//   (가장 가까운 후보와 거리) / 그 밖 판단 불가. 모든 짝의 값을 저장한다(상위만 남기지 않음).
//
// ===== 양성 대조(고정 — 하나라도 기대와 다르면 종료 코드 1, 측정 결론은 "방법 검증 안 됨"으로 적는다) =====
// T 자리에 Chrome Pretendard Type 3 fixture(spike/fixtures/pdf/ko-chrome-pretendard.pdf, Type 3 글꼴 18개의 글자를 합침)를 둔다.
//  (a) Pretendard-Regular(이 기기) → 일치. Pretendard-Medium, NanumGothic → 불일치.
//  (b) 같은 Type 3 윤곽을 0.97 배로 줄인 합성 T → Pretendard-Regular 와 일치, 추정 크기비 0.96~0.98.
//  (c) 크기 맞춤이 다른 굵기·다른 글꼴을 끌어올리지 않음: 원래 T 와 0.97 배 T 둘 다 Pretendard-Medium, Pretendard-SemiBold,
//      Pretendard-Light, SUIT Regular(fonts-ext suit-2.0.5-otf-regular), NanumGothic, AppleSDGothicNeo-Regular, Noto Sans KR Regular
//      (fonts-ext noto-cjk-notosanskr-regular) → 모두 불일치.
//  (d) 표본 안 같은 이름 부분집합끼리: Batang @mois-2024report 를 T 자리에 두고 Batang @mois-2025plan-coop → 일치(크기비 0.99~1.01),
//      Gulim @mois-2025plan-coop → 불일치.
//
// ===== 기대(측정 전에 적음) =====
// X1. inha 109 0 R, inha 392 0 R(f, 한글 본문) → Batang 집안과 일치, 크기비 약 0.97(재검토자의 사후 탐색에서 온 기대).
// X2. bccard 49, samsungfire 17, kebhana 56(f, 한글, 문서 사이 바이트 동일 글리프) → 후보 중 일치 없음(재검토자 관찰: 크기비 약 0.99,
//     바탕과 중앙 약 21‰). 표본의 다른 내장 집안(HY·휴먼·함초롬 등)에 원 폰트가 있으면 일치가 나올 수 있다 — 나오면 발견.
// X3. B(채우기+선) 글꼴은 경로만 비교하므로 같은 원 폰트가 후보에 있으면 일치할 수 있다(inha 113 등). 확신 없음.
// X4. 기호만 있거나 글자가 적은 글꼴은 판단 불가(공통 글자 < 10).
// X5. 라틴·숫자 Type 3 글꼴은 모름.
// X6. seoul 28(재검토자: 바탕과 50‰) → 불일치.
// X7. (M) 이 기기·내려받은 글꼴과는 한글 Type 3 글꼴 어느 것도 일치하지 않는다(한컴 문서의 집안이 이 기기에 없음).
// 후보 범위의 한계: 한컴 문서가 쓰는 집안(바탕·굴림·돋움·맑은 고딕·HY·한컴바탕·함초롬·휴먼)은 이 기기·Task 3 내려받기에 없고,
// 표본 문서의 내장 부분집합으로만 후보에 있다. 그래서 '불일치'는 "가진 후보 안에서 없음"이다.
//
// 사용: node exp/exp13c-type3-identify.mjs   결과: spike/out/exp13c/

// ===== 측정 코드(머리말 커밋 348613b 뒤에 씀) =====
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, OUT_DIR, FIXTURE_DIR } from '../lib/targets.mjs';
import { loadPdf } from '../lib/pdf-io.mjs';
import { pdfGlyphOutlinesDetailed } from '../lib/pdf-outline.mjs';
import { openFace, glyphEm, clearFaceCache, boxOf } from '../lib/font-match.mjs';
import { filledDistance } from '../lib/filled-shape.mjs';
import { EXT, ext, sys } from '../lib/exp12-candidates.mjs';
import { collectType3Fonts, readType3Font, charKind } from '../lib/type3-glyphs.mjs';
import { fontDisplayName } from '../lib/font-names.mjs';
import { classifyFont } from '../lib/font-licence.mjs';
import { MATCH_RULE as R, comparePair, scalePath, median } from '../lib/type3-match.mjs';

const SELF = fileURLToPath(import.meta.url);
const TARGETS = ['inha-2013-07.pdf', 'bccard-user_sound_1703.pdf', 'samsungfire-ca_d54.pdf', 'hri-2022418113722.pdf', 'seoul-gil-privacy-130415.pdf', 'kebhana-notice_1526221.pdf'];
const MAX_PAGES = 20, WORKERS = 12, POOL = 8;
const PUBLIC = join(ROOT, 'samples/public');
const dir = join(OUT_DIR, 'exp13c');
mkdirSync(dir, { recursive: true });
const hasInk = (p) => Array.isArray(p) && p.some((s) => s[0] === 'M');
const nameKey = (display) => display.replace(/\s+/g, '').toLowerCase();

// ---- Type 3 대상 ----
async function loadTargets() {
  const t3 = [];
  for (const file of TARGETS) {
    const doc = await loadPdf(join(PUBLIC, file));
    for (const [ref, e] of collectType3Fonts(doc, { maxPages: MAX_PAGES })) {
      const t = readType3Font(doc.context, e.dict);
      const chars = new Map([...t.chars].filter(([, p]) => hasInk(p)).slice(0, R.N_CHARS));
      const kinds = {};
      for (const u of t.unicode) { const k = [...u].length === 1 ? charKind(u) : '여러글자'; kinds[k] = (kinds[k] ?? 0) + 1; }
      t3.push({ id: `${file.replace(/\.pdf$/, '')} ${ref}`, doc: file, ref, pages: e.pages, chars, kinds, bold: (t.ops.B ?? 0) + (t.ops['B*'] ?? 0) > 0 });
    }
  }
  return t3;
}

// ---- 기기·내려받은 글꼴 목록 ----
function faceSpecs() {
  const list = execFileSync('fc-list', [':charset=ac00', 'file', 'postscriptname'], { encoding: 'utf8' }).split('\n').map((l) => l.match(/^(.*?): :postscriptname=(.*)$/)).filter(Boolean).map((m) => ({ file: m[1], ps: m[2] }));
  const seen = new Set(), out = [];
  for (const s of list.sort((a, b) => a.ps.localeCompare(b.ps))) { if (seen.has(s.ps)) continue; seen.add(s.ps); out.push({ label: s.ps, group: '(M) 이 기기', spec: { file: s.file, ps: s.ps } }); }
  for (const f of EXT.fonts) out.push({ label: f.id, group: '(M) 내려받은 글꼴', spec: ext(f.id) });
  return out;
}
const faceGetter = (spec) => { const e = openFace(spec); return (ch) => { const g = e.face.glyphForCodePoint(ch.codePointAt(0)); return g && g.id ? glyphEm(e.face, g) : null; }; };

// ===== 일꾼: 맡은 Type 3 글꼴(색인 % K == k)을 모든 후보와 잰다 =====
if (process.argv[2] === '--worker') {
  const k = Number(process.argv[3]), K = Number(process.argv[4]);
  const t3 = (await loadTargets()).filter((_, i) => i % K === k);
  const tBoxes = t3.map((t) => new Map([...t.chars].map(([ch, p]) => [ch, boxOf(p)])));
  const cands = JSON.parse(readFileSync(join(dir, 'candidates.json'), 'utf8'));
  const pairs = [];
  const run = (label, group, get, extra = {}) => {
    for (const [i, t] of t3.entries()) {
      const a = comparePair(t.chars, get, { fit: true, tBoxes: tBoxes[i] });
      if (!a.common) continue;
      const b = a.common >= R.MIN_COMMON ? comparePair(t.chars, get, { fit: false, tBoxes: tBoxes[i] }) : null;
      pairs.push({ t: t.id, cand: label, group, ...extra, ...a, noFit: b && { median: b.median, share: b.share, verdict: b.verdict } });
    }
  };
  for (const c of cands) run(c.label, '(P) 표본 내장', (ch) => (c.chars[ch] ? [...c.chars[ch]] : null), { key: c.key, docs: c.docs });
  for (const f of faceSpecs()) {
    let get;
    try { get = faceGetter(f.spec); } catch (e) { pairs.push({ cand: f.label, group: f.group, error: e.message }); continue; }
    run(f.label, f.group, get);
    clearFaceCache();
  }
  writeFileSync(join(dir, `pairs-${k}.json`), JSON.stringify(pairs));
  process.exit(0);
}

// ===== 1. 후보 뽑기: 표본 58개 처음 20쪽의 내장 비-Type 3 글꼴 =====
const t0 = Date.now();
const manifest = JSON.parse(readFileSync(join(ROOT, 'spike/fixtures/public-samples.json'), 'utf8')).samples;
const jobs = [];
for (const m of manifest) {
  const path = join(PUBLIC, m.file);
  let n;
  try { n = (await loadPdf(path, { ignoreEncryption: true })).getPageCount(); } catch { continue; }
  for (let p = 1; p <= Math.min(MAX_PAGES, n); p++) jobs.push({ file: m.file, path, page: p });
}
const perDoc = new Map(); // file → Map<표시 이름, Map<글자, 경로>>
const pageErrors = [];
let next = 0;
async function runner() {
  while (next < jobs.length) {
    const j = jobs[next++];
    let r;
    try { r = await pdfGlyphOutlinesDetailed(j.path, { page: j.page }); } catch (e) { pageErrors.push(`${j.file} p${j.page}: ${String(e.message).slice(0, 100)}`); continue; }
    const dm = perDoc.get(j.file) ?? perDoc.set(j.file, new Map()).get(j.file);
    for (const m of r.meta.filter((x) => x.format !== 'Type3')) {
      const name = fontDisplayName(m.name ?? '');
      if (!name) continue;
      const g = dm.get(name) ?? dm.set(name, new Map()).get(name);
      for (const [ch, path] of r.fonts.get(m.key)) if (!g.has(ch) && hasInk(path)) g.set(ch, path);
    }
  }
}
await Promise.all(Array.from({ length: POOL }, runner));
console.log(`후보 뽑기: 쪽 ${jobs.length}개, 실패 ${pageErrors.length}, ${Math.round((Date.now() - t0) / 1000)}초`);

// 같은 집안 합치기
const sameGlyph = (a, b) => filledDistance([...a], [...b], { stopAbove: R.MERGE_TOL }) <= R.MERGE_TOL;
const variants = new Map(); // key → [{ display, docs, chars: Map, unverified: [] }]
const mergeLog = { merged: 0, unverified: 0, split: 0 };
for (const m of manifest) {
  for (const [display, chars] of perDoc.get(m.file) ?? []) {
    if (!chars.size) continue;
    const key = nameKey(display);
    const vs = variants.get(key) ?? variants.set(key, []).get(key);
    let target = null, zero = null;
    for (const v of vs) {
      const common = [...chars.keys()].filter((ch) => v.chars.has(ch)).slice(0, 20);
      if (!common.length) { zero ??= v; continue; }
      if (common.every((ch) => sameGlyph(chars.get(ch), v.chars.get(ch)))) { target = v; break; }
    }
    if (!target && zero) { target = zero; target.unverified.push(m.file); mergeLog.unverified++; }
    else if (target) mergeLog.merged++;
    else if (vs.length) mergeLog.split++;
    if (!target) { target = { display, docs: [], chars: new Map(), unverified: [] }; vs.push(target); }
    target.docs.push(m.file);
    for (const [ch, p] of chars) if (!target.chars.has(ch)) target.chars.set(ch, p);
  }
}
const cands = [];
for (const [key, vs] of variants) vs.forEach((v, i) => cands.push({ key, label: `${v.display}${vs.length > 1 ? `#${i + 1}` : ''}`, display: v.display, docs: v.docs, unverifiedMerges: v.unverified, nChars: v.chars.size, ...classifyFont(v.display), chars: Object.fromEntries(v.chars) }));
writeFileSync(join(dir, 'candidates.json'), JSON.stringify(cands));
console.log(`후보 집안 ${cands.length}개(이름 ${variants.size}개), 합침 ${mergeLog.merged}·확인 없이 합침 ${mergeLog.unverified}·따로 둠 ${mergeLog.split}`);

// ===== 2. 양성 대조 =====
console.log('\n===== 양성 대조 =====');
const checks = [];
const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name} — ${detail}`); };
const fmt = (r) => `n=${r.common} s=${r.scale?.toFixed(3)} 중앙 ${r.median?.toFixed(2)}‰ 몫 ${r.share?.toFixed(2)} → ${r.verdict}`;
const ctrlDoc = await loadPdf(join(FIXTURE_DIR, 'ko-chrome-pretendard.pdf'));
const ctrlT = new Map();
for (const e of collectType3Fonts(ctrlDoc).values()) for (const [ch, p] of readType3Font(ctrlDoc.context, e.dict).chars) if (!ctrlT.has(ch) && hasInk(p)) ctrlT.set(ch, p);
const ctrlT97 = new Map([...ctrlT].map(([ch, p]) => [ch, scalePath(p, 0.97)]));
const ctl = {};
const cmp = (tm, spec) => comparePair(tm, faceGetter(spec));
ctl.regular = cmp(ctrlT, sys('Pretendard-Regular'));
check('(a) Chrome Pretendard Type 3 ↔ Pretendard-Regular: 일치', ctl.regular.verdict === '일치', fmt(ctl.regular));
for (const [label, spec] of [['Pretendard-Medium', sys('Pretendard-Medium')], ['NanumGothic', sys('NanumGothic')]]) {
  const r = cmp(ctrlT, spec); ctl[label] = r;
  check(`(a) Chrome Pretendard Type 3 ↔ ${label}: 불일치`, r.verdict === '불일치', fmt(r));
}
ctl.regular97 = cmp(ctrlT97, sys('Pretendard-Regular'));
check('(b) 0.97 배 Type 3 ↔ Pretendard-Regular: 일치, 크기비 0.96~0.98', ctl.regular97.verdict === '일치' && ctl.regular97.scale >= 0.96 && ctl.regular97.scale <= 0.98, fmt(ctl.regular97));
const wrongs = [['Pretendard-Medium', sys('Pretendard-Medium')], ['Pretendard-SemiBold', sys('Pretendard-SemiBold')], ['Pretendard-Light', sys('Pretendard-Light')], ['SUIT Regular', ext('suit-2.0.5-otf-regular')], ['NanumGothic', sys('NanumGothic')], ['AppleSDGothicNeo-Regular', sys('AppleSDGothicNeo-Regular')], ['Noto Sans KR Regular', ext('noto-cjk-notosanskr-regular')]];
for (const [tLabel, tm] of [['원래', ctrlT], ['0.97 배', ctrlT97]]) for (const [label, spec] of wrongs) {
  const r = cmp(tm, spec); ctl[`${tLabel}|${label}`] = r;
  check(`(c) ${tLabel} Type 3 ↔ ${label}: 불일치`, r.verdict === '불일치', fmt(r));
}
const docFont = (file, name) => perDoc.get(file)?.get(name) ?? new Map();
const bat24 = docFont('mois-2024report.pdf', 'Batang');
const getFrom = (m) => (ch) => (m.has(ch) ? [...m.get(ch)] : null);
ctl.batang = comparePair(bat24, getFrom(docFont('mois-2025plan-coop.pdf', 'Batang')));
check('(d) Batang @mois-2024report ↔ Batang @mois-2025plan-coop: 일치, 크기비 0.99~1.01', ctl.batang.verdict === '일치' && ctl.batang.scale >= 0.99 && ctl.batang.scale <= 1.01, fmt(ctl.batang));
ctl.gulim = comparePair(bat24, getFrom(docFont('mois-2025plan-coop.pdf', 'Gulim')));
check('(d) Batang @mois-2024report ↔ Gulim @mois-2025plan-coop: 불일치', ctl.gulim.verdict === '불일치', fmt(ctl.gulim));
const ctrlFailed = checks.filter((c) => !c.ok);
for (const k of Object.keys(ctl)) delete ctl[k].dists;

// ===== 3. 측정(일꾼 K 개) =====
console.log(`\n===== 측정: 일꾼 ${WORKERS}개 =====`);
const t1 = Date.now();
const codes = await Promise.all(Array.from({ length: WORKERS }, (_, k) => new Promise((res) => {
  const ch = spawn(process.execPath, ['--max-old-space-size=4096', SELF, '--worker', String(k), String(WORKERS)], { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  ch.stderr.on('data', (d) => { err += d; });
  ch.on('close', (code) => { if (code) console.log(`일꾼 ${k} 종료 ${code}: ${err.slice(-300)}`); res(code); });
})));
console.log(`측정 ${Math.round((Date.now() - t1) / 1000)}초, 일꾼 종료 코드 ${codes.join(',')}`);
const pairs = codes.flatMap((c, k) => (existsSync(join(dir, `pairs-${k}.json`)) ? JSON.parse(readFileSync(join(dir, `pairs-${k}.json`), 'utf8')) : []));

// ===== 4. 갈래 =====
const t3 = await loadTargets();
const candInfo = new Map(cands.map((c) => [c.label, c]));
const table = t3.map((t) => {
  const mine = pairs.filter((p) => p.t === t.id);
  const judged = mine.filter((p) => p.common >= R.MIN_COMMON);
  const matches = judged.filter((p) => p.verdict === '일치').sort((a, b) => a.median - b.median);
  const nearest = [...judged].sort((a, b) => a.median - b.median || b.common - a.common)[0] ?? null;
  const cls = matches.length ? '일치' : judged.length ? '불일치' : '판단 불가';
  const sameDoc = judged.filter((p) => p.docs?.includes(t.doc));
  const lic = (p) => (p ? candInfo.get(p.cand)?.licence ?? '(기기·내려받은 글꼴)' : null);
  const brief = (p) => p && { cand: p.cand, group: p.group, common: p.common, scale: +p.scale.toFixed(3), scaleOk: p.scaleOk, median: +p.median.toFixed(2), share: +p.share.toFixed(2), noFitMedian: p.noFit ? +p.noFit.median.toFixed(2) : null, licence: lic(p) };
  return {
    id: t.id, doc: t.doc, nChars: t.chars.size, kinds: t.kinds, bold: t.bold, cls,
    matches: matches.map(brief), nearest: brief(nearest),
    maxCommon: Math.max(0, ...mine.map((p) => p.common)),
    sameDoc: sameDoc.length ? { verdicts: sameDoc.map((p) => `${p.cand}:${p.verdict}(n=${p.common}, ${p.median.toFixed(1)}‰, s=${p.scale.toFixed(3)})`) } : '판단 불가(공통 글자 10 미만)',
  };
});
const summary = { 일치: table.filter((r) => r.cls === '일치').length, 불일치: table.filter((r) => r.cls === '불일치').length, '판단 불가': table.filter((r) => r.cls === '판단 불가').length };
writeFileSync(join(dir, 'results.json'), JSON.stringify({ rule: R, checks, controls: ctl, mergeLog, pageErrors, candidates: cands.map(({ chars, ...c }) => c), summary, table }, null, 2));
writeFileSync(join(dir, 'pairs.json'), JSON.stringify(pairs));
for (const r of table) {
  console.log(`\n${r.id} [${r.cls}] 글자 ${r.nChars} 종류 ${JSON.stringify(r.kinds)}${r.bold ? ' B' : ''} 최대 공통 ${r.maxCommon}`);
  for (const m of r.matches.slice(0, 4)) console.log(`   일치 ${m.cand} [${m.group}] n=${m.common} s=${m.scale} 중앙 ${m.median}‰ 몫 ${m.share} (크기 1: ${m.noFitMedian}‰) 배포 ${m.licence}`);
  if (!r.matches.length && r.nearest) console.log(`   가장 가까움 ${r.nearest.cand} [${r.nearest.group}] n=${r.nearest.common} s=${r.nearest.scale}${r.nearest.scaleOk ? '' : '(범위 밖)'} 중앙 ${r.nearest.median}‰ 몫 ${r.nearest.share} (크기 1: ${r.nearest.noFitMedian}‰)`);
  console.log(`   같은 문서: ${typeof r.sameDoc === 'string' ? r.sameDoc : r.sameDoc.verdicts.join(' | ')}`);
}
console.log(`\n갈래: ${JSON.stringify(summary)}`);
console.log(`양성 대조: ${ctrlFailed.length ? 'FAIL' : 'PASS'} (${checks.length - ctrlFailed.length}/${checks.length})`);
process.exitCode = ctrlFailed.length || codes.some(Boolean) ? 1 : 0;
