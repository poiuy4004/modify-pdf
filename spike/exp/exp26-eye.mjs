// Task 6 수정 3차 4 · 수정 4차 1: 사람 눈 확인 묶음(spike/out/exp26/eye-check/). exp26-retype3.mjs eye 가 부른다.
// 표본(측정 전 고정):
//   - 오차 쌍: r3 엔진 결과(A3″ 먼저, 모자라면 A3′)에서 편집됨·상태 바뀐 글자 0(넓힌 지표)인 낱말을 오차(maxPt: 낱말·뒤 글자 원점 최대)
//     띠 b1 0.10~0.13 / b2 0.13~0.25 / b3 0.25~0.5 / b4 0.5~1 / b5 >1pt 로 나눠 띠마다 시드 SEED 로 섞어 있는 만큼 최대 6.
//     표시(spacing-uncertain) 여부는 보지 않는다(보이는지가 질문이므로). 다시 친 결과의 maxPt 가 그 띠를 벗어나면 쓰지 않는다.
//   - 대조 "원본 대 원본"(차이 없음) 4쌍: r3 로 쓸 수 있음(원점 ≤ 0.01pt)인 낱말의 줄, 두 그림 모두 원본.
//   - 대조 "1pt 강제 이동" 4쌍: 같은 조건의 낱말을 r3 로 다시 치면서 뒤 글자를 1pt 더 민다(opts.extraD = 1). 실제 이동이 0.9~1.1pt 인
//     것만 쓴다.
// 수정 4차 — 줄 하나에 쌍 하나(정답 새는 것 막기):
//   두 쌍이 같은 줄을 보이면 양쪽에 다 나오는 띠가 원본이라는 것이 드러난다(수정 3차 묶음의 pair-09/13, 30/36).
//   그래서 띠 b1→b5, same, shift1 순서로 고르면서, 이미 고른 쌍과 같은 문서·쪽에서 ① 기준선이 0.5pt 안이거나(가로 위치와 무관하게
//   같은 줄로 본다) ② 자르기 상자가 겹치는 후보는 건너뛰고 그 띠의 다음 후보로 채운다. 끝에서 다시 확인하고(assertBundle),
//   어긋나면 묶음을 지우고 실패로 끝낸다. 띠 정의·띠마다 개수·시드는 수정 3차 그대로다.
// 그림: 원본 쪽과 편집 쪽을 한 쪽짜리 PDF 로 떼어 poppler 로 같은 상자를 300dpi·144dpi 두 벌로 잘라 위(A)·아래(B)로 붙인다.
//   상자(수정 4차): 가로는 편집 낱말이 든 줄 토막(같은 기준선 ±0.5pt·가로쓰기 글자 중 틈이 3em 미만이고, 1em 이상이면 위·아래
//   2.5em 안 다른 줄 글자가 그 틈에 걸쳐 있어 단 사이 여백이 아닌 것으로 이어진 것) 전체 ± (4pt +
//   이 쌍의 최대 이동 maxPt) — 편집 쪽 글자가 밀려도 잘리지 않게. 세로는 기준선 −0.28em ~ +1.0em 에서 시작해, 가로로 겹치는 위·아래
//   줄의 글자 범위(같은 비율)와 겹치면 그 줄 쪽으로 잘라 낸다. 단 이 줄의 몸통(−0.12em ~ +0.85em)은 자르지 않는다.
//   em = 실제 글자 크기 = Tf × 글자 행렬·CTM 의 세로 배율, 줄 토막의 최댓값. 상자는 원본 쪽에서 한 번 구해 두 그림에 같이 쓴다.
//   쪽 좌표 → 보이는 쪽 좌표는 pageView(CropBox·회전 반영).
//   어느 쪽이 원본인지·쌍의 순서는 같은 시드로 섞는다. 정답은 묶음 밖(spike/out/exp26/answer-key/answer-key.json)에만 둔다.
//   판정 도구는 돌리지 않는다(한컴 쪽 CTM 을 받지 않아 대부분 ERROR — 수정 2차 exp23).
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { loadPdf, readPageContent, savePdf, writePageContent } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns, pageView } from '../lib/text-run.mjs';
import { flatGlyphs } from '../lib/edit-width.mjs';
import { renderPage, readPpm } from '../lib/render.mjs';
import { writePngRgb } from '../lib/png.mjs';
import { rng, shuffle } from './exp23-visibility.mjs';
import { dir, PUBLIC, wordsOf, engineModule, retypeRow } from './exp26-retype3.mjs';

