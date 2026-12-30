// Task 5 수정 1차 Step 5b: 글자 단위 위치 검증(exp14 의 텍스트 항목 단위 판정과 따로 판정한다).
//
// 미리 고정한 것(측정 전에 커밋, 결과를 본 뒤 바꾸지 않는다):
// - 표본·쪽: exp14 와 같다(목록 58개, 문서마다 앞 min(20, 쪽 수)쪽, sha256·쪽 수 확인).
// - 기준 A: PDF.js 그리기 경로의 글자별 펜 원점(lib/pdfjs-pen.mjs, getOperatorList + canvas showText 식). 그리는 순서·글자 코드로 짝짓는다.
// - 기준 B: poppler `pdftotext -bbox-layout` 낱말의 시작(xMin)과 끝(xMax), 보이는 쪽 좌표.
// - 허용 오차: A 는 글자 원점 0.1pt(0.05pt 는 함께 집계만). B 는 0.5pt(낱말 상자 정밀도가 확인되지 않아 exp3 의 위치 오차를 씀).
// - 쪽 판정(표시 = exp14 와 같은 extractPageRuns().dropped):
//   A-맞음 = 공백 아닌 우리 글자가 모두 A 와 짝지어지고, 짝의 원점 차이가 모두 0.1pt 이하.
//   표시 없고 A-맞지 않음 → 다툼 글자(0.1pt 초과 또는 짝 없음)가 하나도 빠짐없이 "B 가 우리 편"이면 ab-disagree(기준끼리 어긋남),
//     아니면 unflagged-wrong. "B 가 우리 편" = 그 글자가 우리 글자열로 시작·끝이 맞은 poppler 낱말의 첫 글자(또는 마지막 글자)이고,
//     같은 자리의 A 글자는 그 낱말 시작(끝)에서 0.5pt 넘게 벗어남. 0.1~0.5pt 다툼은 B 로 가를 수 없어 틀린 것으로 센다.
// - Step 5b 기준: unflagged-wrong 쪽 ≤ 고른 쪽의 1%.
// - 국소 양성 대조(실제 쪽 위의 합성 오류, 원래 A-맞은 표시 없는 쪽에만 넣음). 검출 = 그 쪽이 A-맞음이 아니게 됨. 기대 ≥ 95%:
//   (1) 가운데 글자 하나 x +0.2pt (2) x +1pt (3) y +1pt (4) TJ 커닝 하나 빼기 — 첫 |조정| ≥ 0.2pt 글자부터 그 조각 끝까지 옮김
//   (5) Tc·Tw·Tz 명령을 빼고 다시 추출(그래서 0.1pt 넘게 움직인 글자가 있는 쪽에만 넣은 것으로 침)
//   (6) B: 가운데 맞은 낱말의 첫 글자 x +1pt → 그 낱말이 B 에서 맞지 않게 됨.
//   보고만(기대 없음): (4') 커닝 0.1~0.2pt, 같은 합성 오류에 대한 exp14 항목 단위 방법의 검출률.
// 수정(run1 결과를 본 뒤, run2): 기준 B 도구만 고쳤다 — pdftotext -cropbox, 낱말 글자의 제어 문자 제거·NFKC, 세로·역방향 낱말.
//   판정 규칙·허용 오차·대조·기대치는 그대로. run1 결과는 out/exp14b/results-run1.json 에 남긴다.
// 사용: node exp/exp14b-glyph-positions.mjs [--label=X]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { loadPdf } from '../lib/pdf-io.mjs';
import { extractPageRuns } from '../lib/text-run.mjs';
import { flattenGlyphs, compareWithPdfjs } from '../lib/position-compare.mjs';
import { pdfjsPenGlyphs } from '../lib/pdfjs-pen.mjs';
import { alignGlyphs, popplerLayoutWords, wordEnds } from '../lib/glyph-compare.mjs';
import { producerFamily } from '../lib/survey-aggregate.mjs';

