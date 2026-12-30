// Task 6 수정 2차 5: 오차 크기별로 눈에 보이는지. 실행: R1_ROOT=<e01d184 사본 spike> node spike/exp/exp23-visibility.mjs
// 표본(측정 전 고정): A3′ 새 표본에서 표시 없이 편집된 낱말 중 0.1pt 를 넘는 것(r1·r2 두 엔진 결과를 합침, 같은 낱말은 한 번).
//   띠: b1 0.10~0.13(한 칸 ≈0.12) / b2 0.13~0.25 / b3 0.25~0.5 / b4 0.5~1 / b5 >1pt. 띠마다 시드 20261206 으로 섞어 최대 6개.
// 그림: 원본 쪽과 다시 친 쪽을 각각 한 쪽짜리 PDF 로 떼어 poppler 600dpi 로 같은 자리(낱말 시작 −40pt ~ +260pt, 기준선 −1.2em ~ +1.8em)를 잘라
//   위·아래로 나란히 붙인다. 편집한 낱말은 표시하지 않는다. 위(A)·아래(B) 중 어느 쪽이 원본인지는 같은 시드로 정하고,
//   파일 이름은 pair-NN(띠·낱말이 드러나지 않게 전체를 섞은 번호)이다. 정답(어느 쪽이 원본, 띠, 낱말, 오차)은 key.json 에 따로 둔다.
// 판정기: 같은 두 한 쪽 PDF 를 3엔진 judgeEdit(편집 줄 글자열로 낱말 묶음 찾기)으로 견준다 — 결과는 judge.json(정답 파일과 따로).
// 기대(측정 전): b1·b2 는 600dpi 에서도 눈으로 거의 못 가르고 판정기는 NOT_VISIBLE, b4·b5 는 판정기와 눈 모두 가른다. b3 은 갈림.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { loadPdf, readPageContent, savePdf, writePageContent } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { flatGlyphs } from '../lib/edit-width.mjs';
import { renderPage, readPpm } from '../lib/render.mjs';
import { writePngRgb } from '../lib/png.mjs';
import { judgeEdit } from '../lib/exp12-edit.mjs';
import { judgeStatus } from './exp15-width-change.mjs';

