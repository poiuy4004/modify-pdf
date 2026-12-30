// Task 6 수정 3차 3·4: 셋째 표본(A3″)으로 한 번 더 재고, 사람 눈 확인 묶음을 만든다. 실행(spike/ 에서):
//   node exp/exp26-retype3.mjs select                          — 셋째 표본 고르기, run1·A3′ 표본과 겹침 0 확인, 줄 단위 겹침 표시
//   R1_ROOT=<e01d184 사본 spike> R2_ROOT=<4b6307e 사본 spike> node exp/exp26-retype3.mjs run <r1|r2|r3> <new|third>
//   node exp/exp26-retype3.mjs report                          — 표와 판정
//   node exp/exp26-retype3.mjs eye                             — 사람 눈 확인 묶음(spike/out/exp26/eye-check/)
//
// 표본(측정 전 고정): A3·A3′ 와 같은 문서·쪽·후보 규칙(candidateWords)·STRIDE 5·문서당 12개, OFFSET 만 1.
//   run1(OFFSET 2)·A3′(OFFSET 4) 와는 (i − o) % 5 로 겹칠 수 없고, select 가 (파일, 쪽, 글자 열쇠)로 겹침 0 을 코드로 확인한다.
//   새 낱말이지만 run1·A3′ 낱말과 같은 줄을 공유할 수 있다(일반화는 시험하지 않음). 줄(파일·쪽·첫 글자 기준선 0.5pt 반올림)이
//   run1·A3′ 어느 낱말과도 겹치지 않는 낱말을 lineDisjoint 로 표시해 그 부분집합의 수치를 따로 낸다.
// 엔진: r3 = 지금(수정 3차), r2 = 4b6307e 사본(R2_ROOT), r1 = e01d184 사본(R1_ROOT). 변형은 exp21 과 같다(r2·r3 v2, r1 inherit·중앙값).
// 넓힌 지표(lib/retype-compare.mjs): 원점 말고 글자 수·글자·글꼴·크기·채움색·렌더 모드·Tz·Ts·잘라내기 경로. 모든 엔진 결과를
//   지금 추출기로 다시 읽어 센다. "쓸 수 있음" = 편집됨 · 표시 없음 · 원점 ≤ 0.1pt · 상태 바뀐 글자 0.
//
// 판정(A3″, 원래 기준 그대로): 셋째 표본에서 r3 엔진의 "표시 없이 0.1pt 를 넘는 낱말" ≤ 1%(전체 낱말 수 대비)이면 PASS.
//   보조(넓힌 기준): 표시 없이 "0.1pt 초과 또는 상태 바뀜" ≤ 1%. 함께 내는 것: 0.13/0.25/0.5/1pt 초과, 표시와 무관한 배치 오차
//   (편집된 낱말 중 >0.1/0.25/1/20pt 수, r1·r2·r3 같은 낱말 — 셋 다 편집한 공통 낱말에서도), 쓸 수 있는 몫(넓힌 지표),
//   거절·표시 비율, 거절 코드, 제작 프로그램별, 줄 단위로 겹치지 않는 부분집합. A3′(new) 에도 r1·r2·r3 를 같은 지표로 다시 센다
//   ("위치는 맞지만 다른 것이 달라진 낱말" 수).
//
// 정직한 기대(측정 전에 적음):
//   - 판정: FAIL. r3 의 표시 없이 0.1pt 초과는 5~10%(A3′ 의 r2 5.84% 보다 나빠질 수 있음 — grid-none 낱말이 이제 표시 없는
//     이어받기 자리로 가고, 재검토의 "격자 끈 v2" 추정이 약 8%). Word 의 한 칸 오차는 그대로다.
//   - 표시와 무관한 배치 오차: r3 의 20pt 초과 0(placement-implausible 과 grid-none 제거), 1pt 초과는 r1 수준(편집 낱말의 4~6%).
//     r2 는 20pt 초과가 여럿(A3′ 에서 12) 나올 것이다.
//   - mixed-style 거절: 낱말의 3~8%(여러 조각에 걸친 낱말 약 18% 중 색·잘라내기·크기가 다른 것). placement-implausible: 0~2%.
//   - 넓힌 지표: r1·r2 에서 "위치는 맞지만 상태가 바뀐" 낱말이 A3′ 에 3~10개(재검토가 본 mois '면)2024.' 포함), r3 는 0
//     (같은 구간에서 상태가 다르면 거절하므로). 상태가 바뀐 r3 낱말이 있으면 그것은 버그다.
//   - 쓸 수 있는 몫(넓힌 지표): r3 35~45%.
//   - 줄 단위로 겹치지 않는 부분집합은 작아서(수십 낱말) 수치의 폭이 넓을 것이다.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { flatGlyphs } from '../lib/edit-width.mjs';
import { candidateWords, STRIDE, PER_DOC } from '../lib/width-retype.mjs';
import { compareRetype } from '../lib/retype-compare.mjs';
import { targetPages, FAMILIES } from './exp18-spacing.mjs';
import { buildEyeBundle } from './exp26-eye.mjs';

