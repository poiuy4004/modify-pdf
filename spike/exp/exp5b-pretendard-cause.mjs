// exp5 의 Pretendard FAIL 두 건(ko-pretendard, ko-chrome-pretendard)의 원인 조사. 판정은 exp5 가 낸다.
// 가르는 것: (1) 새 글자 "해","지"의 윤곽이 정답과 같은가, (2) 위치·크기가 같은가(600dpi 경계 상자·무게중심),
// (3) 남는 화소 차이가 렌더러의 폰트 종류별 처리에서 오는가(poppler 옵션, 대조 실험, 해상도).
// 사용: node spike/exp/exp5b-pretendard-cause.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { join } from 'node:path';
import * as fontkit from '@cantoo/fontkit';
import { FIXTURES, FIXTURE_DIR, OUT_DIR, findFontFile } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf } from '../lib/pdf-io.mjs';
import { parseContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { findSpan, lineBand, diffOutsideBand, diffInsideBand } from '../lib/edit.mjs';
import { readPpm } from '../lib/render.mjs';
import { fontkitPath, placePath, type3Path, samplePath, compareOutlines } from '../lib/outline.mjs';

const IDS = ['ko-pretendard', 'ko-chrome-pretendard'];
const WORD = ['해', '지']; // 새 낱말 (원래 낱말은 "기간")
const dir = join(OUT_DIR, 'exp5b');
mkdirSync(dir, { recursive: true });
const EXP5 = new URL('./exp5-add-font.mjs', import.meta.url).pathname;

// ---------- 준비: exp5 결과물과 대조 실험 결과물을 만든다(종료 코드는 FAIL 이면 1 이므로 무시) ----------
for (const control of ['0', '1']) {
  try { execFileSync(process.execPath, [EXP5], { env: { ...process.env, EXP5_CONTROL: control }, stdio: 'ignore' }); } catch { /* FAIL 종료 코드 */ }
}

// ---------- 그림 읽기 ----------
function readPng(path) {
  const b = readFileSync(path);
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20), depth = b[24], ctype = b[25], interlace = b[28];
  if (depth !== 8 || interlace !== 0 || (ctype !== 2 && ctype !== 6)) throw new Error(`지원하지 않는 PNG 형식 depth=${depth} color=${ctype} interlace=${interlace}`);
  const bpp = ctype === 2 ? 3 : 4;
  const idat = [];
  for (let p = 8; p < b.length;) {
    const len = b.readUInt32BE(p);
    if (b.toString('latin1', p + 4, p + 8) === 'IDAT') idat.push(b.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= bpp ? out[y * stride + x - bpp] : 0;
      const up = y > 0 ? out[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp] : 0;
      let r;
      if (f === 0) r = v;
      else if (f === 1) r = v + a;
      else if (f === 2) r = v + up;
      else if (f === 3) r = v + ((a + up) >> 1);
      else {
        const pa = Math.abs(up - c), pb = Math.abs(a - c), pc = Math.abs(a + up - 2 * c);
        r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c);
      }
      out[y * stride + x] = r & 0xff;
    }
  }
  if (bpp === 3) return { w, h, data: out };
  const rgb = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) { rgb[i * 3] = out[i * 4]; rgb[i * 3 + 1] = out[i * 4 + 1]; rgb[i * 3 + 2] = out[i * 4 + 2]; }
  return { w, h, data: rgb };
}

let seq = 0;
// kind: 'splash'(pdftoppm) | 'cairo'(pdftocairo). opts 는 pdftoppm 옵션(있는 것만 쓴다: -aa, -aaVector, -freetype, -thinlinemode).
function render(pdf, dpi, kind = 'splash', opts = []) {
  const prefix = join(dir, `r${seq++}`);
  if (kind === 'cairo') {
    execFileSync('pdftocairo', ['-png', '-singlefile', '-r', String(dpi), pdf, prefix], { stdio: ['ignore', 'ignore', 'ignore'] });
    return readPng(`${prefix}.png`);
  }
  execFileSync('pdftoppm', [...opts, '-r', String(dpi), '-singlefile', pdf, prefix], { stdio: ['ignore', 'ignore', 'ignore'] });
  return readPpm(`${prefix}.ppm`);
}