export const SEED = 20261207, PER_BAND = 6, N_SAME = 4, N_SHIFT = 4, DPIS = [300, 144];
export const BANDS = [['b1', 0.1, 0.13], ['b2', 0.13, 0.25], ['b3', 0.25, 0.5], ['b4', 0.5, 1], ['b5', 1, Infinity]];
// 상자 비율(em 단위)과 줄 판정 문턱(pt)
const ASC = 1.0, DESC = 0.28, CORE_ASC = 0.85, CORE_DESC = 0.12, SEG_GAP_EM = 3, GUTTER_EM = 1, GUTTER_V_EM = 2.5, PAD_PT = 4, SAME_LINE_PT = 0.5;
let eyeDir, tmpDir; // exp26-retype3.mjs 와 서로 가져오므로 dir 은 buildEyeBundle 안에서 읽는다

async function onePage(src, pageIndex, parsed, out) {
  const doc = await loadPdf(src);
  if (parsed) writePageContent(doc.getPage(pageIndex), serializeContent(parsed));
  for (let i = doc.getPageCount() - 1; i >= 0; i--) if (i !== pageIndex) doc.removePage(i);
  await savePdf(doc, out);
}

const emOf = (g) => {
  const m = g.run.textMatrix, c = g.run.ctm;
  return Math.abs(g.run.size) * Math.hypot(m[2] * c[0] + m[3] * c[2], m[2] * c[1] + m[3] * c[3]); // 글자 행렬 × CTM 의 세로 축 길이
};
const horiz = (g) => g.run.direction[0] > 0.999;

// 편집 낱말이 든 줄 토막: 같은 기준선의 가로쓰기 글자를 x 순으로 놓고 낱말에서 양쪽으로 넓히다가, 틈이 3em 이상이거나
// 1em 이상이면서 위·아래 2.5em 안의 다른 줄 글자가 그 틈에 하나도 없으면(단 사이 여백) 멈춘다.
function segmentOf(G, wordGlyphs) {
  const base = wordGlyphs[0].o[1], em = Math.max(...wordGlyphs.map(emOf));
  const L = G.filter((g) => horiz(g) && Math.abs(g.o[1] - base) <= SAME_LINE_PT).sort((a, b) => a.o[0] - b.o[0] || a.k - b.k);
  const near = G.filter((g) => horiz(g) && Math.abs(g.o[1] - base) > SAME_LINE_PT && Math.abs(g.o[1] - base) <= GUTTER_V_EM * em);
  const inWord = new Set(wordGlyphs.map((g) => g.k));
  let i0 = L.findIndex((g) => inWord.has(g.k)), i1 = L.length - 1 - [...L].reverse().findIndex((g) => inWord.has(g.k));
  const breaks = (a, b) => {
    const x0 = a.o[0] + a.adv, x1 = b.o[0], w = x1 - x0;
    if (w >= SEG_GAP_EM * em) return true;
    return w >= GUTTER_EM * em && !near.some((g) => g.o[0] < x1 && g.o[0] + g.adv > x0);
  };
  while (i0 > 0 && !breaks(L[i0 - 1], L[i0])) i0--;
  while (i1 < L.length - 1 && !breaks(L[i1], L[i1 + 1])) i1++;
  return L.slice(i0, i1 + 1);
}