export const OFFSET_THIRD = 1;
export const TOL = 0.1, MAX_WRONG = 0.01;
export const dir = join(OUT_DIR, 'exp26');
mkdirSync(dir, { recursive: true });
export const PUBLIC = join(ROOT, 'samples/public');
const keyOf = (w) => w.glyphs.map((g) => `${g.ri}:${g.gi}`).join(',');
const lineIdOf = (file, page, g) => `${file}|${page}|${(Math.round(g.o[1] * 2) / 2).toFixed(1)}`;

async function selectWords(offset) {
  const out = [];
  for (const d of targetPages()) {
    let doc; try { doc = await loadPdf(join(PUBLIC, d.file)); } catch { continue; }
    let seen = 0, taken = 0;
    for (const pg of d.pages) {
      if (taken >= PER_DOC) break;
      const page = doc.getPage(pg - 1);
      for (const w of candidateWords(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page)))) {
        const i = seen++;
        if (i < offset || (i - offset) % STRIDE !== 0 || taken >= PER_DOC) continue;
        taken++;
        out.push({ family: d.family, file: d.file, page: pg, key: keyOf(w), text: w.glyphs.map((g) => g.text).join(''), followers: w.followers.map((g) => `${g.ri}:${g.gi}`), line: lineIdOf(d.file, pg, w.glyphs[0]) });
      }
    }
  }
  return out;
}

async function select() {
  const third = await selectWords(OFFSET_THIRD);
  const id = (w) => `${w.file}|${w.page}|${w.key}`;
  const old = [...JSON.parse(readFileSync(join(OUT_DIR, 'exp21/words-dev.json'), 'utf8')), ...JSON.parse(readFileSync(join(OUT_DIR, 'exp21/words-new.json'), 'utf8'))];
  // 옛 표본의 줄 열쇠: 같은 문서·쪽을 다시 읽어 첫 글자 기준선으로
  const oldLines = new Set();
  const docs = new Map();
  for (const w of old) {
    if (!docs.has(w.file)) docs.set(w.file, await loadPdf(join(PUBLIC, w.file)));
    const page = docs.get(w.file).getPage(w.page - 1);
    const G = flatGlyphs(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page)));
    const g0 = G.find((g) => `${g.ri}:${g.gi}` === w.key.split(',')[0]);
    oldLines.add(lineIdOf(w.file, w.page, g0));
  }
  const oldIds = new Set(old.map(id));
  const overlap = third.filter((w) => oldIds.has(id(w)));
  for (const w of third) w.lineDisjoint = !oldLines.has(w.line);
  console.log(`셋째 표본(OFFSET ${OFFSET_THIRD}) ${third.length}낱말 — run1·A3′ 낱말 ${old.length}개와 겹침 ${overlap.length}, 줄도 겹치지 않는 낱말 ${third.filter((w) => w.lineDisjoint).length}`);
  if (overlap.length) { console.log('겹침이 있음 — 멈춤'); process.exitCode = 1; return; }
  writeFileSync(join(dir, 'words-third.json'), JSON.stringify(third));
}

