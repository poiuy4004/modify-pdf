// Task 6 수정 2차 3 확인: 새 표본(A3′ r2)에서 줄 둘레 규칙(decoration·annotation·overflow·line-ambiguous)으로 거절된 낱말을 눈으로 가른다.
// 실행: node spike/exp/exp25-refusals.mjs <render|rate>
// 표본(측정 전 고정): 위 네 코드로 거절된 낱말 전부에서 시드 20261206 으로 섞어 40개(40개 이하면 전부).
//   span-not-contiguous·glyph-missing 은 줄 둘레 규칙이 아니어서 뺀다.
// 그림: 600dpi, 낱말 시작 −80pt ~ +240pt, 기준선 −1.6em ~ +2.0em. 낱말 위(그림 맨 위 띠)에 빨간 눈금으로 낱말 시작·끝을 표시.
// 눈 분류(eye-refusals.json: [{ id, eye: 'true'|'false'|'unclear', note }]) 정의:
//   true  = 거절 사유가 그림에서 확인됨(decoration: 편집 범위(낱말~구획 끝)에 닿는 밑줄·취소선·형광이 실제로 있음, annotation: 링크 등
//           주석이 걸린 글(파란 글·밑줄 링크 등)이 같은 줄에 있음 — 그림에 안 보이는 주석이면 unclear, overflow: 민 글이 넘을 괘선·옆 칸 글이
//           실제로 붙어 있음, line-ambiguous: 낱말 줄 오른쪽에 기준선이 다른 글자(첨자·옆 칸 줄)가 실제로 이어져 있음),
//   false = 그 사유가 그림에 없거나 다른 것(상자 테두리·표 괘선을 밑줄로, 다음 줄 링크 등)을 잡음, unclear = 가를 수 없음.
// 헛거절률 = false / (true + false). 기대(측정 전): decoration·annotation 헛거절이 남아 15~30%.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { flatGlyphs, scaleOf } from '../lib/edit-width.mjs';
import { renderPage, readPpm } from '../lib/render.mjs';
import { writePngRgb } from '../lib/png.mjs';
import { rng, shuffle } from './exp23-visibility.mjs';

export const SEED = 20261206, N = 40, DPI = 600, CODES = ['decoration', 'annotation', 'overflow', 'line-ambiguous'];
const dir = join(OUT_DIR, 'exp25');
const PUBLIC = join(ROOT, 'samples/public');

async function render() {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, 'img'), { recursive: true });
  const words = JSON.parse(readFileSync(join(OUT_DIR, 'exp21/words-new.json'), 'utf8'));
  const R = JSON.parse(readFileSync(join(OUT_DIR, 'exp21/a3p-r2-new.json'), 'utf8'));
  const all = R.map((x, k) => ({ ...x, k })).filter((x) => x.outcome === 'refused' && CODES.includes(x.code)).sort((a, b) => a.k - b.k);
  const pick = shuffle(all, rng(SEED)).slice(0, N);
  const s = DPI / 72, list = [];
  for (let i = 0; i < pick.length; i++) {
    const x = pick[i], w = words[x.k], id = `ref-${String(i + 1).padStart(2, '0')}`;
    const doc = await loadPdf(join(PUBLIC, x.file)); const page = doc.getPage(x.page - 1);
    const G = flatGlyphs(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page)));
    const byKey = new Map(G.map((g) => [`${g.ri}:${g.gi}`, g]));
    const gs = w.key.split(',').map((k) => byKey.get(k));
    const g0 = gs[0], gl = gs.at(-1), em = g0.run.size * scaleOf(g0.run), H = page.getHeight();
    const box = [Math.max(0, g0.o[0] - 80), Math.max(0, H - (g0.o[1] + 2.0 * em)), 320, 3.6 * em];
    const img = readPpm(renderPage(join(PUBLIC, x.file), x.page, join(dir, 'tmp'), { dpi: DPI, crop: box.map((v) => Math.round(v * s)) }));
    const rgb = Buffer.from(img.data);
    for (const xp of [g0.o[0], gl.o[0] + gl.adv]) { const px = Math.round((xp - box[0]) * s); for (let yy = 0; yy < 40; yy++) for (let dx = -3; dx <= 3; dx++) { const o = (yy * img.w + px + dx) * 3; if (px + dx >= 0 && px + dx < img.w) { rgb[o] = 230; rgb[o + 1] = 0; rgb[o + 2] = 0; } } }
    writePngRgb(join(dir, 'img', `${id}.png`), img.w, img.h, rgb);
    list.push({ id, family: x.family, file: x.file, page: x.page, word: x.text, code: x.code, detail: x.detail });
  }
  rmSync(join(dir, 'tmp.ppm'), { force: true });
  writeFileSync(join(dir, 'list.json'), JSON.stringify(list, null, 1));
  console.log(`줄 둘레 거절 ${all.length}개 중 ${pick.length}개 그림 저장`);
}
function rate() {
  const list = JSON.parse(readFileSync(join(dir, 'list.json'), 'utf8'));
  const eye = new Map(JSON.parse(readFileSync(join(dir, 'eye-refusals.json'), 'utf8')).map((x) => [x.id, x]));
  const by = {};
  for (const x of list) { const e = eye.get(x.id)?.eye ?? 'missing'; const t = (by[x.code] ??= {}); t[e] = (t[e] ?? 0) + 1; const a = (by['전체'] ??= {}); a[e] = (a[e] ?? 0) + 1; }
  for (const [c, t] of Object.entries(by)) console.log(`${c.padEnd(15)} ${JSON.stringify(t)} 헛거절률 ${((100 * (t.false ?? 0)) / ((t.true ?? 0) + (t.false ?? 0) || 1)).toFixed(1)}%`);
  for (const x of list) { const e = eye.get(x.id); if (e?.eye !== 'true') console.log(`  ${x.id} ${x.code} ${x.file} '${x.word}': ${e?.eye} — ${e?.note ?? ''}`); }
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const step = process.argv[2];
  if (step === 'render') await render(); else if (step === 'rate') rate(); else console.log('render | rate');
}
