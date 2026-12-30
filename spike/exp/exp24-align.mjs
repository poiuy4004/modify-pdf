// Task 6 수정 2차 6: 정렬 추정을 눈으로 확인. 실행: node spike/exp/exp24-align.mjs <dist|sample|compare>
//  dist    — A1 과 같은 쪽(targetPages)의 가로 구획(빈칸 아닌 글자 6개 이상) 전부에 inferAlignment 를 돌려 제작 프로그램별 줄 수 분포.
//  sample  — 한컴 구획 중 시드 20261206 으로 20개를 골라 200dpi 로 앞뒤 줄과 함께 잘라 lines/line-NN.png 로 낸다(왼쪽 빨간 막대가 대상 줄).
//            엔진 추정은 infer.json 에 따로 둔다(눈 분류 전에 보지 않음).
//  compare — 눈 분류(eye.json: [{ line, eye }], eye ∈ justify|left|right|center|unknown)와 infer.json 을 견준다.
// 눈 분류 정의(측정 전 고정): justify = 구획 끝이 같은 문단 앞뒤 줄의 끝과 맞고(칸 오른쪽 끝까지 참) 문단 마지막 줄이 아님,
//   left = 끝이 들쭉날쭉하거나 문단 마지막 줄(짧게 끝남)이고 시작이 앞뒤 줄과 맞음, center/right = 그 모양, unknown = 한 줄짜리 등 가를 수 없음.
// 기대(측정 전): 한컴 본문 줄의 다수(60% 이상)는 눈으로도 양쪽 정렬이고, 엔진이 justify 로 본 줄 중 문단 마지막 줄·표 칸 짧은 글은
//   눈으로는 left 라 엔진 추정과 어긋날 것이다(엔진 추정 justify 비율은 눈보다 높다).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { OUT_DIR, ROOT } from '../lib/targets.mjs';
import { loadPdf, readPageContent } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { flatGlyphs, isBlank, scaleOf } from '../lib/edit-width.mjs';
import { pageSegments, inferAlignment } from '../lib/edit-context.mjs';
import { renderPage, readPpm } from '../lib/render.mjs';
import { writePngRgb } from '../lib/png.mjs';
import { targetPages, FAMILIES } from './exp18-spacing.mjs';
import { rng, shuffle } from './exp23-visibility.mjs';

export const SEED = 20261206, N_EYE = 20, DPI = 200;
const dir = join(OUT_DIR, 'exp24');
const PUBLIC = join(ROOT, 'samples/public');
const fr = { dir: [1, 0], along: (p) => p[0], perp: (p) => p[1] };

async function allLines() {
  const out = [];
  for (const d of targetPages()) {
    let doc; try { doc = await loadPdf(join(PUBLIC, d.file)); } catch { continue; }
    for (const pg of d.pages) {
      const page = doc.getPage(pg - 1);
      const G = flatGlyphs(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page)));
      const H = G.filter((g) => Math.abs(g.run.direction[0] - 1) < 1e-3);
      for (const s of pageSegments(G, fr)) {
        const nb = s.glyphs.filter((g) => !isBlank(g.text));
        if (nb.length < 6) continue;
        const em = nb[0].run.size * scaleOf(nb[0].run);
        // 추정에는 빈칸 포함 줄을 넘긴다(엔진과 같게; 첫 실행은 빈칸 없는 구획을 넘겨 빈칸 간격 규칙이 돌지 않았음 — 보고서에 밝힘)
        out.push({ family: d.family, file: d.file, page: pg, y: nb[0].o[1], start: s.start, end: s.end, em, H: page.getHeight(), W: page.getWidth(), infer: inferAlignment(H, fr, H.filter((g) => Math.abs(g.o[1] - nb[0].o[1]) <= 0.5 && g.o[0] >= s.start - 1e-3 && g.o[0] <= s.end).sort((a, b) => a.o[0] - b.o[0]), em), text: nb.map((g) => g.text).join('').slice(0, 40) });
      }
    }
  }
  return out;
}

async function dist() {
  const L = await allLines();
  for (const f of FAMILIES) {
    const xs = L.filter((x) => x.family === f); if (!xs.length) continue;
    const c = {}; for (const x of xs) c[x.infer] = (c[x.infer] ?? 0) + 1;
    console.log(`${f}: 줄 ${xs.length} | ${Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}(${((100 * v) / xs.length).toFixed(1)}%)`).join(' ')}`);
  }
}

async function sample() {
  mkdirSync(join(dir, 'lines'), { recursive: true });
  const L = (await allLines()).filter((x) => x.family === '한컴(한글)');
  const pick = shuffle(L, rng(SEED)).slice(0, N_EYE);
  const s = DPI / 72;
  pick.forEach((x, i) => {
    const name = `line-${String(i + 1).padStart(2, '0')}`;
    const x0 = Math.max(0, x.start - 60), x1 = Math.min(x.W, x.end + 120);
    const top = Math.max(0, x.H - (x.y + 4 * x.em)), h = 7.5 * x.em;
    const ppm = renderPage(join(PUBLIC, x.file), x.page, join(dir, 'tmp'), { dpi: DPI, crop: [x0, top, x1 - x0, h].map((v) => Math.round(v * s)) });
    const img = readPpm(ppm);
    const rgb = Buffer.from(img.data);
    const ly = Math.round((x.H - x.y - top) * s);
    for (let yy = Math.max(0, ly - Math.round(x.em * s)); yy < Math.min(img.h, ly + 4); yy++) for (let xx = 0; xx < 10; xx++) { const o = (yy * img.w + xx) * 3; rgb[o] = 230; rgb[o + 1] = 0; rgb[o + 2] = 0; }
    writePngRgb(join(dir, 'lines', `${name}.png`), img.w, img.h, rgb);
    x.line = name;
  });
  writeFileSync(join(dir, 'infer.json'), JSON.stringify(pick.map(({ line, file, page, y, infer, text }) => ({ line, file, page, y, infer, text })), null, 1));
  console.log(`${pick.length}줄 그림 저장`);
}

function compare() {
  const inf = JSON.parse(readFileSync(join(dir, 'infer.json'), 'utf8'));
  const eye = new Map(JSON.parse(readFileSync(join(dir, 'eye.json'), 'utf8')).map((x) => [x.line, x.eye]));
  let same = 0; const tab = {};
  for (const x of inf) { const e = eye.get(x.line); if (e === x.infer) same++; const k = `눈 ${e} / 엔진 ${x.infer}`; tab[k] = (tab[k] ?? 0) + 1; }
  console.log(`눈과 엔진 같음 ${same}/${inf.length}`);
  for (const [k, v] of Object.entries(tab).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${v}`);
  const ec = {}; for (const e of eye.values()) ec[e] = (ec[e] ?? 0) + 1;
  console.log(`눈 분류 분포: ${JSON.stringify(ec)}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const step = process.argv[2];
  if (step === 'dist') await dist(); else if (step === 'sample') await sample(); else if (step === 'compare') compare(); else console.log('dist | sample | compare');
}
