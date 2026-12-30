// Task 6 수정 2차 4: 지우고 다시 치기를 새 표본으로 다시 잰다(A3′). 실행:
//   node spike/exp/exp21-retype2.mjs select                      — 표본 고르기와 run1 표본과의 겹침 확인(겹침 0 이어야 함)
//   node spike/exp/exp21-retype2.mjs run <r2|r1> <new|dev>        — 엔진(r2 = 지금, r1 = 수정 1차 e01d184 사본, 경로 R1_ROOT)으로 표본을 다시 친다
//   node spike/exp/exp21-retype2.mjs report                       — 표와 판정
// 표본(측정 전 고정): A3 와 같은 문서·같은 쪽·같은 후보 규칙(candidateWords)·STRIDE 5·문서당 12개, OFFSET 만 2 → 4.
//   (i − 2) % 5 = 0 인 낱말(run1)과 (i − 4) % 5 = 0 인 낱말은 겹칠 수 없고, select 가 (파일, 쪽, 글자 열쇠)로 겹침 0 을 코드로 확인한다.
//   run1 표본(OFFSET 2)은 "개발 표본"(규칙을 고칠 때 본 낱말)으로 따로 적는다.
// 판정(A3′, 원래 기준 그대로): 새 표본에서 r2 엔진의 "표시 없이 0.1pt 를 넘는 낱말" ≤ 1%(전체 낱말 수 대비)이면 PASS.
//   함께 내는 것: 0.25·0.5·1pt 초과 비율, 거절·표시 비율, 쓸 수 있는 몫(표시·거절 없이 ≤0.1pt, ≤0.25pt), 제작 프로그램별.
//   대조: 같은 새 표본에서 r1(수정 1차 엔진, inherit·중앙값 — run1 판정과 같은 변형).
//   쪽 전체 확인(모든 편집): 편집 줄(기준선 ±0.5pt) 밖 글자 중 움직인(>0.001pt) 글자가 있는 낱말 수 — 0 이어야 함.
// 정직한 기대(측정 전에 적음):
//   - 한컴: 개발 표본에서 격자 모형은 'abs' 줄 낱말 167 중 확실 ~65(그중 틀림 ~3), 나머지 ~100 은 표시였다. 새 표본에서도 비슷하게
//     한 칸 오차의 대부분이 "표시"로 넘어가고, 표시 없이 틀림은 한컴 기준 2~5% 로 줄 것이다. 대신 한컴의 표시 비율이 50% 넘게 오른다.
//   - Word: 격자 없음(exp20) → 이어받기 v2. 한 칸(≈0.11pt) 오차는 거의 그대로(25~35%) 남을 것이다 — Word 는 FAIL 의 주 원인으로 남는다.
//   - InDesign·Quartz·PDFMaker: 근거 3개 미만 표시로 꼬리가 줄고 표시 비율이 오른다. 표시 없이 틀림 3~6%.
//   - 전체: 표시 없이 0.1pt 초과는 r1 대비 줄지만 1% 기준은 넘을 것이다(예상 판정 FAIL, 10% 안팎). >0.25pt 는 1% 아래로 내려가기를 기대.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { flatGlyphs } from '../lib/edit-width.mjs';
import { candidateWords, STRIDE, PER_DOC } from '../lib/width-retype.mjs';
import { targetPages, FAMILIES } from './exp18-spacing.mjs';

export const OFFSET_DEV = 2, OFFSET_NEW = 4;
export const TOL = 0.1, MAX_WRONG = 0.01;
const dir = join(OUT_DIR, 'exp21');
mkdirSync(dir, { recursive: true });
const PUBLIC = join(ROOT, 'samples/public');
const keyOf = (w) => w.glyphs.map((g) => `${g.ri}:${g.gi}`).join(',');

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
        out.push({ family: d.family, file: d.file, page: pg, key: keyOf(w), text: w.glyphs.map((g) => g.text).join(''), followers: w.followers.map((g) => `${g.ri}:${g.gi}`) });
      }
    }
  }
  return out;
}

