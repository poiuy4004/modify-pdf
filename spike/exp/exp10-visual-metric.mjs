// 1A-2 Task 1: 눈에 보이는 차이 지표의 회귀 확인·보정·적용.
// (수정 1차: 글자 단위·넓힌 보정 자료·채택 규칙 / 수정 2차: 골짜기에서 자른 구간·초과 표본 정수 정렬·원래 해상도 잉크비)
// 사용: node spike/exp/exp10-visual-metric.mjs regress|route-sheets|calibrate|apply
//   regress      — Step 2: 1A Task 10 의 PDF.js 수치(창 있는 브라우저, Playwright)를 헤드리스로 다시 낸다.
//   route-sheets — R-c: neg 의 "같은 폰트 파일, 다른 내장 경로"(pdflib·chrome) 그림을 사람이 보도록 비교 그림을 쓴다.
//   calibrate    — Step 4·5: spike/fixtures/pdf2 를 6개 설정(엔진@원래 해상도, 각 엔진의 높은 해상도 포함)으로 그려 구간 지표를 재고,
//                  visual-calibration.mjs 규칙으로 채택·문턱·검출표·판정 해상도를 계산해 코드 상수와 대조한다.
//   apply        — Step 6: exp4·exp5 결과 12개 × 판정 엔진에 judgeSpan·위치 확인을 적용하고 비교 그림을 쓴다.
// 결과 요약은 spike/out/exp10/results.json (검사마다 PASS / FAIL / SKIP / ERROR).
import { writeFileSync, mkdirSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { FIXTURE_DIR, OUT_DIR, FIXTURES } from '../lib/targets.mjs';
import { renderPdfjsMany, lastPdfjsMeta } from '../lib/pdfjs-render.mjs';
import { METRIC_KIND, VISIBLE_THRESHOLDS, VERDICT_CONFIG, INSTRUMENT_LIMITS, CALIBRATED_FONTS, VALLEY_LIMIT } from '../lib/visual-metric.mjs';
import { adoptThresholds, detectionTable, limitsOf, chooseVerdictConfig, POS_CATEGORIES, calibratedFonts, valleyLimit } from '../lib/visual-calibration.mjs';
import { ENGINE_RESOLUTIONS, HI_RES, configKey, parseConfig, renderEngine, renderConfig, clipAround, measureSpan, judgeSpan, compareGlyphOrigins } from '../lib/visual-judge.mjs';
import { pageGeometry, spanOf, findGlyphSpan, spanBoxPx, unionBox } from '../lib/word-box.mjs';
import { comparisonPanel, writeStackedSheets, writeComparisonSheet } from '../lib/sheet.mjs';
import { FIXTURE2_DIR, variantList, changedIndexOf, FAMILY_KEYS } from '../fixtures/make-fixtures2.mjs';

const dir = join(OUT_DIR, 'exp10');
mkdirSync(dir, { recursive: true });
const mode = process.argv[2];

// 모드를 시작할 때 그 모드의 이전 결과(results.json 의 항목, 출력 파일·폴더)를 지운다(수정 3차): 중간에 죽은 실행 뒤에
// 옛 PASS 가 남지 않게.
function startMode(modeName, paths = []) {
  const path = join(dir, 'results.json');
  if (existsSync(path)) {
    const all = JSON.parse(readFileSync(path, 'utf8'));
    delete all[modeName];
    writeFileSync(path, JSON.stringify(all, null, 1));
  }
  for (const p of paths) rmSync(join(dir, p), { recursive: true, force: true });
}

// results.json: 실행한 모드의 검사 결과를 모드 이름 아래에 덮어쓴다.
function saveResults(modeName, checks) {
  const path = join(dir, 'results.json');
  const all = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  all[modeName] = { at: new Date().toISOString(), checks };
  writeFileSync(path, JSON.stringify(all, null, 1));
  const tally = {};
  for (const c of checks) tally[c.status] = (tally[c.status] ?? 0) + 1;
  console.log(`results.json[${modeName}]: ${JSON.stringify(tally)}`);
  if (checks.some((c) => c.status === 'FAIL' || c.status === 'ERROR')) process.exitCode = 1;
}

// ---------- Step 2: 회귀 ----------
// 1A Task 10(pdfjs-view.html)과 같은 계산: 바꾼 낱말 상자 = 원문-정답 차이(문턱 8) 바깥 상자,
// 결과-정답 차이 화소(쪽 전체, 문턱 8/0), 상자 안 잉크 합 = Σ(255-회색값).
// 1A 는 RGBA 채널 차이 최댓값을 실수로 비교했고, 여기서는 반올림한 회색값을 비교한다(글자가 무채색이라 채널이 같음).
function diffBox(a, b, thr) {
  let n = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let p = 0; p < a.gray.length; p++) {
    if (Math.abs(a.gray[p] - b.gray[p]) <= thr) continue;
    n++;
    const x = p % a.width, y = (p - x) / a.width;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return { n, bbox: n ? [x0, y0, x1, y1] : null };
}
function inkSum(img, [x0, y0, x1, y1]) {
  let s = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) s += 255 - img.gray[y * img.width + x];
  return s;
}