const MAX_PAGES = 20;
const TOL_A = 0.1;
const TOL_A_FINE = 0.05;
const TOL_B = 0.5;
const CRITERION = 0.01;
const DETECT = 0.95;
const ITEM_PAGE_OK = 0.99; // exp14 의 쪽 기준(대조 비교용)
const PUBLIC_DIR = join(ROOT, 'samples/public');
const PDFJS = join(ROOT, 'spike/node_modules/pdfjs-dist');
const manifest = JSON.parse(readFileSync(join(ROOT, 'spike/fixtures/public-samples.json'), 'utf8')).samples;
const dir = join(OUT_DIR, 'exp14b');
mkdirSync(dir, { recursive: true });
const nonBlank = (g) => !!(g.text ?? '').replace(/\s+/g, '');
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// 우리 글자열과 A 를 견준다. 결과: 쪽의 A 판정 재료.
function judgeA(ours, ref) {
  const al = alignGlyphs(ours, ref);
  const refOf = new Map(al.pairs);
  const d = new Map(al.pairs.map(([i, j]) => [i, dist(ours[i].origin, ref[j].origin)]));
  const disputed = [];
  let nb = 0, within = 0, withinFine = 0;
  ours.forEach((g, i) => {
    if (!nonBlank(g)) return;
    nb++;
    if (!refOf.has(i)) { disputed.push(i); return; }
    if (d.get(i) <= TOL_A) within++; else disputed.push(i);
    if (d.get(i) <= TOL_A_FINE) withinFine++;
  });
  return { al, refOf, d, disputed, nb, within, withinFine, ok: disputed.length === 0 };
}
const aWrong = (ours, ref) => !judgeA(ours, ref).ok;

// 표 모으기
const pages = [];
const controls = { x02: [], x1: [], y1: [], kern: [], kernSmall: [], tctwtz: [], bx1: [] }; // 값: { a, item } 검출 여부
const itemControls = { x1: [], kern: [] };
let errors = 0;
const docs = [];
const kernStats = { glyphs: 0, within: 0, withinFine: 0, kernedGlyphs: 0, kernedWithin: 0, kernedWithinFine: 0 };
const bStats = { pages: 0, words: 0, startOurs: 0, endOursGivenStart: 0, startA: 0, endAGivenStart: 0, missCauses: {} };