export const SEED = 20261206, PER_BAND = 6, DPI = 600;
export const BANDS = [['b1', 0.1, 0.13], ['b2', 0.13, 0.25], ['b3', 0.25, 0.5], ['b4', 0.5, 1], ['b5', 1, Infinity]];
const dir = join(OUT_DIR, 'exp23');
const PUBLIC = join(ROOT, 'samples/public');
export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function shuffle(xs, r) { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// 쪽 하나만 남긴 PDF(편집한 내용이 있으면 그 쪽에 쓰고)
async function onePage(src, pageIndex, parsed, out) {
  const doc = await loadPdf(src);
  if (parsed) writePageContent(doc.getPage(pageIndex), serializeContent(parsed));
  for (let i = doc.getPageCount() - 1; i >= 0; i--) if (i !== pageIndex) doc.removePage(i);
  await savePdf(doc, out);
}
function cropOf(pdf, box, tmp) {
  const s = DPI / 72;
  const ppm = renderPage(pdf, 1, tmp, { dpi: DPI, crop: box.map((v) => Math.round(v * s)) });
  return readPpm(ppm);
}

async function main() {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'blind'), { recursive: true }); mkdirSync(join(dir, 'pdf'), { recursive: true }); mkdirSync(join(dir, 'sheets'), { recursive: true });
  const words = JSON.parse(readFileSync(join(OUT_DIR, 'exp21/words-new.json'), 'utf8'));
  const pool = new Map();
  for (const engine of ['r1', 'r2']) {
    const R = JSON.parse(readFileSync(join(OUT_DIR, `exp21/a3p-${engine}-new.json`), 'utf8'));
    R.forEach((x, k) => {
      if (x.outcome !== 'edited' || x.flagged || !(x.maxPt > 0.1)) return;
      const id = `${x.file}|${x.page}|${words[k].key}`;
      if (!pool.has(id)) pool.set(id, { engine, k, ...x, word: words[k] });
    });
  }
  const r = rng(SEED);
  const picked = [];
  for (const [b, lo, hi] of BANDS) {
    const xs = [...pool.values()].filter((x) => x.maxPt > lo && x.maxPt <= hi).sort((p, q) => (p.file + p.k).localeCompare(q.file + q.k));
    picked.push(...shuffle(xs, r).slice(0, PER_BAND).map((x) => ({ ...x, band: b })));
  }
  const order = shuffle(picked.map((_, i) => i), r);
  const key = [], judge = [];
  const mods = { r1: await import(join(process.env.R1_ROOT, 'lib/width-retype.mjs')), r2: await import('../lib/width-retype.mjs') };
  for (let n = 0; n < order.length; n++) {
    const x = picked[order[n]];
    const name = `pair-${String(n + 1).padStart(2, '0')}`;
    const src = join(PUBLIC, x.file);
    const doc = await loadPdf(src); const page = doc.getPage(x.page - 1);
    const G = flatGlyphs(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page)));
    const byKey = new Map(G.map((g) => [`${g.ri}:${g.gi}`, g]));
    const w = { glyphs: x.word.key.split(',').map((k) => byKey.get(k)), followers: x.word.followers.map((k) => byKey.get(k)) };
    const res = mods[x.engine].retypeOne(page, w, x.engine === 'r1' ? { spacing: 'inherit', agg: 'median' } : { spacing: 'v2' });
    const orig = join(dir, 'pdf', `${name}-orig.pdf`), edit = join(dir, 'pdf', `${name}-edit.pdf`);
    await onePage(src, x.page - 1, null, orig);
    await onePage(src, x.page - 1, res.parsed, edit);
    const g0 = w.glyphs[0], em = res.size ?? 10, H = page.getHeight();
    const box = [Math.max(0, g0.o[0] - 40), H - (g0.o[1] + 1.8 * em), 300, 3 * em];
    const A0 = cropOf(orig, box, join(dir, 'tmpA')), B0 = cropOf(edit, box, join(dir, 'tmpB'));
    const origTop = r() < 0.5;
    const [top, bot] = origTop ? [A0, B0] : [B0, A0];
    const gap = 40, W = Math.max(top.w, bot.w), Ht = top.h + gap + bot.h;
    const rgb = Buffer.alloc(W * Ht * 3, 255);
    const blit = (img, y0) => { for (let y = 0; y < img.h; y++) img.data.copy(rgb, ((y0 + y) * W) * 3, y * img.w * 3, (y + 1) * img.w * 3); };
    blit(top, 0); blit(bot, top.h + gap);
    for (let y = top.h + gap / 2 - 2; y < top.h + gap / 2 + 2; y++) for (let xx = 0; xx < W; xx++) rgb.fill(180, (y * W + xx) * 3, (y * W + xx) * 3 + 3);
    writePngRgb(join(dir, 'blind', `${name}.png`), W, Ht, rgb);
    key.push({ pair: name, original: origTop ? 'A(위)' : 'B(아래)', band: x.band, engine: x.engine, family: x.family, file: x.file, page: x.page, word: x.text, maxPt: x.maxPt, maxWordPt: x.maxWordPt, maxFolPt: x.maxFolPt });
    // 판정기
    const lineText = G.filter((g) => Math.abs(g.o[1] - g0.o[1]) <= 0.5 && g.text.trim()).sort((a, b) => a.o[0] - b.o[0]).map((g) => g.text).join('');
    let j;
    try {
      const jj = await judgeEdit(name, edit, orig, join(dir, 'sheets'), lineText);
      j = judgeStatus(name, { pos: jj.pos, cells: Object.fromEntries(Object.entries(jj.cells).map(([en, c]) => [en, { verdict: c.verdict, spanLimits: c.spanLimits, positionSuspect: c.positionSuspect }])) });
    } catch (e) { j = { status: 'ERROR', detail: String(e.message ?? e).slice(0, 160) }; }
    judge.push({ pair: name, band: x.band, maxPt: x.maxPt, status: j.status, detail: j.detail });
    console.log(`${name} ${x.band} ${x.maxPt.toFixed(3)}pt: 판정기 ${j.status} ${j.detail ?? ''}`);
  }
  rmSync(join(dir, 'tmpA.ppm'), { force: true }); rmSync(join(dir, 'tmpB.ppm'), { force: true });
  writeFileSync(join(dir, 'key.json'), JSON.stringify(key, null, 1));
  writeFileSync(join(dir, 'judge.json'), JSON.stringify(judge, null, 1));
  const by = {}; for (const j of judge) { const t = (by[j.band] ??= {}); const v = (j.detail ?? '').match(/(NOT_VISIBLE|VISIBLE|UNDECIDED|ERROR)/g)?.slice(0, 3).join(',') ?? j.status; t[v] = (t[v] ?? 0) + 1; }
  for (const [b] of BANDS) console.log(`${b}: ${JSON.stringify(by[b] ?? {})}`);
}
if (import.meta.url === `file://${process.argv[1]}`) await main();