async function regress() {
  startMode('regress', ['regress.json']);
  // 1A Task 10 기록값(창 있는 브라우저): [ff, dpi] → 결과-정답 문턱8(문턱0), 상자 안 잉크 결과/정답
  const TASK10 = {
    'ko-chrome-pretendard ff=기본 150': { thr8: 334, thr0: 367, ink: [74746, 62108] },
    'ko-chrome-pretendard ff=기본 300': { thr8: 808, thr0: 856, ink: [299195, 250921] },
    'ko-chrome-pretendard ff=true 150': { thr8: 55, thr0: 57, ink: [63654, 62108] },
    'ko-chrome-pretendard ff=true 300': { thr8: 102, thr0: 102, ink: [255036, 250921] },
    'ko-nanumgothic ff=기본 150': { thr8: 0, thr0: 0, ink: [72256, 72256] },
    'ko-nanumgothic ff=true 150': { thr8: 0, thr0: 0, ink: [60841, 60841] },
    'ko-pretendard ff=기본 150': { thr8: 0, thr0: 0, ink: [74555, 74555] },
    'ko-nanummyeongjo ff=기본 300': { thr8: 415, thr0: 588, ink: [261985, 261870] },
  };
  const cases = Object.keys(TASK10).map((k) => {
    const [id, ffs, dpis] = k.split(' ');
    return { key: k, id, ff: ffs === 'ff=true', dpi: Number(dpis) };
  });
  const jobs = [];
  for (const c of cases) {
    c.j = jobs.length;
    for (const p of [join(OUT_DIR, 'exp5', `${c.id}.pdf`), join(FIXTURE_DIR, `${c.id}-new.pdf`), join(FIXTURE_DIR, `${c.id}.pdf`)]) {
      jobs.push({ pdfPath: p, dpi: c.dpi, disableFontFace: c.ff });
    }
  }
  const imgs = await renderPdfjsMany(jobs);
  console.log('브라우저:', JSON.stringify(lastPdfjsMeta));
  const rows = [];
  for (const c of cases) {
    const [r, t, o] = imgs.slice(c.j, c.j + 3);
    const box = diffBox(o, t, 8).bbox;
    const row = { case: c.key, size: [r.width, r.height], box, thr8: diffBox(r, t, 8).n, thr0: diffBox(r, t, 0).n, ink: [inkSum(r, box), inkSum(t, box)], task10: TASK10[c.key] };
    row.inkPct = +((row.ink[0] / row.ink[1] - 1) * 100).toFixed(1);
    row.task10InkPct = +((row.task10.ink[0] / row.task10.ink[1] - 1) * 100).toFixed(1);
    rows.push(row);
    console.log(`${c.key}: 결과-정답 문턱8 ${row.thr8} (문턱0 ${row.thr0}) [1A ${row.task10.thr8} (${row.task10.thr0})]  잉크 ${row.ink[0]}/${row.ink[1]} ${row.inkPct}% [1A ${row.task10.ink[0]}/${row.task10.ink[1]} ${row.task10InkPct}%]  상자 ${JSON.stringify(box)}`);
  }
  writeFileSync(join(dir, 'regress.json'), JSON.stringify({ browser: lastPdfjsMeta, rows }, null, 1));
}