for (const s of manifest) {
  const path = join(PUBLIC_DIR, s.file);
  const d = { file: s.file, family: producerFamily(s.producer, s.creator), error: null };
  docs.push(d);
  try {
    if (!existsSync(path)) throw new Error('파일 없음');
    const bytes = readFileSync(path);
    if (createHash('sha256').update(bytes).digest('hex') !== s.sha256) throw new Error('sha256 불일치');
    const doc = await loadPdf(path);
    if (doc.getPageCount() !== s.pages) throw new Error('쪽 수 불일치');
    const task = getDocument({ data: new Uint8Array(bytes), cMapUrl: `${PDFJS}/cmaps/`, standardFontDataUrl: `${PDFJS}/standard_fonts/`, wasmUrl: `${PDFJS}/wasm/`, verbosity: 0, fontExtraProperties: true });
    const pd = await task.promise;
    for (let p = 0; p < Math.min(MAX_PAGES, s.pages); p++) {
      const page = doc.getPage(p);
      const { runs, dropped, view } = extractPageRuns(page);
      const ours = flattenGlyphs(runs);
      const proxy = await pd.getPage(p + 1);
      const ref = await pdfjsPenGlyphs(proxy);
      const refT = ref.map((g) => ({ ...g, text: g.unicode }));
      const flagged = dropped.length > 0;
      const A = judgeA(ours, ref);
      const words = popplerLayoutWords(path, p + 1);
      const wo = wordEnds(ours, words, view.toView, TOL_B);
      const wa = wordEnds(refT, words, view.toView, TOL_B);
      // B 통계(모든 쪽)
      bStats.pages++; bStats.words += words.length;
      bStats.startOurs += wo.filter((w) => w.start).length; bStats.endOursGivenStart += wo.filter((w) => w.start && w.end).length;
      bStats.startA += wa.filter((w) => w.start).length; bStats.endAGivenStart += wa.filter((w) => w.start && w.end).length;
      for (const w of wo.filter((x) => !x.start)) {
        // 시작이 안 맞은 낱말의 원인 분류(느슨하게 다시 찾아 봄)
        const near = ours.filter((g) => nonBlank(g)).map((g) => ({ g, v: view.toView(g.origin) }));
        const xNear = near.filter((q) => Math.abs(q.v[0] - w.word.xMin) <= TOL_B);
        let cause;
        if (!xNear.length) cause = near.some((q) => Math.abs(q.v[0] - w.word.xMin) <= 3 && q.v[1] >= w.word.yMin - 1 && q.v[1] <= w.word.yMax + 1) ? '시작 0.5~3pt 어긋남' : '근처 글자 없음';
        else if (!xNear.some((q) => q.v[1] >= w.word.yMin - TOL_B && q.v[1] <= w.word.yMax + TOL_B)) cause = '세로로 상자 밖';
        else cause = '글자가 다름(낱말 경계·글자 변환)';
        bStats.missCauses[cause] = (bStats.missCauses[cause] ?? 0) + 1;
      }
      // 다툼 글자 가르기
      let status;
      if (A.nb === 0) status = ref.some(nonBlank) || ref.some((g) => (g.unicode ?? '').trim()) ? 'no-ours' : 'empty';
      else if (A.ok) status = flagged ? 'flagged-correct' : 'correct';
      else if (flagged) status = 'flagged-wrong';
      else {
        const byFirst = new Map(), byLast = new Map();
        for (const w of wo) if (w.start && w.end && (w.side ?? 'right') === 'right') { byFirst.set(w.first, w); byLast.set(w.last, w); } // 가로(→) 낱말만 가르는 데 씀
        const sideWithUs = (i) => {
          const j = A.refOf.get(i);
          if (j === undefined) return false;
          const w1 = byFirst.get(i), w2 = byLast.get(i);
          if (w1 && Math.abs(view.toView(ref[j].origin)[0] - w1.word.xMin) > TOL_B) return true;
          if (w2) {
            const e = view.toView([ref[j].origin[0] + ref[j].dir[0] * ref[j].width, ref[j].origin[1] + ref[j].dir[1] * ref[j].width]);
            if (Math.abs(e[0] - w2.word.xMax) > TOL_B) return true;
          }
          return false;
        };
        status = A.disputed.every(sideWithUs) ? 'ab-disagree' : 'unflagged-wrong';
      }
      // 커닝 통계(짝지어진 공백 아닌 글자)
      for (const [i] of A.al.pairs) {
        const g = ours[i];
        if (!nonBlank(g)) continue;
        kernStats.glyphs++;
        if (A.d.get(i) <= TOL_A) kernStats.within++;
        if (A.d.get(i) <= TOL_A_FINE) kernStats.withinFine++;
        if (Math.abs(g.kernBefore) >= 0.01) {
          kernStats.kernedGlyphs++;
          if (A.d.get(i) <= TOL_A) kernStats.kernedWithin++;
          if (A.d.get(i) <= TOL_A_FINE) kernStats.kernedWithinFine++;
        }
      }
      const rec = {
        file: s.file, family: d.family, lang: s.lang, page: p + 1, status, flagged, dropped, nonBlank: A.nb, refCount: ref.length,
        aligned: A.al.pairs.length, oursOnly: A.al.oursOnly.length, refOnly: A.al.refOnly.length, within: A.within, withinFine: A.withinFine,
        disputed: A.disputed.length, maxD: Math.max(0, ...[...A.d.values()]),
        disputedSample: A.disputed.slice(0, 4).map((i) => ({ text: ours[i].text, ours: ours[i].origin.map((v) => +v.toFixed(3)), ref: A.refOf.has(i) ? ref[A.refOf.get(i)].origin.map((v) => +v.toFixed(3)) : null })),
        words: words.length, wordsStartOurs: wo.filter((w) => w.start).length, wordsEndOurs: wo.filter((w) => w.start && w.end).length,
        wordsStartA: wa.filter((w) => w.start).length, wordsEndA: wa.filter((w) => w.start && w.end).length,
        hasKern: ours.some((g) => Math.abs(g.kernBefore) >= 0.01), rotate: view.rotate,
      };
      pages.push(rec);

      // ===== 국소 양성 대조: 원래 A-맞은 표시 없는 쪽에만 =====
      if (status === 'correct') {
        const items = (await proxy.getTextContent({ disableNormalization: true })).items.filter((it) => 'str' in it);
        const itemOk = (gl) => { const c = compareWithPdfjs(items, gl); return c.length === 0 || c.filter((x) => x.ok).length / c.length >= ITEM_PAGE_OK; };
        const baseItemOk = itemOk(ours);
        const cand = A.al.pairs.map(([i]) => i).filter((i) => nonBlank(ours[i]));
        const mid = cand[Math.floor(cand.length / 2)];
        const shifted = (dx, dy) => ours.map((g, i) => (i === mid ? { ...g, origin: [g.origin[0] + dx, g.origin[1] + dy] } : g));
        controls.x02.push(aWrong(shifted(0.2, 0), ref));
        const s1 = shifted(1, 0);
        controls.x1.push(aWrong(s1, ref));
        if (baseItemOk) itemControls.x1.push(!itemOk(s1));
        controls.y1.push(aWrong(shifted(0, 1), ref));
        // 커닝 하나 빼기
        for (const [bucket, lo, hi] of [['kern', 0.2, Infinity], ['kernSmall', 0.1, 0.2]]) {
          const k = ours.findIndex((g) => nonBlank(g) && Math.abs(g.kernBefore) >= lo && Math.abs(g.kernBefore) < hi);
          if (k < 0) continue;
          const kb = ours[k].kernBefore, run = ours[k].runKey;
          const per = ours.map((g, i) => (i >= k && g.runKey === run ? { ...g, origin: [g.origin[0] - kb * g.dir[0], g.origin[1] - kb * g.dir[1]] } : g));
          controls[bucket].push(aWrong(per, ref));
          if (bucket === 'kern' && baseItemOk) itemControls.kern.push(!itemOk(per));
        }
        // Tc·Tw·Tz 무시
        const alt = flattenGlyphs(extractPageRuns(page, { transformOps: (ops) => ops.filter((o) => !['Tc', 'Tw', 'Tz'].includes(o.op)) }).runs);
        if (alt.length === ours.length && alt.some((g, i) => nonBlank(g) && dist(g.origin, ours[i].origin) > TOL_A)) controls.tctwtz.push(aWrong(alt, ref));
        // B: 가운데 맞은 낱말의 첫 글자 1pt
        const good = wo.filter((w) => w.start && w.end);
        if (good.length) {
          const w = good[Math.floor(good.length / 2)];
          const sh = ours.map((g, i) => (i === w.first ? { ...g, origin: [g.origin[0] + g.dir[0], g.origin[1] + g.dir[1]] } : g));
          const again = wordEnds(sh, [w.word], view.toView, TOL_B)[0];
          controls.bx1.push(!(again.start && again.end && again.first === w.first) || again.startErr > TOL_B);
        }
      }
      process.stdout.write(status === 'unflagged-wrong' ? '!' : status === 'ab-disagree' ? 'd' : status.startsWith('flagged') ? 'f' : '.');
    }
    await task.destroy();
  } catch (e) {
    d.error = String(e.stack ?? e).slice(0, 300);
    errors++;
  }
  console.log(` ${s.file}${d.error ? ` ERROR ${d.error}` : ''}`);
}