// 줄 상자(보이는 쪽 좌표 pt, 왼쪽 위 원점): { base, em, box: [x, top, w, h], lineText }. 가로쓰기가 아니면 null.
function lineGeom(page, w, maxPt) {
  const G = flatGlyphs(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page)));
  const byKey = new Map(G.map((g) => [`${g.ri}:${g.gi}`, g]));
  const word = w.key.split(',').map((k) => byKey.get(k));
  if (word.some((g) => !g) || !word.every(horiz)) return null;
  const seg = segmentOf(G, word);
  const base = word[0].o[1], em = Math.max(...seg.map(emOf));
  const pad = PAD_PT + Math.max(0, maxPt);
  const x0 = Math.min(...seg.map((g) => g.o[0])) - pad, x1 = Math.max(...seg.map((g) => g.o[0] + g.adv)) + pad;
  let lo = base - DESC * em, hi = base + ASC * em;
  const inSeg = new Set(seg.map((g) => g.k));
  for (const g of G) {
    if (inSeg.has(g.k) || !horiz(g) || Math.abs(g.o[1] - base) <= SAME_LINE_PT) continue;
    if (g.o[0] >= x1 || g.o[0] + g.adv <= x0) continue; // 가로로 겹치지 않음
    const e = emOf(g);
    if (g.o[1] > base) hi = Math.min(hi, Math.max(base + CORE_ASC * em, g.o[1] - DESC * e)); // 위 줄의 아래 끝까지
    else lo = Math.max(lo, Math.min(base - CORE_DESC * em, g.o[1] + ASC * e)); // 아래 줄의 위 끝까지
  }
  const v = pageView(page);
  const pts = [[x0, lo], [x1, hi], [x0, hi], [x1, lo]].map(v.toView);
  const vx0 = Math.max(0, Math.min(...pts.map((p) => p[0]))), vx1 = Math.min(v.width, Math.max(...pts.map((p) => p[0])));
  const vy0 = Math.max(0, Math.min(...pts.map((p) => p[1]))), vy1 = Math.min(v.height, Math.max(...pts.map((p) => p[1])));
  return { base, em, box: [vx0, vy0, vx1 - vx0, vy1 - vy0], lineText: seg.map((g) => g.text).join('') };
}

// 후보 하나를 준비(다시 치기·조건 확인·상자). 쓸 수 없으면 null.
async function prepare(x, mod) {
  const doc = await loadPdf(join(PUBLIC, x.file)); const page = doc.getPage(x.page - 1);
  let parsed = null, measured = 0;
  if (x.kind !== 'same') {
    const out = retypeRow(mod, 'r3', page, x.word, x.kind === 'shift1' ? { extraD: 1 } : undefined);
    const r = out.row;
    if (r.outcome !== 'edited' || r.stateChanged || r.textChanged || r.sameCount === false) return null;
    if (x.kind === 'shift1' && !(r.maxFolPt > 0.9 && r.maxFolPt < 1.1)) return null;
    const band = BANDS.find(([b]) => b === x.kind);
    if (band && !(r.maxPt > band[1] && r.maxPt <= band[2])) return null; // 다시 친 결과가 띠를 벗어남
    parsed = out.parsed; measured = r.maxPt;
  }
  const geom = lineGeom(page, x.word, measured);
  if (!geom || geom.box[2] <= 0 || geom.box[3] <= 0) return null;
  return { ...x, parsed, measured, ...geom };
}

// 두 쌍이 같은 줄을 보이는가(같은 문서·쪽에서 기준선 0.5pt 안, 또는 자르기 상자가 겹침)
const intersects = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
export const sameLine = (p, q) => p.file === q.file && p.page === q.page && (Math.abs(p.base - q.base) <= SAME_LINE_PT || intersects(p.box, q.box));

// 후보 고르기: 오차 띠 후보와 대조 후보(정확히 맞은 낱말). 섞는 순서는 수정 3차와 같다.
function pickPool(r) {
  const pool = [], exact = [], seen = new Set();
  for (const set of ['third', 'new']) {
    const words = wordsOf(set);
    let R; try { R = JSON.parse(readFileSync(join(dir, `a3pp-r3-${set}.json`), 'utf8')); } catch { continue; }
    R.forEach((x, k) => {
      const id = `${x.file}|${x.page}|${words[k].key}`;
      if (seen.has(id) || x.outcome !== 'edited' || x.stateChanged || x.textChanged || x.sameCount === false) return;
      seen.add(id);
      const it = { ...x, set, k, word: words[k] };
      if (x.maxPt > 0.1) pool.push(it); else if (x.maxPt <= 0.01 && words[k].followers.length) exact.push(it);
    });
  }
  const bands = BANDS.map(([b, lo, hi]) => {
    const xs = pool.filter((x) => x.maxPt > lo && x.maxPt <= hi).sort((p, q) => `${p.set}${p.file}${p.k}`.localeCompare(`${q.set}${q.file}${q.k}`));
    return { kind: b, want: PER_BAND, list: [...shuffle(xs.filter((x) => x.set === 'third'), r), ...shuffle(xs.filter((x) => x.set !== 'third'), r)] };
  });
  const ex = shuffle(exact.sort((p, q) => `${p.set}${p.file}${p.k}`.localeCompare(`${q.set}${q.file}${q.k}`)), r);
  return { bands, exact: ex };
}