// 쪽 전체를 s 배로 키운 사본(내용 앞에 `s 0 0 s 0 0 cm`, MediaBox·CropBox 도 s 배). SVG 출력의 좌표 반올림이 장치 크기에
// 묶인 것인지 가르기 위해 글자를 크게 내보내려고 쓴다.
async function scaledPdf(pdf, scale, name) {
  const doc = await loadPdf(pdf);
  const page = doc.getPage(0);
  const { width, height } = page.getSize();
  writePageContent(page, Buffer.concat([Buffer.from(`q ${scale} 0 0 ${scale} 0 0 cm\n`), Buffer.from(readPageContent(page)), Buffer.from('\nQ\n')]));
  page.setMediaBox(0, 0, width * scale, height * scale);
  page.setCropBox(0, 0, width * scale, height * scale);
  const path = join(dir, `${name}.pdf`);
  await savePdf(doc, path);
  return path;
}

// 영역만 잘라 렌더(pdftoppm -x -y -W -H, 화소 단위). 반환 그림에 잘라낸 위치(offX, offY)를 붙인다.
function renderCrop(pdf, dpi, x, y, w, h) {
  const prefix = join(dir, `c${seq++}`);
  execFileSync('pdftoppm', ['-r', String(dpi), '-x', String(x), '-y', String(y), '-W', String(w), '-H', String(h), '-singlefile', pdf, prefix], { stdio: ['ignore', 'ignore', 'ignore'] });
  return { ...readPpm(`${prefix}.ppm`), offX: x, offY: y };
}

// ---------- 윤곽: 표본화·거리 재기는 spike/lib/outline.mjs 를 쓴다 ----------
const sample = samplePath;
const compare = compareOutlines;

// pdftocairo -svg 가 쓴 글자 윤곽과 배치: { symbols: id → 경로, uses: [{id,x,y}] } (SVG 좌표, pt, y 아래로)
function readSvg(pdf, name) {
  const out = join(dir, `${name}.svg`);
  execFileSync('pdftocairo', ['-svg', pdf, out], { stdio: ['ignore', 'ignore', 'ignore'] });
  const svg = readFileSync(out, 'utf8');
  const symbols = new Map();
  for (const m of svg.matchAll(/<g id="(glyph-\d+-\d+)">\s*<path d="([^"]*)"/g)) {
    const toks = m[2].match(/[MLCZ]|-?\d+(?:\.\d+)?/g) ?? [];
    const path = [];
    for (let i = 0; i < toks.length;) {
      const c = toks[i++];
      const n = { M: 2, L: 2, C: 6, Z: 0 }[c];
      path.push([c, ...toks.slice(i, i + n).map(Number)]);
      i += n;
    }
    symbols.set(m[1], path);
  }
  const uses = [...svg.matchAll(/<use xlink:href="#(glyph-\d+-\d+)" x="(-?[\d.]+)" y="(-?[\d.]+)"/g)].map((m) => ({ id: m[1], x: +m[2], y: +m[3] }));
  return { symbols, uses };
}
const shift = (path, dx, dy) => path.map((s) => [s[0], ...s.slice(1).map((v, i) => v + (i % 2 === 0 ? dx : dy))]);
// PDF 상의 글자 원점(x, y)에서 가장 가까운 글자를 찾는다. SVG 쪽 원점은 poppler 가 약간 옮겨 적을 수 있어(관찰됨)
// 허용 오차 안에서 가장 가까운 것을 쓰되, 실제 원점 어긋남(dx, dy)을 함께 돌려줘 보고한다.
function svgGlyph(svg, x, y, tol = 1) {
  const hits = svg.uses.map((u) => ({ u, d: Math.hypot(u.x - x, u.y - y) })).filter((h) => h.d < tol).sort((p, q) => p.d - q.d);
  if (hits.length === 0 || (hits.length > 1 && hits[1].d - hits[0].d < 0.2 * tol)) throw new Error(`SVG 에서 (${x.toFixed(3)}, ${y.toFixed(3)}) 근처의 글자를 하나로 정하지 못함(후보 ${hits.length}개)`);
  const u = hits[0].u;
  return { path: shift(svg.symbols.get(u.id), u.x, u.y), x: u.x, y: u.y, dx: u.x - x, dy: u.y - y };
}