export function wordsOf(set) {
  return JSON.parse(readFileSync(set === 'new' ? join(OUT_DIR, 'exp21/words-new.json') : join(dir, 'words-third.json'), 'utf8'));
}
export const VARIANT = { r1: { spacing: 'inherit', agg: 'median' }, r2: { spacing: 'v2' }, r3: { spacing: 'v2' } };
export async function engineModule(engine) {
  const root = engine === 'r1' ? process.env.R1_ROOT : engine === 'r2' ? process.env.R2_ROOT : join(ROOT, 'spike');
  if (!root) throw new Error(`${engine} 엔진 사본 경로(R1_ROOT·R2_ROOT)가 필요`);
  return import(join(root, 'lib/width-retype.mjs'));
}
// 낱말 하나를 엔진으로 다시 치고 넓힌 지표까지 낸다.
export function retypeRow(mod, engine, page, w, opts) {
  const fonts = pageFonts(page);
  const G = flatGlyphs(extractRuns(parseContent(readPageContent(page)).ops, fonts));
  const byKey = new Map(G.map((g) => [`${g.ri}:${g.gi}`, g]));
  const word = { glyphs: w.key.split(',').map((k) => byKey.get(k)), followers: w.followers.map((k) => byKey.get(k)) };
  const r = mod.retypeOne(page, word, { ...VARIANT[engine], ...(opts ? { opts } : {}) });
  const row = { family: w.family, file: w.file, page: w.page, text: w.text, lineDisjoint: w.lineDisjoint, outcome: r.outcome, code: r.code, detail: r.detail, maxWordPt: r.maxWordPt, maxFolPt: r.maxFolPt, maxOtherPt: r.maxOtherPt, maxPt: r.maxPt, flagged: r.flagged, gridHow: r.gridHow, how: r.how };
  if (r.outcome === 'edited') {
    const c = compareRetype(G, r.parsed, fonts, new Set(w.key.split(',')), new Set(w.followers));
    row.stateChanged = c.changed.length; row.stateFields = c.fields; row.textChanged = c.textChanged; row.sameCount = c.sameCount;
    row.stateDetail = c.changed.slice(0, 3).map((x) => `${x.text}(${x.where}):${x.fields.map((f) => `${f} ${x.before[f]}→${x.after[f]}`).join(',')}`);
  }
  return { row, parsed: r.parsed };
}

async function run(engine, set) {
  const words = wordsOf(set);
  const mod = await engineModule(engine);
  const rows = [];
  let lastFile = null, doc = null;
  for (const w of words) {
    if (w.file !== lastFile) { doc = await loadPdf(join(PUBLIC, w.file)); lastFile = w.file; }
    rows.push(retypeRow(mod, engine, doc.getPage(w.page - 1), w).row);
  }
  writeFileSync(join(dir, `a3pp-${engine}-${set}.json`), JSON.stringify(rows, null, 1));
  console.log(`${engine} ${set}: ${rows.length}낱말 저장`);
}