// ===== 집계 =====
const total = pages.length;
const tally = {};
for (const r of pages) tally[r.status] = (tally[r.status] ?? 0) + 1;
const byFamily = {};
for (const r of pages) { const f = (byFamily[r.family] ??= { pages: 0 }); f.pages++; f[r.status] = (f[r.status] ?? 0) + 1; }
const rate = (arr) => (arr.length ? arr.filter(Boolean).length / arr.length : null);
const ctl = Object.fromEntries(Object.entries(controls).map(([k, v]) => [k, { n: v.length, detected: v.filter(Boolean).length, rate: rate(v) }]));
const itemCtl = Object.fromEntries(Object.entries(itemControls).map(([k, v]) => [k, { n: v.length, detected: v.filter(Boolean).length, rate: rate(v) }]));
const expected = ['x02', 'x1', 'y1', 'kern', 'tctwtz', 'bx1'];
const controlsOk = expected.every((k) => ctl[k].n > 0 && ctl[k].rate >= DETECT);
const unflaggedWrong = tally['unflagged-wrong'] ?? 0;
const verdict = errors ? 'ERROR' : !controlsOk ? 'FAIL' : unflaggedWrong / total <= CRITERION ? 'PASS' : 'FAIL';

console.log('\n===== Step 5b 결과 =====');
console.log(`고른 쪽 ${total}, 오류 ${errors}`);
console.log(`쪽 분류: ${JSON.stringify(tally)}`);
console.log(`표시 없이 글자 단위로 틀린 쪽: ${unflaggedWrong}/${total} = ${((unflaggedWrong / total) * 100).toFixed(2)}% (기준 ≤ 1%)`);
console.log(`짝지어진 공백 아닌 글자 ${kernStats.glyphs}: ≤0.1pt ${kernStats.within}, ≤0.05pt ${kernStats.withinFine}`);
console.log(`TJ 조정 바로 뒤 글자 ${kernStats.kernedGlyphs}: ≤0.1pt ${kernStats.kernedWithin}, ≤0.05pt ${kernStats.kernedWithinFine}`);
console.log(`커닝이 있는 쪽 ${pages.filter((r) => r.hasKern).length}, 그중 A-맞음(표시 없음) ${pages.filter((r) => r.hasKern && r.status === 'correct').length}`);
console.log(`poppler 낱말 ${bStats.words}: 우리 시작 맞음 ${bStats.startOurs}, 그중 끝도 맞음 ${bStats.endOursGivenStart} / A 시작 ${bStats.startA}, 끝도 ${bStats.endAGivenStart}`);
console.log(`시작이 안 맞은 낱말 원인: ${JSON.stringify(bStats.missCauses)}`);
console.log('만든 프로그램별:');
for (const [k, v] of Object.entries(byFamily)) console.log(`  ${k}: ${JSON.stringify(v)}`);
for (const [k, v] of Object.entries(ctl)) console.log(`대조 ${k}: ${v.detected}/${v.n}${expected.includes(k) ? ` (기대 ≥ ${DETECT * 100}%)` : ' (보고만)'}`);
for (const [k, v] of Object.entries(itemCtl)) console.log(`(참고) 같은 합성 오류에 대한 항목 단위 방법 ${k}: ${v.detected}/${v.n}`);
for (const r of pages.filter((x) => x.status !== 'correct' && x.status !== 'empty')) console.log(`  ${r.status} ${r.file} ${r.page} 다툼 ${r.disputed} 최대 ${r.maxD.toFixed(3)} 짝없음 ${r.oursOnly}/${r.refOnly} ${JSON.stringify(r.disputedSample.slice(0, 2))}`);
console.log(`판정(Step 5b): ${verdict}`);
const label = process.argv.find((x) => x.startsWith('--label='))?.slice(8);
writeFileSync(join(dir, label ? `results-${label}.json` : 'results.json'), JSON.stringify({ verdict, total, tally, byFamily, kernStats, bStats, controls: ctl, itemControls: itemCtl, docs, pages }, null, 1));
process.exit(verdict === 'PASS' ? 0 : 1);