// fontkit 글리프 윤곽 → 같은 좌표계(SVG pt, y 아래로). k = em 한 칸의 pt / unitsPerEm.
function fontkitGlyph(face, ch, ox, oy, k) {
  return placePath(fontkitPath(face.glyphForCodePoint(ch.codePointAt(0))), ox, oy, k, k);
}

// Type 3 의 CharProcs 에서 글자 코드의 경로를 읽는다. 글리프 공간 → SVG pt 는 FontMatrix 로 환산한다:
//   x_pt = x * fm[0] * Tf크기 * sc,  y_위쪽_pt = y * fm[3] * Tf크기 * sc  (sc = 텍스트 공간 1 단위의 pt, 쪽 변환·Tm 포함)
// em 단위 수(upem)에 기대지 않는다.
function type3Glyph(doc, fontRef, code, ox, oy, fm, tfSize, sc) {
  const g = type3Path(doc, fontRef, code);
  return { name: g.name, path: placePath(g.path, ox, oy, fm[0] * tfSize * sc, fm[3] * tfSize * sc), nOps: g.nOps };
}

// ---------- 600dpi 글자 칸의 경계 상자·무게중심·무게 ----------
function inkStats(img, x0, x1, y0, y1, dpi, offX = 0, offY = 0) {
  let bx0 = 1e9, bx1 = -1, by0 = 1e9, by1 = -1, m = 0, mx = 0, my = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x < x1; x++) {
    const p = (y * img.w + x) * 3;
    const ink = 255 - (img.data[p] + img.data[p + 1] + img.data[p + 2]) / 3;
    if (ink >= 128) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
    m += ink / 255; mx += (ink / 255) * (x + 0.5); my += (ink / 255) * (y + 0.5);
  }
  const pt = 72 / dpi;
  return { bbox: [(bx0 + offX) * pt, (by0 + offY) * pt, (bx1 + 1 + offX) * pt, (by1 + 1 + offY) * pt], cx: (mx / m + offX) * pt, cy: (my / m + offY) * pt, mass: m * pt * pt };
}

const f2 = (v) => v.toFixed(3);
// 줄 안에서 두 그림이 다른 화소의 차이 크기(세 채널 중 최대) 분포.
function diffHist(a, b, [y0, y1]) {
  const h = { '1-15': 0, '16-63': 0, '64+': 0 };
  for (let y = y0; y <= y1; y++) for (let x = 0; x < a.w; x++) {
    const p = (y * a.w + x) * 3;
    const d = Math.max(Math.abs(a.data[p] - b.data[p]), Math.abs(a.data[p + 1] - b.data[p + 1]), Math.abs(a.data[p + 2] - b.data[p + 2]));
    if (d >= 64) h['64+']++; else if (d >= 16) h['16-63']++; else if (d >= 1) h['1-15']++;
  }
  return h;
}
const report = [];
const say = (...a) => { console.log(...a); report.push(a.join(' ')); };