// ---------- 보정 자료 ----------
const ALL_CONFIGS = Object.entries(ENGINE_RESOLUTIONS).flatMap(([e, rs]) => rs.map((r) => configKey(e, r)));
const isHangul = (t) => /\p{Script=Hangul}/u.test(t);
// R2-a: 라틴 글자·숫자 한 개짜리 단위는 보정·판정하지 않는다. 모든 설정의 INSTRUMENT_LIMITS 에 이 표시를 덧붙인다.
export const UNCALIBRATED_UNIT = 'latin1-uncalibrated';
// 보정 행 ERROR 허용(판결 r2): 전체 보정 행의 1% 이하면 목록과 함께 SKIP, 넘으면 FAIL.
const MAX_CALIBRATION_ERROR_FRACTION = 0.01;

// R-c 눈 확인(사람 판단, route-sheets 그림을 열어 보고 calibrate 전에 적음). 엔진 → neg 에서 뺄 경로와 이유.
// 여기 적힌 '<계열>-<종류>' 는 그 엔진의 모든 해상도에서 cls 'excluded' 로 기록만 한다(neg 에서 뺌).
// 2026-12-03 판단(route-sheets 그림과 10배 확대 그림을 열어 봄):
//   - pdflib(같은 파일을 pdf-lib 로 내장): 모든 엔진에서 같은 글꼴·굵기로 보임. pdfjs·mac·poppler@300 은 화소까지 같고,
//     poppler@150 만 P 의 세로획이 다른 화소 열에 붙는다(힌팅 차이, 10배에서만 보임). → 모두 neg 유지.
//   - P-chrome(Chrome 인쇄 → Type 3): pdfjs(FontFace 경로)에서 150·300dpi 모두 base 보다 눈에 띄게 가늘고 옅다
//     (잉크 약 0.84). poppler@150 에서는 세로획이 더 굵고 진하게 보인다(잉크 1.07). → 이 두 엔진에서 neg 에서 뺀다.
//     mac·pdfjs-ff1 에서는 같은 굵기로 보인다(위치만 0.2~1화소 어긋남). → neg 유지.
//   - N-chrome(Chrome 인쇄 → CID TrueType): 모든 엔진에서 같아 보임(mac 에서 '일'의 획이 1화소 어긋남). → neg 유지.
export const ROUTE_EYE_EXCLUDE = { pdfjs: ['P-chrome'], poppler: ['P-chrome'] };

async function loadVariants() {
  const variants = variantList();
  for (const v of variants) v.geom = await pageGeometry(join(FIXTURE2_DIR, `${v.name}.pdf`));
  return variants;
}