async function select() {
  const dev = await selectWords(OFFSET_DEV), neu = await selectWords(OFFSET_NEW);
  const run1 = JSON.parse(readFileSync(join(OUT_DIR, 'exp18/a3-run1.json'), 'utf8'));
  const devSameAsRun1 = dev.length === run1.length && dev.every((w, k) => w.file === run1[k].file && w.page === run1[k].page && w.text === run1[k].text);
  const id = (w) => `${w.file}|${w.page}|${w.key}`;
  const devIds = new Set(dev.map(id));
  const overlap = neu.filter((w) => devIds.has(id(w)));
  console.log(`개발 표본(OFFSET ${OFFSET_DEV}) ${dev.length}낱말 — run1 a3-run1.json 과 같은 낱말·순서: ${devSameAsRun1}`);
  console.log(`새 표본(OFFSET ${OFFSET_NEW}) ${neu.length}낱말 — 개발 표본과 겹침 ${overlap.length}`);
  if (overlap.length || !devSameAsRun1) { console.log('겹침이 있거나 개발 표본이 run1 과 다름 — 멈춤'); process.exitCode = 1; return; }
  writeFileSync(join(dir, 'words-dev.json'), JSON.stringify(dev));
  writeFileSync(join(dir, 'words-new.json'), JSON.stringify(neu));
}

// 쪽 전체 확인: 편집 줄 밖에서 움직인 글자
function movedOutside(G, G2, wordKeys) {
  const base = G.find((g) => wordKeys.has(`${g.ri}:${g.gi}`)).o[1];
  const moved = [];
  for (let k = 0; k < G.length; k++) {
    const dd = Math.hypot(G2[k].o[0] - G[k].o[0], G2[k].o[1] - G[k].o[1]);
    if (dd > 1e-3 && Math.abs(G[k].o[1] - base) > 0.5) moved.push({ text: G[k].text, dy: +(G[k].o[1] - base).toFixed(2), move: +dd.toFixed(3) });
  }
  return moved;
}

async function run(engine, set) {
  const words = JSON.parse(readFileSync(join(dir, `words-${set}.json`), 'utf8'));
  const root = engine === 'r1' ? process.env.R1_ROOT : join(ROOT, 'spike');
  if (!root) throw new Error('R1_ROOT 가 필요');
  const { retypeOne } = await import(join(root, 'lib/width-retype.mjs'));
  const variant = engine === 'r1' ? { spacing: 'inherit', agg: 'median' } : { spacing: 'v2' };
  const rows = [];
  let lastFile = null, doc = null;
  for (const w of words) {
    if (w.file !== lastFile) { doc = await loadPdf(join(PUBLIC, w.file)); lastFile = w.file; }
    const page = doc.getPage(w.page - 1);
    const runs = extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page));
    const G = flatGlyphs(runs);
    const byKey = new Map(G.map((g) => [`${g.ri}:${g.gi}`, g]));
    const word = { glyphs: w.key.split(',').map((k) => byKey.get(k)), followers: w.followers.map((k) => byKey.get(k)) };
    const r = retypeOne(page, word, variant);
    const row = { family: w.family, file: w.file, page: w.page, text: w.text, outcome: r.outcome, code: r.code, detail: r.detail, maxWordPt: r.maxWordPt, maxFolPt: r.maxFolPt, maxOtherPt: r.maxOtherPt, maxPt: r.maxPt, flagged: r.flagged, how: r.how, gridHow: r.gridHow, th: r.th, tc: r.tc, tw: r.tw };
    if (r.outcome === 'edited') {
      const G2 = flatGlyphs(extractRuns(parseContent(serializeContent(r.parsed)).ops, pageFonts(page)));
      row.movedOutside = movedOutside(G, G2, new Set(w.key.split(',')));
    }
    rows.push(row);
  }
  writeFileSync(join(dir, `a3p-${engine}-${set}.json`), JSON.stringify(rows, null, 1));
  console.log(`${engine} ${set}: ${rows.length}낱말 저장`);
}