for (const id of IDS) {
  const fx = FIXTURES.find((f) => f.id === id);
  const src = join(FIXTURE_DIR, `${id}.pdf`);
  const truth = join(FIXTURE_DIR, `${id}-new.pdf`);
  const out = join(OUT_DIR, 'exp5', `${id}.pdf`);
  const ctrl = join(OUT_DIR, 'exp5-control', `${id}.pdf`);
  say(`\n===== ${id} =====`);

  const doc = await loadPdf(src);
  const fonts = pageFonts(doc.getPage(0));
  const runs = extractRuns(parseContent(readPageContent(doc.getPage(0))).ops, fonts);
  const span = findSpan(runs, '기간');
  const H = doc.getPage(0).getSize().height;
  const first = runs[span[0].runIndex];
  const cells = span.map((s) => {
    const r = runs[s.runIndex];
    const code = r.codes[s.glyphIndex];
    const emPt = r.glyphWidths[s.glyphIndex] / (fonts.get(r.font).widthOf(code) / 1000);
    return { x: r.glyphOrigins[s.glyphIndex][0], y: r.glyphOrigins[s.glyphIndex][1], adv: r.glyphAdvances[s.glyphIndex], emPt, size: r.size };
  });
  const face = fontkit.create(readFileSync(findFontFile(fx.family, fx.style)));
  const upem = face.unitsPerEm;

  // 진단: 정답 PDF 의 폰트 종류와 fontkit 으로 열 수 있는지
  const tdoc = await loadPdf(truth);
  const tfonts = pageFonts(tdoc.getPage(0));
  const odoc = await loadPdf(out);
  const ofonts = pageFonts(odoc.getPage(0));
  for (const [label, fs] of [['원문', fonts], ['정답', tfonts], ['결과', ofonts]]) {
    const kinds = new Map();
    for (const [k, f] of fs) {
      let fk = '폰트 프로그램 없음';
      const prog = f.fontProgram();
      const head = prog ? Buffer.from(prog.slice(0, 12)).toString('latin1').replace(/[^\x20-\x7e]/g, '.') : '';
      if (prog) { try { fontkit.create(Buffer.from(prog)); fk = 'fontkit 열림'; } catch (e) { fk = `fontkit 못 엶(${e.message})`; } }
      const sig = `${f.subtype}/${f.fontFileKey ?? '-'}${head ? ` 머리 바이트 "${head}"` : ''} ${fk}`;
      kinds.set(sig, [...(kinds.get(sig) ?? []), k]);
    }
    for (const [sig, ks] of kinds) say(`${label} 폰트 ${ks.length}개: ${sig} (${ks.slice(0, 3).join(',')}${ks.length > 3 ? ',…' : ''})`);
  }

  // (1) 윤곽
  say('\n[1] 윤곽 비교 (최대/평균 최근접 거리, em 천분율 ‰ 와 pt)');
  say('    주의: pdftocairo SVG 의 좌표는 1/64 pt 단위(최대 오차 약 0.008pt, 12pt 글자에서 0.65‰)로 끊겨 있다.');
  const svgT = readSvg(truth, `${id}-truth`);
  const svgO = readSvg(out, `${id}-out`);
  const outlineRows = [];
  const truthRuns = extractRuns(parseContent(readPageContent(tdoc.getPage(0))).ops, tfonts);
  const truthSpan = findSpan(truthRuns, '해지');
  WORD.forEach((ch, k) => {
    const c = cells[k];
    const ox = c.x, oy = H - c.y;
    const kScale = c.emPt / upem;
    const gT = svgGlyph(svgT, ox, oy);
    const gO = svgGlyph(svgO, ox, oy);
    say(`    "${ch}" SVG 글자 원점 - PDF 글자 원점: 정답 (${f2(gT.dx)}, ${f2(gT.dy)}) 결과 (${f2(gO.dx)}, ${f2(gO.dy)}) pt; 결과-정답 원점 차이 (${f2(gO.x - gT.x)}, ${f2(gO.y - gT.y)}) pt`);
    // 폰트 파일 윤곽은 각 SVG 글자 원점에 놓아 모양만 비교한다(위치 차이는 위 줄과 [2] 에서 따로 봄).
    const gFT = fontkitGlyph(face, ch, gT.x, gT.y, kScale);
    const gFO = fontkitGlyph(face, ch, gO.x, gO.y, kScale);
    const rows = [
      ['결과(SVG) vs 정답(SVG), 절대 좌표', compare(gO.path, gT.path, c.emPt)],
      ['정답(SVG) vs 폰트 파일(fontkit), 각자 원점 기준', compare(gT.path, gFT, c.emPt)],
      ['결과(SVG) vs 폰트 파일(fontkit), 각자 원점 기준', compare(gO.path, gFO, c.emPt)],
    ];
    if (tfonts.get(truthRuns[truthSpan[k].runIndex].font).subtype === 'Type3') {
      const tr = truthRuns[truthSpan[k].runIndex];
      const info = tfonts.get(tr.font);
      const cp = type3Glyph(tdoc, info.ref, tr.codes[truthSpan[k].glyphIndex], gT.x, gT.y, info.fontMatrix, tr.size, c.emPt / c.size);
      rows.push([`정답 CharProcs 직접(${tr.font} 코드 ${tr.codes[truthSpan[k].glyphIndex]} → ${cp.name}, 명령 ${cp.nOps}개) vs 폰트 파일(fontkit)`, compare(cp.path, gFT, c.emPt)]);
      rows.push(['정답 CharProcs 직접 vs 정답(SVG)', compare(cp.path, gT.path, c.emPt)]);
    }
    for (const [label, r] of rows) {
      say(`    "${ch}" ${label}: 최대 ${f2(r.maxPermille)}‰ (${f2(r.maxPt)}pt), 평균 ${f2(r.meanPermille)}‰ (${f2(r.meanPt)}pt)`);
      outlineRows.push({ ch, label, ...r });
    }
  });

  // [1b] 윤곽 차이가 SVG 출력의 좌표 반올림(장치 크기에 묶임)인지 실제 윤곽 차이(em 에 묶임)인지 가른다.
  // 같은 쪽을 s 배로 키운 사본으로 SVG 를 내면, 반올림이면 ‰ 값이 1/s 로 줄고 실제 차이면 그대로다.
  say('\n[1b] 쪽을 s 배로 키운 사본의 SVG 윤곽 거리(최대 ‰). 반올림이면 s 에 반비례해 줄고, 실제 윤곽 차이면 그대로');
  say('    s | 글자 | 결과 vs 정답(절대) | 정답 vs 폰트 파일 | 결과 vs 폰트 파일 | SVG 경로 경계 상자 결과-정답(pt, 원래 크기 환산) [좌 상 우 하]');
  const scaleRows = [];
  for (const sc of [1, 2, 4, 8]) {
    const pOut = sc === 1 ? out : await scaledPdf(out, sc, `${id}-out-x${sc}`);
    const pTruth = sc === 1 ? truth : await scaledPdf(truth, sc, `${id}-truth-x${sc}`);
    const sO = readSvg(pOut, `${id}-out-x${sc}`);
    const sT = readSvg(pTruth, `${id}-truth-x${sc}`);
    WORD.forEach((ch, k) => {
      const c = cells[k];
      const gT2 = svgGlyph(sT, c.x * sc, (H - c.y) * sc, Math.max(1, sc));
      const gO2 = svgGlyph(sO, c.x * sc, (H - c.y) * sc, Math.max(1, sc));
      const kk = (c.emPt * sc) / upem;
      const em = c.emPt * sc;
      const rOT = compare(gO2.path, gT2.path, em);
      const rTF = compare(gT2.path, fontkitGlyph(face, ch, gT2.x, gT2.y, kk), em);
      const rOF = compare(gO2.path, fontkitGlyph(face, ch, gO2.x, gO2.y, kk), em);
      const bb = (path) => { const q = sample(path); return [Math.min(...q.map((v) => v[0])), Math.min(...q.map((v) => v[1])), Math.max(...q.map((v) => v[0])), Math.max(...q.map((v) => v[1]))]; };
      const bO = bb(gO2.path), bT = bb(gT2.path);
      const bd = [0, 1, 2, 3].map((i) => f2((bO[i] - bT[i]) / sc));
      say(`    ${sc} | ${ch} | ${f2(rOT.maxPermille)}‰ | ${f2(rTF.maxPermille)}‰ | ${f2(rOF.maxPermille)}‰ | [${bd}]`);
      scaleRows.push({ scale: sc, ch, outVsTruth: rOT.maxPermille, truthVsFile: rTF.maxPermille, outVsFile: rOF.maxPermille, bboxDiffPt: bd.map(Number) });
    });
  }

  // (2) 600dpi 위치·크기
  say('\n[2] 600dpi 글자 칸별 경계 상자(어두운 화소 ≥50%), 무게중심, 무게. 1화소 = 0.12pt');
  const DPI = 600;
  const a600 = render(out, DPI);
  const t600 = render(truth, DPI);
  const band = lineBand(first, H, DPI);
  const px = (pt) => Math.round((pt * DPI) / 72);
  const posRows = [];
  WORD.forEach((ch, k) => {
    const c = cells[k];
    const args = [px(c.x), px(c.x + c.adv), band[0], band[1], DPI];
    const sO = inkStats(a600, ...args);
    const sT = inkStats(t600, ...args);
    const d = (i) => f2(sO.bbox[i] - sT.bbox[i]);
    say(`    "${ch}" 결과 bbox [${sO.bbox.map(f2)}] 정답 bbox [${sT.bbox.map(f2)}] 차이 [${[0, 1, 2, 3].map(d)}] pt`);
    say(`        무게중심 차이 (${f2(sO.cx - sT.cx)}, ${f2(sO.cy - sT.cy)}) pt, 무게 결과/정답 = ${f2(sO.mass / sT.mass)} (${f2(sO.mass)} / ${f2(sT.mass)} pt²)`);
    posRows.push({ ch, out: sO, truth: sT });
  });

  // [2b] 0.05 pt 기준을 판정할 수 있는 해상도: 새 글자 영역만 잘라 2400/4800 dpi 로 렌더(1화소 = 0.03/0.015 pt)
  say('\n[2b] 고해상도 경계 상자: 새 글자 영역만 잘라 렌더(어두운 화소 ≥50%), 결과-정답 차이(pt) [좌 상 우 하] 와 무게중심 차이, 무게 비');
  const hiRows = [];
  for (const hd of [2400, 4800]) {
    const x0 = Math.floor(((cells[0].x - 1) * hd) / 72);
    const x1 = Math.ceil(((cells[1].x + cells[1].adv + 1) * hd) / 72);
    const bandHd = lineBand(first, H, hd);
    const aC = renderCrop(out, hd, x0, bandHd[0], x1 - x0, bandHd[1] - bandHd[0] + 1);
    const tC = renderCrop(truth, hd, x0, bandHd[0], x1 - x0, bandHd[1] - bandHd[0] + 1);
    WORD.forEach((ch, k) => {
      const cx0 = Math.round((cells[k].x * hd) / 72) - x0, cx1 = Math.round(((cells[k].x + cells[k].adv) * hd) / 72) - x0;
      const so = inkStats(aC, cx0, cx1, 0, aC.h - 1, hd, aC.offX, aC.offY);
      const st = inkStats(tC, cx0, cx1, 0, tC.h - 1, hd, tC.offX, tC.offY);
      const d = [0, 1, 2, 3].map((i) => so.bbox[i] - st.bbox[i]);
      say(`    ${hd}dpi(1화소=${(72 / hd).toFixed(3)}pt) "${ch}": bbox 차이 [${d.map(f2)}] pt, 무게중심 차이 (${f2(so.cx - st.cx)}, ${f2(so.cy - st.cy)}) pt, 무게 결과/정답 ${f2(so.mass / st.mass)}`);
      hiRows.push({ dpi: hd, ch, bboxDiff: d, dcx: so.cx - st.cx, dcy: so.cy - st.cy, massRatio: so.mass / st.mass });
    });
  }

  // (3) 렌더러 처리 차이
  say('\n[3a] 해상도별 줄 안 차이 화소(poppler splash 기본): 결과-정답 / 대조(같은 글자를 새 조각으로 다시 찍음)-원문 / 정답-원문');
  const dpiRows = [];
  for (const dpi of [150, 300, 600]) {
    const b = lineBand(first, H, dpi);
    const im = { src: render(src, dpi), out: render(out, dpi), truth: render(truth, dpi), ctrl: render(ctrl, dpi) };
    const row = { dpi, resultVsTruth: diffInsideBand(im.out, im.truth, b).diff, controlVsOrig: diffInsideBand(im.ctrl, im.src, b).diff, truthVsOrig: diffInsideBand(im.truth, im.src, b).diff, outside: diffOutsideBand(im.out, im.truth, b) };
    row.hist = diffHist(im.out, im.truth, b);
    say(`    ${dpi}dpi: ${row.resultVsTruth} / ${row.controlVsOrig} / ${row.truthVsOrig} (줄 밖 결과-정답 ${row.outside}); 결과-정답 차이 크기 분포 ${JSON.stringify(row.hist)}`);
    dpiRows.push(row);
  }

  say('\n[3b] poppler 옵션별(150dpi, `pdftoppm -h` 로 확인한 옵션): 결과-정답 / 대조-원문 줄 안 차이 화소');
  const b150 = lineBand(first, H, 150);
  const optSets = [['기본', []], ['-aa no', ['-aa', 'no']], ['-aaVector no', ['-aaVector', 'no']], ['-aa no -aaVector no', ['-aa', 'no', '-aaVector', 'no']], ['-freetype no', ['-freetype', 'no']], ['-thinlinemode solid', ['-thinlinemode', 'solid']]];
  const optRows = [];
  for (const [label, o] of optSets) {
    const row = { label };
    try {
      const o1 = render(out, 150, 'splash', o), t1 = render(truth, 150, 'splash', o), c1 = render(ctrl, 150, 'splash', o), s1 = render(src, 150, 'splash', o);
      row.resultVsTruth = diffInsideBand(o1, t1, b150).diff;
      row.controlVsOrig = diffInsideBand(c1, s1, b150).diff;
      row.truthVsOrig = diffInsideBand(t1, s1, b150).diff;
    } catch (e) { row.error = String(e.message).split('\n')[0]; }
    say(`    ${label}: ${row.error ?? `${row.resultVsTruth} / ${row.controlVsOrig} (정답-원문 ${row.truthVsOrig})`}`);
    optRows.push(row);
  }
  say('\n[3c] 다른 렌더러 `pdftocairo -png`(같은 poppler 의 cairo 출력, 힌팅·래스터라이저가 다름): 결과-정답 / 대조-원문');
  const cairoRows = [];
  for (const dpi of [150, 300, 600]) {
    const b = lineBand(first, H, dpi);
    const o1 = render(out, dpi, 'cairo'), t1 = render(truth, dpi, 'cairo'), c1 = render(ctrl, dpi, 'cairo'), s1 = render(src, dpi, 'cairo');
    const row = { dpi, resultVsTruth: diffInsideBand(o1, t1, b).diff, controlVsOrig: diffInsideBand(c1, s1, b).diff, truthVsOrig: diffInsideBand(t1, s1, b).diff };
    say(`    ${dpi}dpi: ${row.resultVsTruth} / ${row.controlVsOrig} (정답-원문 ${row.truthVsOrig})`);
    cairoRows.push(row);
  }
  say('\n[3d] 해상도 훑기(poppler splash 기본, 대조-원문 줄 안 차이 화소): 크기에 따른 변화');
  const sweep = [];
  for (const dpi of [100, 125, 150, 175, 200, 250, 300]) {
    const b = lineBand(first, H, dpi);
    sweep.push([dpi, diffInsideBand(render(ctrl, dpi), render(src, dpi), b).diff]);
  }
  say(`    ${sweep.map(([d, n]) => `${d}dpi:${n}`).join('  ')}`);
  report.push('');
  writeFileSync(join(dir, `${id}.json`), JSON.stringify({ outlineRows, scaleRows, hiRows, posRows, dpiRows, optRows, cairoRows, sweep }, null, 2));

  // 눈으로 볼 600dpi 잘라낸 그림(결과/정답 나란히)용 파일
  const crop = (pdf, tag) => execFileSync('pdftoppm', ['-r', '600', '-x', String(px(cells[0].x) - 60), '-y', String(band[0] - 10), '-W', String(px(cells[1].x + cells[1].adv) - px(cells[0].x) + 120), '-H', String(band[1] - band[0] + 20), '-png', '-singlefile', pdf, join(dir, `${id}.${tag}`)], { stdio: 'ignore' });
  crop(out, 'out600');
  crop(truth, 'truth600');
}
writeFileSync(join(dir, 'report.txt'), report.join('\n'));
say('\nPDF.js 비교: spike/lib/render.mjs 에 PDF.js 렌더 함수가 없어 이 조사에서는 건너뜀. Task 10 에서 확인.');