// 목록 앞에서부터 준비해 want 개를 채운다. 이미 고른 쌍과 같은 줄이면 건너뛴다.
async function take(list, kind, want, used, mod, start = 0) {
  const st = { kind, want, candidates: list.length - start, tried: 0, unusable: 0, sameLineSkipped: 0, taken: 0 };
  let i = start;
  for (; i < list.length && st.taken < want; i++) {
    st.tried++;
    const p = await prepare({ ...list[i], kind }, mod);
    if (!p) { st.unusable++; continue; }
    if (used.some((u) => sameLine(u, p))) { st.sameLineSkipped++; continue; }
    used.push(p); st.taken++;
  }
  return { st, next: i };
}

const stripHash = (img) => createHash('sha256').update(`${img.w}x${img.h}:`).update(img.data).digest('hex');
function crop(pdf, box, dpi, tmp) {
  const s = dpi / 72;
  return readPpm(renderPage(pdf, 1, tmp, { dpi, crop: box.map((v) => Math.round(v * s)) }));
}
function stack(top, bot, out) {
  const gap = 24, W = Math.max(top.w, bot.w), Ht = top.h + gap + bot.h;
  const rgb = Buffer.alloc(W * Ht * 3, 255);
  const blit = (img, y0) => { for (let y = 0; y < img.h; y++) img.data.copy(rgb, (y0 + y) * W * 3, y * img.w * 3, (y + 1) * img.w * 3); };
  blit(top, 0); blit(bot, top.h + gap);
  for (let y = top.h + gap / 2 - 1; y < top.h + gap / 2 + 1; y++) rgb.fill(170, y * W * 3, (y + 1) * W * 3);
  writePngRgb(out, W, Ht, rgb);
}

// 한 쌍을 그린다. strips: 검사용(원본·편집 띠의 크기와 해시, 그림 파일 해시)
async function renderPair(n, p, r) {
  const name = `pair-${String(n).padStart(2, '0')}`;
  const src = join(PUBLIC, p.file);
  const orig = join(tmpDir, `${name}-orig.pdf`), edit = join(tmpDir, `${name}-edit.pdf`);
  await onePage(src, p.page - 1, null, orig);
  await onePage(src, p.page - 1, p.parsed, edit);
  const origTop = r() < 0.5;
  const strips = [];
  for (const dpi of DPIS) {
    const A = crop(orig, p.box, dpi, join(tmpDir, 'a')), B = crop(edit, p.box, dpi, join(tmpDir, 'b'));
    const [top, bot] = origTop ? [A, B] : [B, A];
    const png = join(eyeDir, `${name}-${dpi}dpi.png`);
    stack(top, bot, png);
    strips.push({ dpi, orig: { w: A.w, h: A.h, hash: stripHash(A) }, edit: { w: B.w, h: B.h, hash: stripHash(B) }, png: createHash('sha256').update(readFileSync(png)).digest('hex') });
  }
  const identical = Object.fromEntries(strips.map((s) => [`${s.dpi}dpi`, s.orig.hash === s.edit.hash]));
  const key = {
    pair: name, kind: p.kind, original: p.kind === 'same' ? '둘 다 원본' : origTop ? 'A(위)' : 'B(아래)', file: p.file, page: p.page, word: p.text,
    line: p.lineText, set: p.set, maxPt: p.kind === 'same' ? 0 : p.measured, emPt: +p.em.toFixed(2), baselinePt: +p.base.toFixed(2),
    box: p.box.map((v) => +v.toFixed(2)), pixelIdentical: identical,
  };
  return { key, strips };
}