export function classify(r) {
  if (r.outcome !== 'edited') return r.outcome; // refused | error
  if (r.flagged) return 'flagged';
  return r.maxPt <= TOL ? 'ok' : 'wrong';
}
export function summarize(R) {
  const n = R.length;
  const c = (f) => R.filter(f).length;
  const unf = (x) => x.outcome === 'edited' && !x.flagged;
  return {
    n, refused: c((x) => x.outcome === 'refused'), error: c((x) => x.outcome === 'error'), flagged: c((x) => x.outcome === 'edited' && x.flagged),
    ok: c((x) => classify(x) === 'ok'), w01: c((x) => unf(x) && x.maxPt > 0.1), w025: c((x) => unf(x) && x.maxPt > 0.25), w05: c((x) => unf(x) && x.maxPt > 0.5), w1: c((x) => unf(x) && x.maxPt > 1),
    w005: c((x) => unf(x) && x.maxPt > 0.05), use025: c((x) => unf(x) && x.maxPt <= 0.25), moved: c((x) => x.movedOutside?.length), other: Math.max(0, ...R.map((x) => x.maxOtherPt ?? 0)),
  };
}
const pc = (a, n) => `${a}(${n ? ((100 * a) / n).toFixed(1) : '-'}%)`;
export function line(label, s) {
  return `${label.padEnd(24)} 낱말 ${String(s.n).padStart(3)} | 거절 ${pc(s.refused, s.n)} 오류 ${s.error} 표시 ${pc(s.flagged, s.n)} | 표시 없이 >0.1 ${pc(s.w01, s.n)} >0.25 ${pc(s.w025, s.n)} >0.5 ${pc(s.w05, s.n)} >1 ${pc(s.w1, s.n)} (>0.05 ${pc(s.w005, s.n)}) | 쓸 수 있는 몫 ≤0.1 ${pc(s.ok, s.n)} ≤0.25 ${pc(s.use025, s.n)} | 줄 밖 움직임 ${s.moved} 다른 글자 최대 ${s.other.toFixed(3)}`;
}
function report() {
  for (const [engine, set] of [['r2', 'new'], ['r1', 'new'], ['r2', 'dev']]) {
    let R; try { R = JSON.parse(readFileSync(join(dir, `a3p-${engine}-${set}.json`), 'utf8')); } catch { console.log(`${engine}-${set}: 없음`); continue; }
    console.log(`\n== 엔진 ${engine}, ${set === 'new' ? '새 표본' : '개발 표본(run1 낱말)'}`);
    for (const f of FAMILIES) line && console.log('  ' + line(f, summarize(R.filter((x) => x.family === f))));
    console.log('  ' + line('Tz≠100', summarize(R.filter((x) => x.th !== undefined && x.th !== 1))));
    console.log('  ' + line('전체', summarize(R)));
    const codes = {}; for (const x of R) if (x.outcome !== 'edited') codes[x.code ?? x.detail] = (codes[x.code ?? x.detail] ?? 0) + 1;
    console.log(`  거절·오류 코드: ${JSON.stringify(codes)}`);
    if (engine === 'r2' && set === 'new') {
      const s = summarize(R);
      console.log(`판정(A3′): ${s.w01 / s.n <= MAX_WRONG ? 'PASS' : 'FAIL'} — 표시 없이 ${TOL}pt 를 넘는 낱말 ${s.w01}/${s.n} = ${((100 * s.w01) / s.n).toFixed(2)}% (기준 ≤ ${MAX_WRONG * 100}%)`);
      const g = {}; for (const x of R) if (x.gridHow) { const k = `${x.gridHow}|${classify(x)}`; g[k] = (g[k] ?? 0) + 1; }
      console.log(`  격자 모형 경로별: ${JSON.stringify(g)}`);
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [step, a, b] = process.argv.slice(2);
  if (step === 'select') await select();
  else if (step === 'run') await run(a, b);
  else if (step === 'report') report();
  else console.log('select | run <r2|r1> <new|dev> | report');
}
