// M1 편집 표본 S 의 공통 단계: 쪽 문맥, 원본 그림·글자·잔여물 캐시, 적용·저장, 판정 ⓐ~ⓕ, P2 원점 옮기기, N2 다시 쓰기 대조.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { readPageContent, writePageContent } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { extractRuns } from '../lib/text-run.mjs';
import { flatGlyphs } from '../lib/edit-width.mjs';
import { shownBytes, countSub } from '../lib/residue-search.mjs';
import { renderPopplerPage, renderPdfjsPage, spanRectPx, compareImages, pdftotextPage, countText, scanFile, residueCount, comparePositions } from './m1-judge.mjs';

// 쪽 하나의 편집 문맥
export function pageCtx(doc, pageNo) {
  const page = doc.getPage(pageNo - 1);
  const fonts = pageFonts(page);
  const parsed = parseContent(readPageContent(page));
  const runs = extractRuns(parsed.ops, fonts);
  return { page, fonts, parsed, runs, G: flatGlyphs(runs) };
}
export const wordGlyphs = (ctx, w) => { const by = new Map(ctx.G.map((g) => [`${g.ri}:${g.gi}`, g])); return w.key.split(',').map((k) => by.get(k)); };
export const spanOf = (gl) => gl.map((g) => ({ runIndex: g.ri, glyphIndex: g.gi }));

// 원본 쪽의 그림·글자, 원본 파일의 잔여물 셈을 한 번만 만든다.
export function makeOriginal(srcPath, buf, tmpDir) {
  const cache = new Map();
  let scan = null;
  return {
    async page(pageNo) {
      if (!cache.has(pageNo)) cache.set(pageNo, { pp: renderPopplerPage(srcPath, pageNo, tmpDir), pj: await renderPdfjsPage(srcPath, pageNo), txt: pdftotextPage(srcPath, pageNo) });
      return cache.get(pageNo);
    },
    residue(pat) { scan ??= scanFile(buf); return residueCount(scan, pat); },
  };
}

// 새로 읽은 문서에 mutate(ctx) 를 적용해 파일 전체를 다시 써 저장한다. deleteOld=false 는 P3(옛 내용 스트림을 남김).
export async function applyAndSave(buf, pageNo, mutate, outPath, { deleteOld = true } = {}) {
  const doc = await PDFDocument.load(buf);
  const ctx = pageCtx(doc, pageNo);
  const res = mutate(ctx);
  const bytes = serializeContent(ctx.parsed);
  writePageContent(ctx.page, bytes, { deleteOld });
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, await doc.save({ rewrite: true, objectsPerTick: Infinity }));
  return { res, bytes, fonts: ctx.fonts };
}

// 판정. base: 원본 쪽 문맥, gl: 구간 글자(원본), chars: 새 글자들, bytes: 편집 뒤 쪽 내용, oldPats: [{ pat, k }] 지운 글자의 원래 코드 바이트(k = 그 패턴을 지운 조각 수).
// 글자·원점(ⓐⓑⓒ)은 저장한 쪽 내용 바이트를 같은 폰트 표로 다시 읽어 잰다. 그림·글자 뽑기·잔여물(ⓓⓔⓕ)은 저장한 파일로 잰다.
export async function judge({ orig, path, pageNo, base, gl, chars, bytes, fonts, oldPats, view, skipRender = false }) {
  const G2 = flatGlyphs(extractRuns(parseContent(bytes).ops, fonts));
  const spanKeys = new Set(gl.map((g) => `${g.ri}:${g.gi}`));
  const expected = new Map(gl.map((g, k) => [`${g.ri}:${g.gi}`, chars[k]]));
  const out = comparePositions(base.G, G2, spanKeys, expected);
  const scanEd = scanFile(readFileSync(path));
  // 기대 횟수 = 원본 파일 − 원래 쪽 내용 안 횟수 + 새 쪽 내용 안 횟수(새 글자가 우연히 같은 바이트를 만든 경우까지 셈)
  const shownOld = shownBytes(base.parsed.ops), shownNew = shownBytes(parseContent(bytes).ops);
  out.residue = oldPats.map(({ pat, k }) => {
    const o = orig.residue(pat), op = countSub(shownOld, pat), np = countSub(shownNew, pat);
    return { orig: o, edited: residueCount(scanEd, pat), k, origPage: op, newPage: np, expected: o - op + np };
  });
  if (skipRender) return out;
  const o = await orig.page(pageNo);
  const rect = spanRectPx(gl, view);
  out.pp = compareImages(o.pp, renderPopplerPage(path, pageNo, dirname(path)), rect);
  out.pj = compareImages(o.pj, await renderPdfjsPage(path, pageNo), rect);
  const txt = pdftotextPage(path, pageNo);
  const oldW = gl.map((g) => g.text).join(''), newW = chars.join('');
  out.txt = { origOld: countText(o.txt, oldW), origNew: countText(o.txt, newW), editNew: countText(txt, newW), editOld: countText(txt, oldW), ok: txt !== null, charsOk: charAccounting(o.txt, txt, gl.map((g) => g.text), chars) };
  return out;
}

// ⓔ′(시험 실행 뒤 더한 보조 판정): pdftotext 글자 셈이 원본 − 지운 글자 + 새 글자와 같은가(순서·줄 나눔과 무관).
function charAccounting(before, after, oldChars, newChars) {
  if (before === null || after === null) return false;
  const cnt = (s) => { const m = new Map(); for (const c of s) m.set(c, (m.get(c) ?? 0) + 1); return m; };
  const want = cnt(before), got = cnt(after);
  oldChars.forEach((c, k) => { if (c !== newChars[k]) { want.set(c, (want.get(c) ?? 0) - 1); want.set(newChars[k], (want.get(newChars[k]) ?? 0) + 1); } });
  for (const [c, n] of want) if ((got.get(c) ?? 0) !== n) return false;
  for (const [c, n] of got) if ((want.get(c) ?? 0) !== n) return false;
  return true;
}

// P2: 구간 조각의 명령 앞머리에 TJ 조정값 v(기본 −250 = 0.25em 진행 방향)를 더해 그 명령 전체를 옮긴다(Tj 는 TJ 로). ' " 는 하지 않음.
export function shiftOp(parsed, run, v = -250) {
  const op = parsed.ops[run.opIndex];
  const n = { t: 'num', v, src: String(v) };
  if (op.op === 'TJ') op.operands[0].items.unshift(n);
  else if (op.op === 'Tj') { op.operands = [{ t: 'arr', items: [n, op.operands[0]] }]; op.op = 'TJ'; }
  else return false;
  op.dirty = true;
  return true;
}

// N2: 손대지 않고 다시 쓰기만 한 파일 — 두 엔진 그림이 원본과 화소 0 차, pdftotext 같음
export async function negativeRewrite(buf, pageNo, orig, path) {
  const doc = await PDFDocument.load(buf);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, await doc.save({ rewrite: true, objectsPerTick: Infinity }));
  const o = await orig.page(pageNo);
  const r = { page: pageNo, pp: compareImages(o.pp, renderPopplerPage(path, pageNo, dirname(path)), null), pj: compareImages(o.pj, await renderPdfjsPage(path, pageNo), null), txtSame: pdftotextPage(path, pageNo) === o.txt };
  rmSync(path, { force: true });
  return r;
}