// 묶음 검사: 줄 하나에 쌍 하나, 쌍 사이에 같은 띠 그림 없음(같은 쌍 안의 same 대조만 예외), 두 띠 같은 크기.
export function assertBundle(prepared, rendered) {
  const errs = [];
  for (let i = 0; i < prepared.length; i++) for (let j = i + 1; j < prepared.length; j++) {
    if (sameLine(prepared[i], prepared[j])) errs.push(`같은 줄: ${rendered[i].key.pair} · ${rendered[j].key.pair} (${prepared[i].file} p${prepared[i].page})`);
  }
  const owner = new Map(); // 해시 → 쌍
  const claim = (h, pair, what) => { const o = owner.get(h); if (o && o !== pair) errs.push(`같은 그림: ${o} · ${pair} (${what})`); else owner.set(h, pair); };
  for (const { key, strips } of rendered) for (const s of strips) {
    if (s.orig.w !== s.edit.w || s.orig.h !== s.edit.h) errs.push(`${key.pair} ${s.dpi}dpi: 두 띠 크기가 다름 ${s.orig.w}x${s.orig.h} / ${s.edit.w}x${s.edit.h}`);
    if (key.kind === 'same' && s.orig.hash !== s.edit.hash) errs.push(`${key.pair} ${s.dpi}dpi: same 대조인데 두 띠가 다름`);
    claim(s.orig.hash, key.pair, `${s.dpi}dpi 원본 띠`);
    claim(s.edit.hash, key.pair, `${s.dpi}dpi 편집 띠`);
    claim(`png:${s.png}`, key.pair, `${s.dpi}dpi 그림 파일`);
  }
  return errs;
}

export async function buildEyeBundle() {
  eyeDir = join(dir, 'eye-check'); tmpDir = join(eyeDir, '.tmp');
  const keyDir = join(dir, 'answer-key');
  rmSync(eyeDir, { recursive: true, force: true }); rmSync(keyDir, { recursive: true, force: true });
  mkdirSync(tmpDir, { recursive: true }); mkdirSync(keyDir, { recursive: true });
  const r = rng(SEED);
  const { bands, exact } = pickPool(r);
  const mod = await engineModule('r3');
  const used = [], stats = [];
  for (const b of bands) stats.push((await take(b.list, b.kind, b.want, used, mod)).st);
  const s1 = await take(exact, 'same', N_SAME, used, mod);
  stats.push(s1.st, (await take(exact, 'shift1', N_SHIFT, used, mod, s1.next)).st);
  const order = shuffle(used, r);
  const rendered = [];
  for (let n = 0; n < order.length; n++) { rendered.push(await renderPair(n + 1, order[n], r)); console.log(`${rendered[n].key.pair} 만듦`); }
  rmSync(tmpDir, { recursive: true, force: true });
  printStats(stats);
  const errs = assertBundle(order, rendered);
  if (errs.length) {
    rmSync(eyeDir, { recursive: true, force: true }); rmSync(keyDir, { recursive: true, force: true });
    throw new Error(`묶음 검사 실패 ${errs.length}건 — 묶음을 지움:\n${errs.join('\n')}`);
  }
  console.log(`묶음 검사 통과: 같은 줄 쌍 0, 쌍 사이 같은 띠·그림 0, same 대조 ${rendered.filter((x) => x.key.kind === 'same').length}쌍 두 띠 같음, 모든 쌍 두 띠 같은 크기`);
  const key = rendered.map((x) => x.key);
  writeFileSync(join(keyDir, 'answer-key.json'), JSON.stringify(key, null, 1));
  writeFileSync(join(eyeDir, 'answers.md'), ['# 답안 (정답과 맞춰 보기 전에 채우세요)', '', '| 쌍 | A·B 가 다른가 (같음 / 다름 / 300 에서만 다름 / 모르겠음) | 다르면 어느 쪽이 원본 같은가 (A / B / 모르겠음) | 어디가 (낱말·위치) | 확신 (높음 / 중간 / 낮음) |', '|---|---|---|---|---|', ...key.map((k) => `| ${k.pair} | | | | |`), ''].join('\n'));
  writeFileSync(join(eyeDir, 'README.md'), readme(key.length));
  const edits = key.filter((k) => k.kind !== 'same');
  for (const dpi of DPIS) console.log(`${dpi}dpi 에서 원본·편집 띠가 화소까지 같은 편집 쌍: ${edits.filter((k) => k.pixelIdentical[`${dpi}dpi`]).map((k) => `${k.pair}(${k.kind})`).join(' ') || '없음'}`);
}