// 변형 v 와 그 base 의 비교 단위(R2-a): 낱말 전체 + 한글 한 글자. 한 글자 변형(1c·1g)은 바꾼 글자가 한글이면 그 글자가
// pos 단위이고 낱말은 record, 라틴·숫자면 낱말이 pos 단위다. 라틴·숫자 한 글자 단위는 만들지 않는다.
function unitsOf(v, base, engine) {
  const excluded = ROUTE_EYE_EXCLUDE[engine]?.includes(`${v.fam}-${v.kind}`);
  const cls = excluded ? 'excluded' : v.cls;
  const out = [];
  v.geom.words.forEach((w, k) => {
    const bw = base.geom.words[k];
    const word = { unit: 'word', text: bw.text, spanV: spanOf(w.glyphs), spanB: spanOf(bw.glyphs), cat: v.cat };
    if (v.kind === '1c' || v.kind === '1g') {
      const j = changedIndexOf(bw.text);
      if (isHangul(bw.glyphs[j].text)) {
        out.push({ unit: 'glyph', text: bw.glyphs[j].text, spanV: spanOf([w.glyphs[j]]), spanB: spanOf([bw.glyphs[j]]), cls, cat: v.cat });
        out.push({ ...word, cls: 'record' });
      } else out.push({ ...word, cls });
      return;
    }
    bw.glyphs.forEach((g, j) => {
      if (isHangul(g.text)) out.push({ unit: 'glyph', text: g.text, spanV: spanOf([w.glyphs[j]]), spanB: spanOf([g]), cls, cat: v.cat });
    });
    out.push({ ...word, cls });
  });
  return out;
}

// 계열·크기 묶음마다 모든 낱말을 덮는 잘라 내기(pt). 같은 묶음의 그림은 모두 같은 틀이 된다.
function groupClip(group) {
  const spans = [], heights = [];
  for (const v of group) for (const w of v.geom.words) { spans.push(spanOf(w.glyphs)); heights.push(v.geom.pageHeightPt); }
  return clipAround(spans, heights, { marginEm: 1 });
}