// ---------- 집계 ----------
const edited = (x) => x.outcome === 'edited';
const unf = (x) => edited(x) && !x.flagged;
const stateBad = (x) => edited(x) && (x.stateChanged > 0 || x.textChanged || x.sameCount === false);
export const usable = (x) => unf(x) && x.maxPt <= TOL && !stateBad(x);
export function summarize(R) {
  const n = R.length, c = (f) => R.filter(f).length;
  return {
    n, refused: c((x) => x.outcome === 'refused'), error: c((x) => x.outcome === 'error'), flagged: c((x) => edited(x) && x.flagged),
    w01: c((x) => unf(x) && x.maxPt > 0.1), w013: c((x) => unf(x) && x.maxPt > 0.13), w025: c((x) => unf(x) && x.maxPt > 0.25), w05: c((x) => unf(x) && x.maxPt > 0.5), w1: c((x) => unf(x) && x.maxPt > 1),
    wide: c((x) => unf(x) && (x.maxPt > 0.1 || stateBad(x))), posOkStateBad: c((x) => edited(x) && x.maxPt <= TOL && stateBad(x)), stateBad: c(stateBad),
    usable: c(usable), usablePos: c((x) => unf(x) && x.maxPt <= TOL),
    e: c(edited), e01: c((x) => edited(x) && x.maxPt > 0.1), e025: c((x) => edited(x) && x.maxPt > 0.25), e1: c((x) => edited(x) && x.maxPt > 1), e20: c((x) => edited(x) && x.maxPt > 20),
  };
}
const pc = (a, n) => `${a}(${n ? ((100 * a) / n).toFixed(1) : '-'}%)`;
export function line(label, s) {
  return `${label.padEnd(16)} 낱말 ${String(s.n).padStart(3)} | 거절 ${pc(s.refused, s.n)} 오류 ${s.error} 표시 ${pc(s.flagged, s.n)} | 표시 없이 >0.1 ${pc(s.w01, s.n)} >0.13 ${pc(s.w013, s.n)} >0.25 ${pc(s.w025, s.n)} >0.5 ${pc(s.w05, s.n)} >1 ${pc(s.w1, s.n)} | 넓힌 기준 표시 없이 틀림 ${pc(s.wide, s.n)} | 쓸 수 있음(넓힌) ${pc(s.usable, s.n)} (위치만 ${pc(s.usablePos, s.n)}) | 위치 맞고 상태 바뀜 ${s.posOkStateBad} 상태 바뀜 ${s.stateBad} | 편집 ${s.e} 중 >0.1 ${s.e01} >0.25 ${s.e025} >1 ${s.e1} >20 ${s.e20}`;
}
const load = (engine, set) => { try { return JSON.parse(readFileSync(join(dir, `a3pp-${engine}-${set}.json`), 'utf8')); } catch { return null; } };
function report() {
  for (const set of ['third', 'new']) {
    console.log(`\n==== ${set === 'third' ? 'A3″ 셋째 표본(OFFSET 1)' : 'A3′ 새 표본(OFFSET 4) — 넓힌 지표로 다시 셈'}`);
    const all = Object.fromEntries(['r1', 'r2', 'r3'].map((e) => [e, load(e, set)]));
    for (const [engine, R] of Object.entries(all)) {
      if (!R) { console.log(`${engine}: 없음`); continue; }
      console.log(`\n== 엔진 ${engine}`);
      for (const f of FAMILIES) console.log('  ' + line(f, summarize(R.filter((x) => x.family === f))));
      console.log('  ' + line('전체', summarize(R)));
      if (set === 'third') console.log('  ' + line('줄도 새 낱말', summarize(R.filter((x) => x.lineDisjoint))));
      const codes = {}; for (const x of R) if (!edited(x)) codes[x.code ?? x.detail] = (codes[x.code ?? x.detail] ?? 0) + 1;
      console.log(`  거절·오류 코드: ${JSON.stringify(codes)}`);
      const fields = {}; for (const x of R) for (const [f, v] of Object.entries(x.stateFields ?? {})) if (v) fields[f] = (fields[f] ?? 0) + 1;
      console.log(`  상태가 바뀐 낱말의 필드별 낱말 수: ${JSON.stringify(fields)}`);
      for (const x of R.filter((x) => edited(x) && x.maxPt <= TOL && stateBad(x))) console.log(`    위치 맞고 상태 바뀜: ${x.file} p${x.page} '${x.text}' ${x.flagged ? '표시' : '표시 없음'} — ${x.stateDetail.join(' ; ')}`);
      if (engine === 'r3' && set === 'third') {
        const s = summarize(R);
        console.log(`판정(A3″): ${s.w01 / s.n <= MAX_WRONG ? 'PASS' : 'FAIL'} — 표시 없이 ${TOL}pt 를 넘는 낱말 ${s.w01}/${s.n} = ${((100 * s.w01) / s.n).toFixed(2)}% (기준 ≤ ${MAX_WRONG * 100}%)`);
        console.log(`보조(넓힌 기준): ${s.wide / s.n <= MAX_WRONG ? 'PASS' : 'FAIL'} — ${s.wide}/${s.n} = ${((100 * s.wide) / s.n).toFixed(2)}%`);
      }
    }
    // 셋 다 편집한 공통 낱말에서 배치 오차(표시 무관)
    if (all.r1 && all.r2 && all.r3) {
      const common = all.r3.map((_, k) => k).filter((k) => edited(all.r1[k]) && edited(all.r2[k]) && edited(all.r3[k]));
      for (const e of ['r1', 'r2', 'r3']) {
        const xs = common.map((k) => all[e][k]);
        const c = (t) => xs.filter((x) => x.maxPt > t).length;
        console.log(`  공통 편집 낱말 ${common.length}개, ${e}: >0.1 ${c(0.1)} >0.25 ${c(0.25)} >1 ${c(1)} >20 ${c(20)}`);
      }
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [step, a, b] = process.argv.slice(2);
  if (step === 'select') await select();
  else if (step === 'run') await run(a, b);
  else if (step === 'report') report();
  else if (step === 'eye') await buildEyeBundle();
  else console.log('select | run <r1|r2|r3> <new|third> | report | eye');
}