function printStats(stats) {
  const kinds = stats.map((s) => `${s.kind} ${s.taken}/${s.want}`).join(' · ');
  console.log(`쌍 ${stats.reduce((a, s) => a + s.taken, 0)}개: ${kinds}`);
  for (const s of stats) {
    const note = s.taken < s.want ? ' ← 목표보다 적음(후보 부족)' : '';
    console.log(`  ${s.kind}: 후보 ${s.candidates} · 시도 ${s.tried} · 못 씀 ${s.unusable} · 같은 줄이라 건너뜀 ${s.sameLineSkipped} · 고름 ${s.taken}/${s.want}${note}`);
  }
}

function readme(n) {
  return `# 눈 확인 묶음 — 프로그램이 고쳐 쓴 줄을 사람이 알아챌 수 있는가

## 무엇인가
문서(PDF)의 한 줄을 잘라 위(A)와 아래(B)로 붙인 그림이 ${n}쌍 있습니다.
- 대부분의 쌍은 한쪽이 원본이고, 다른 쪽은 프로그램이 그 줄의 낱말 하나를 지우고 다시 쓴 결과입니다.
  다시 쓴 쪽은 글자 위치가 아주 조금(사람 머리카락 굵기의 몇 분의 일 ~ 글자 반 칸 정도) 어긋나 있을 수 있습니다.
- 어느 쪽이 원본인지는 쌍마다 섞여 있습니다. 어느 낱말을 고쳤는지도 표시하지 않았습니다.
- 몇 쌍은 확인용으로 일부러 넣었습니다: 위아래가 완전히 같은 쌍도 있고, 일부러 눈에 띄게 어긋나게 한 쌍도 있습니다.
- 한 줄은 한 쌍에만 나옵니다. 다른 쌍과 견주어 보아도 답을 알 수 없게 만들었습니다.

## 어떻게 보나
- 쌍마다 그림이 두 장입니다.
  - \`pair-NN-144dpi.png\`: 보통 화면에서 문서를 100% 로 볼 때와 비슷한 크기
  - \`pair-NN-300dpi.png\`: 확대한 크기
- **먼저 144dpi 그림을 100%(실제 크기)로 봅니다.** 창 크기에 맞춰 줄이지 마세요. 그다음 300dpi 그림을 100% 로 봅니다.
- 가운데 회색 선 위가 A, 아래가 B 입니다. 두 그림은 문서의 같은 자리를 같은 크기로 잘랐습니다.
- 한 쌍에 1분 안팎이면 충분합니다. 자를 대거나 점을 세지 말고, 문서를 읽는 사람이 알아챌지를 기준으로 봅니다.
- 위·아래 가장자리에 이웃 줄 글자가 조금 걸려 보일 수 있습니다. 가운데 줄만 보면 됩니다.

## 무엇을 적나 (\`answers.md\` 표, 쌍마다 한 줄)
1. A 와 B 가 다르게 보이는가: 같음 / 다름 / 300 에서만 다름 / 모르겠음
2. 다르면, 어느 쪽이 원본(글자가 고르게 놓인 쪽)으로 보이는가: A / B / 모르겠음
3. 어디가 다른가: 낱말이나 대략의 위치 (예: "둘째 낱말 뒤 간격")
4. 확신: 높음 / 중간 / 낮음

표는 아무 편집기(메모장 등)로 열어 칸을 채우면 됩니다. 다 적으면 \`answers.md\` 를 돌려주세요.

## 정답은 어디에 있나
정답 파일은 **이 폴더에 들어 있지 않습니다.** 이 폴더 바깥, 같은 위치의 \`answer-key\` 폴더(\`../answer-key/answer-key.json\`)에 따로 있습니다.
**답을 모두 적고 돌려준 뒤에만** 정답과 맞춰 봅니다. 먼저 보면 이 확인은 쓸모가 없어집니다.
(참고: 정답 파일의 \`kind\` 는 어긋난 정도의 구간 — b1 약 0.1pt, b2 0.13~0.25pt, b3 0.25~0.5pt, b4 0.5~1pt, b5 1pt 초과,
same 위아래 같음, shift1 일부러 1pt 민 것 — 이고, \`maxPt\` 는 가장 크게 움직인 글자의 거리입니다. 1pt 는 약 0.35mm 입니다.)
`;
}