// 엔진 하나의 높은 해상도 그림을 한 번 그려 두고(묶음마다 잘라서), 원래 해상도마다 행을 잰다.
async function measureEngine(engine, variants) {
  const groups = new Map();
  for (const v of variants) {
    const key = `${v.fam}${v.size}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(v);
  }
  const hi = new Map();
  for (const group of groups.values()) {
    const clipPt = groupClip(group);
    const imgs = await renderEngine(engine, HI_RES[engine], group.map((v) => join(FIXTURE2_DIR, `${v.name}.pdf`)), { clipPt });
    group.forEach((v, i) => hi.set(v.name, imgs[i]));
  }
  const out = {};
  for (const res of ENGINE_RESOLUTIONS[engine]) {
    const config = configKey(engine, res);
    const rows = [];
    let size = null;
    for (const group of groups.values()) {
      const clipPt = groupClip(group);
      const nat = await renderEngine(engine, res, group.map((v) => join(FIXTURE2_DIR, `${v.name}.pdf`)), { clipPt });
      const img = new Map(group.map((v, i) => [v.name, { hi: hi.get(v.name), nat: nat[i] }]));
      size ??= [hi.get(group[0].name).width, hi.get(group[0].name).height, nat[0].width, nat[0].height];
      const base = group.find((x) => x.kind === 'base');
      for (const v of group.filter((x) => x.kind !== 'base')) {
        for (const u of unitsOf(v, base, engine)) {
          const m = measureSpan(img.get(v.name), img.get(base.name), u.spanV, u.spanB, v.geom.pageHeightPt, base.geom.pageHeightPt);
          rows.push({ config, fam: v.fam, size: v.size, kind: v.kind, cls: u.cls, cat: u.cat, unit: u.unit, text: u.text, status: m.status, errors: m.errors, window: m.window, metrics: m.metrics });
        }
      }
    }
    out[config] = { rows, size };
  }
  return out;
}

const fmt = (v) => (v === null || v === undefined ? '-' : Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(4));

function printConfig(config, adopt, table) {
  for (const [metric, d] of Object.entries(adopt.detail)) {
    const per = POS_CATEGORIES.map((c) => `${c} ${fmt(d.per[c].posMin)}${d.per[c].separates ? '✓' : ''}`).join(' | ');
    console.log(`  ${metric.padEnd(16)} neg최대 ${fmt(d.negMax)} (${d.negMaxAt}) | ${per}${d.threshold !== null ? `  → 채택, 문턱 ${fmt(d.threshold)}` : '  → 안 씀'}`);
  }
  const t = POS_CATEGORIES.map((c) => `${c} ${table[c].detected}/${table[c].n}`).join(' | ');
  console.log(`  검출표: ${t} | neg 거짓양성 ${table.negFalsePositive.detected}/${table.negFalsePositive.n} | record(d2·한글자 낱말) ${table.record.detected}/${table.record.n}`);
}

// 계산한 후보와 코드 상수를 대조한다(R-i).
function candidateConstants(perConfig, rows, variants) {
  const thresholds = {}, verdict = {}, limits = {}, valley = {};
  for (const engine of Object.keys(ENGINE_RESOLUTIONS)) {
    const cands = ENGINE_RESOLUTIONS[engine].map((r) => ({ config: configKey(engine, r), table: perConfig[configKey(engine, r)].table }));
    verdict[engine] = chooseVerdictConfig(cands);
  }
  for (const config of ALL_CONFIGS) {
    thresholds[config] = { metrics: perConfig[config].adopt.metrics };
    limits[config] = [...limitsOf(perConfig[config].table), UNCALIBRATED_UNIT];
    valley[config] = valleyLimit(rows, config);
  }
  return { VISIBLE_THRESHOLDS: thresholds, VERDICT_CONFIG: verdict, INSTRUMENT_LIMITS: limits, CALIBRATED_FONTS: calibratedFonts(variants), VALLEY_LIMIT: valley };
}
const stripNotes = (t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, { metrics: v.metrics }]));

async function calibrate() {
  startMode('calibrate', ['calibrate.json', 'candidate-constants.json']);
  const variants = await loadVariants();
  const checks = [];
  const perConfig = {};
  const allRows = [];
  for (const engine of Object.keys(ENGINE_RESOLUTIONS)) {
    const measured = await measureEngine(engine, variants);
    for (const [config, { rows, size }] of Object.entries(measured)) {
      allRows.push(...rows);
      const errs = rows.filter((r) => r.status === 'ERROR');
      const adopt = adoptThresholds(rows, config);
      const table = detectionTable(rows, config, adopt);
      perConfig[config] = { adopt, table };
      console.log(`${config}: 높은 해상도 ${HI_RES[engine]} 잘린 그림 ${size[0]}x${size[1]}, 원래 해상도 ${size[2]}x${size[3]}(첫 묶음), 비교 ${rows.length}개, ERROR ${errs.length}개${engine.startsWith('pdfjs') ? ' ' + JSON.stringify(lastPdfjsMeta) : ''}`);
      for (const e of errs.slice(0, 8)) console.log(`  ERROR ${e.fam}${e.size}-${e.kind}/${e.text}/${e.unit}: ${e.errors.join('; ')}`);
      printConfig(config, adopt, table);
      // 판결 r2: 보정 행 ERROR 는 전체의 1% 이하면 목록과 함께 SKIP, 넘으면 FAIL.
      const frac = errs.length / rows.length;
      const status = errs.length === 0 ? 'PASS' : frac <= MAX_CALIBRATION_ERROR_FRACTION ? 'SKIP' : 'FAIL';
      checks.push({ name: `${config} 보정 행 유효`, status, detail: `ERROR ${errs.length}/${rows.length} (${(frac * 100).toFixed(2)}%, 허용 1%)${errs.length ? ': ' + errs.map((e) => `${e.fam}${e.size}-${e.kind}/${e.text}/${e.unit}`).join(', ') : ''}` });
    }
  }
  const cand = candidateConstants(perConfig, allRows, variants);
  console.log('후보 상수:');
  console.log(JSON.stringify(cand, null, 1));
  for (const [engine, config] of Object.entries(cand.VERDICT_CONFIG)) {
    const adopted = Object.entries(cand.VISIBLE_THRESHOLDS[config].metrics).filter(([, t]) => t).map(([m]) => m);
    checks.push({ name: `${engine} 판정 설정 ${config} 채택 지표`, status: adopted.length ? 'PASS' : 'FAIL', detail: adopted.join(', ') || '없음' });
    console.log(`판정 설정 ${engine} → ${config}: 채택 ${adopted.join(', ') || '없음'}, 판정 불가 범주 ${cand.INSTRUMENT_LIMITS[config].join(', ') || '없음'}`);
  }
  const same = isDeepStrictEqual(stripNotes(VISIBLE_THRESHOLDS), cand.VISIBLE_THRESHOLDS)
    && isDeepStrictEqual(VERDICT_CONFIG, cand.VERDICT_CONFIG) && isDeepStrictEqual(INSTRUMENT_LIMITS, cand.INSTRUMENT_LIMITS)
    && isDeepStrictEqual(CALIBRATED_FONTS, cand.CALIBRATED_FONTS) && isDeepStrictEqual(VALLEY_LIMIT, cand.VALLEY_LIMIT);
  checks.push({ name: '코드 상수 = 이번 계산 후보', status: same ? 'PASS' : 'FAIL', detail: same ? '' : 'visual-thresholds.mjs 를 후보로 바꿔야 함' });
  writeFileSync(join(dir, 'calibrate.json'), JSON.stringify({ rows: allRows, perConfig, candidate: cand }, null, 1));
  writeFileSync(join(dir, 'candidate-constants.json'), JSON.stringify(cand, null, 1));
  saveResults('calibrate', checks);
}

// ---------- R-c 눈 확인용 그림 ----------
async function routeSheets() {
  startMode('route-sheets', ['route-sheets']);
  const variants = await loadVariants();
  const pick = variants.filter((v) => v.size === 12 && (v.kind === 'base' || v.kind === 'pdflib' || v.kind === 'chrome'));
  for (const config of ALL_CONFIGS) {
    const { engine, res } = parseConfig(config);
    const imgs = await renderEngine(engine, res, pick.map((v) => join(FIXTURE2_DIR, `${v.name}.pdf`)));
    const img = new Map(pick.map((v, i) => [v.name, imgs[i]]));
    const panels = [];
    const order = [];
    for (const fam of FAMILY_KEYS) for (const kind of ['pdflib', 'chrome']) {
      const v = pick.find((x) => x.fam === fam && x.kind === kind), b = pick.find((x) => x.fam === fam && x.kind === 'base');
      if (!v) continue;
      order.push(`${fam}-${kind}`);
      // 앞 네 낱말(네 줄)을 한 상자로
      const box = [v, b].flatMap((d) => d.geom.words.slice(0, 4).map((w) => spanBoxPx(spanOf(w.glyphs), d.geom.pageHeightPt, img.get(d.name)))).reduce(unionBox);
      panels.push(comparisonPanel(img.get(v.name), img.get(b.name), box, { scale: res >= 300 ? 2 : 3, contextPx: [10, 4] }));
    }
    const path = join(dir, 'route-sheets', `${config}.png`);
    writeStackedSheets(path, panels);
    console.log(`${config}: ${path} (위에서부터 ${order.join(', ')}; 각 행 = 변형 | base | 차이)`);
  }
}

// ---------- Step 6: 1A 결과에 적용 ----------
// 사전 고정: 재는 단위 = 바꾼 글자(R-a): exp4 한글 '약계'·영문 'mert', exp5 한글 '해지'·영문 'JUMBO'.
// 그 글자를 포함한 낱말 전체는 기록용. 판정 엔진은 poppler·mac·pdfjs 의 판정 설정, pdfjs-ff1 은 기록.
// 기대(브리프): pdfjs exp5 ko-chrome-pretendard 는 VISIBLE.
const APPLY_ENGINES = ['poppler', 'mac', 'pdfjs', 'pdfjs-ff1'];
function applyCells() {
  const cells = [];
  for (const exp of ['exp4', 'exp5']) for (const fx of FIXTURES) {
    const en = fx.id.startsWith('en-');
    const target = exp === 'exp4' ? (en ? 'mert' : '약계') : (en ? 'JUMBO' : '해지');
    cells.push({ exp, id: fx.id, target, result: join(OUT_DIR, exp, `${fx.id}.pdf`), truth: join(FIXTURE_DIR, `${fx.id}-${exp === 'exp4' ? 'swap' : 'new'}.pdf`) });
  }
  return cells;
}
const wordOf = (geom, span) => geom.words.find((w) => w.glyphs.includes(span.glyphs[0]));

async function apply() {
  startMode('apply', ['apply.json', 'sheets']);
  const cells = applyCells();
  const checks = [];
  for (const c of cells) {
    c.gr = await pageGeometry(c.result); c.gt = await pageGeometry(c.truth);
    c.pos = compareGlyphOrigins(c.gr, c.gt, c.target);
    if (c.pos.error) {
      // 짝지을 수 없음(수정 3차): 그 칸은 모든 엔진에서 ERROR.
      c.error = c.pos.error;
      checks.push({ name: `위치 ${c.exp} ${c.id}`, status: 'ERROR', detail: c.pos.error });
      console.log(`위치 ${c.exp} ${c.id.padEnd(22)} ERROR ${c.pos.error}`);
      continue;
    }
    c.sr = findGlyphSpan(c.gr, c.target); c.st = findGlyphSpan(c.gt, c.target);
    checks.push({ name: `위치 ${c.exp} ${c.id}`, status: c.pos.ok ? 'PASS' : 'FAIL', detail: `줄 글자 ${c.pos.n}개 원점 차 최대 ${c.pos.maxDistPt.toFixed(4)}pt (${c.pos.at}) 허용 0.1pt` });
    console.log(`위치 ${c.exp} ${c.id.padEnd(22)} 최대 ${c.pos.maxDistPt.toFixed(4)}pt (dx ${c.pos.maxDxPt.toFixed(4)} dy ${c.pos.maxDyPt.toFixed(4)}, ${c.pos.at}) ${c.pos.ok ? 'ok' : '허용 초과'}`);
    // 바꾼 글자가 든 줄 둘레만 그린다(두 문서 span 합집합 ±3em). 결과·정답은 같은 잘라 내기.
    c.clip = clipAround([c.sr, c.st, spanOf(wordOf(c.gr, c.sr).glyphs), spanOf(wordOf(c.gt, c.st).glyphs)], [c.gr.pageHeightPt, c.gt.pageHeightPt, c.gr.pageHeightPt, c.gt.pageHeightPt]);
  }
  const ok = cells.filter((c) => !c.error);
  const out = [];
  for (const engine of APPLY_ENGINES) {
    const config = VERDICT_CONFIG[engine];
    const imgs = await renderConfig(config, ok.flatMap((c) => [c.result, c.truth]), { clipPts: ok.flatMap((c) => [c.clip, c.clip]) });
    for (const c of cells) {
      if (c.error) {
        out.push({ engine, config, exp: c.exp, id: c.id, span: c.target, verdict: 'ERROR', reasons: [], errors: [c.error], limits: null, spanLimits: null, positionSuspect: null });
        checks.push({ name: `판정 ${config} ${c.exp} ${c.id}`, status: 'ERROR', detail: c.error });
        continue;
      }
      const i = ok.indexOf(c);
      const [a, b] = [imgs[2 * i], imgs[2 * i + 1]];
      const j = judgeSpan(config, a, b, c.sr, c.st, c.gr.pageHeightPt, c.gt.pageHeightPt);
      const wr = wordOf(c.gr, c.sr), wt = wordOf(c.gt, c.st);
      const wm = measureSpan(a, b, spanOf(wr.glyphs), spanOf(wt.glyphs), c.gr.pageHeightPt, c.gt.pageHeightPt);
      // 비교 그림: 원래 해상도 그림, 재는 창(원래 해상도로 옮긴 것)을 파란 테두리로. 결과 그림은 정렬 이동을 되돌리지 않는다.
      const nb = j.window?.nat;
      const sheet = nb ? writeComparisonSheet(join(dir, 'sheets', `${engine}-${c.exp}-${c.id}.png`), a.nat, b.nat, [nb.x0, nb.y0, nb.x1, nb.y1], { scale: parseConfig(config).res >= 300 ? 2 : 4, contextPx: [60, 8] }) : null;
      const row = { engine, config, exp: c.exp, id: c.id, span: c.target, verdict: j.verdict, reasons: j.reasons, errors: j.errors, limits: j.limits, spanLimits: j.spanLimits, positionSuspect: j.positionSuspect, metrics: j.metrics, window: j.window, wordText: wt.text, wordMetrics: wm.metrics ?? null, wordStatus: wm.status, sheet };
      out.push(row);
      const m = j.metrics ?? {};
      console.log(`${config.padEnd(15)} ${c.exp} ${c.id.padEnd(22)} ${c.target.padEnd(5)} ${j.verdict.padEnd(11)} hiInk ${fmt(m.hiInkRatio)} hiStroke ${fmt(m.hiStrokeRatio)} hiRes ${fmt(m.hiResidual)} dsRes ${fmt(m.dsResidual)} natInk ${fmt(m.natInkRatio)} 이동 ${JSON.stringify(j.window?.shift)} 그림이동-기하 ${j.window?.renderedShiftPt}pt valley ${j.window?.valleyInk} | 구간 한계 [${j.spanLimits.join(',')}]${j.positionSuspect ? ' 위치의심' : ''} ${j.reasons.join('; ')}${j.errors.join('; ')}`);
      // 수정 3차: pdfjs-ff1 칸의 ERROR 도 집계한다(판정 엔진은 아니지만 ERROR 는 숨기지 않음).
      checks.push({ name: `판정 ${config} ${c.exp} ${c.id}`, status: j.verdict === 'ERROR' ? 'ERROR' : 'PASS', detail: `${j.verdict} ${j.reasons.join('; ')}${j.errors.join('; ')} 구간 한계 [${j.spanLimits.join(',')}]${j.positionSuspect ? ' 위치의심' : ''}` });
    }
  }
  writeFileSync(join(dir, 'apply.json'), JSON.stringify(out, null, 1));
  const exp = out.find((r) => r.engine === 'pdfjs' && r.exp === 'exp5' && r.id === 'ko-chrome-pretendard');
  checks.push({ name: '기대 칸: pdfjs exp5 ko-chrome-pretendard = VISIBLE', status: exp.verdict === 'VISIBLE' ? 'PASS' : 'FAIL', detail: `${exp.config} ${exp.verdict} ${exp.reasons.join('; ')}` });
  const judged = out.filter((r) => r.engine !== 'pdfjs-ff1');
  const n = (rs, v) => rs.filter((r) => r.verdict === v).length;
  console.log(`판정 엔진 3개 × 12 = ${judged.length}칸: VISIBLE ${n(judged, 'VISIBLE')}, NOT_VISIBLE ${n(judged, 'NOT_VISIBLE')}, ERROR ${n(judged, 'ERROR')}; 위치의심 ${judged.filter((r) => r.positionSuspect).length}; 구간 한계 있는 칸 ${judged.filter((r) => r.spanLimits?.length).length}`);
  const ff = out.filter((r) => r.engine === 'pdfjs-ff1');
  console.log(`pdfjs-ff1 12칸: VISIBLE ${n(ff, 'VISIBLE')}, NOT_VISIBLE ${n(ff, 'NOT_VISIBLE')}, ERROR ${n(ff, 'ERROR')}`);
  console.log(`기대 칸: ${exp.config} ${exp.verdict}`);
  saveResults('apply', checks);
}

if (mode === 'regress') await regress();
else if (mode === 'route-sheets') await routeSheets();
else if (mode === 'calibrate') await calibrate();
else if (mode === 'apply') await apply();
else { console.error('사용: regress|route-sheets|calibrate|apply'); process.exit(2); }
