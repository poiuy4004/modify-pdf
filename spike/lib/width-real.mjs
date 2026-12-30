// Task 6(exp15) 실제 문서 탐색(판정 밖). 쪽마다 고정 규칙으로 낱말 하나를 골라 좁히기(둘째 글자 빼기)·넓히기(둘째 글자 겹치기).
// 낱말 고르기 규칙(결과를 보기 전에 고정): 쪽 내용 흐름(폼 제외)의 글자를 순서대로 읽어, 빈칸·줄 바뀜으로 나눈 토막 중
//   한글 또는 라틴 글자만 3자 이상이고, 같은 기준선에서 그 뒤에 빈칸 아닌 글자가 3자 이상 있으며, findSpan 이 바로 그 자리를
//   처음으로 찾는 첫 토막. 넓히기에 쓰는 글자는 낱말 안에 이미 있는 글자라 폰트에 있다.
// 결과 분류:
//   edited  : 편집되었고 PDF.js 펜 원점(Task 5 기준 A)으로 그 줄을 견줘 앞 글자는 그대로, 뒤 글자는 앞쪽부터 이어서 +d(진행 방향),
//             나머지는 그대로(모두 tol 이내), 줄 글자열 = 원래에서 낱말만 바뀐 것.
//   refused : EditRefused(코드 기록).
//   wrong   : 편집은 되었는데 위 확인이 깨짐(어긋난 내용 기록).
//   error   : 그 밖의 예외.
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { loadPdf, readPageContent } from './pdf-io.mjs';
import { parseContent } from './content-stream.mjs';
import { pageFonts } from './font-info.mjs';
import { extractRuns } from './text-run.mjs';
import { findSpan } from './edit.mjs';
import { flatGlyphs, isBlank, LINE_TOL_PT } from './edit-width.mjs';
import { runWidthEdit } from './width-edit-run.mjs';
import { PDFJS_DIR } from './pdfjs-data.mjs';
import { pdfjsPenGlyphs } from './pdfjs-pen.mjs';
import { ROOT } from './targets.mjs';

const LETTERS = /^[가-힣A-Za-z]+$/;

function pickWord(runs) {
  const G = flatGlyphs(runs).filter((g) => g.text !== undefined);
  const sameLine = (a, b) => Math.abs(a.o[1] - b.o[1]) <= LINE_TOL_PT && Math.abs(a.run.direction?.[1] ?? 0) < 1e-6;
  let tok = [];
  const toks = [];
  G.forEach((g, k) => {
    const prev = G[k - 1];
    if (isBlank(g.text) || (prev && !sameLine(prev, g))) { if (tok.length) toks.push(tok); tok = []; }
    if (!isBlank(g.text)) tok.push(g);
  });
  if (tok.length) toks.push(tok);
  for (const t of toks) {
    const word = t.map((g) => g.text).join('');
    if ([...word].length < 3 || !LETTERS.test(word)) continue;
    const last = t.at(-1);
    const after = G.slice(last.k + 1).filter((g) => !isBlank(g.text) && sameLine(g, last));
    if (after.length < 3) continue;
    const span = findSpan(runs, word);
    if (!span || span[0].runIndex !== t[0].ri || span[0].glyphIndex !== t[0].gi) continue;
    return { word, y: t[0].o[1] };
  }
  return null;
}

async function penLine(pdf, pageNo, y) {
  const task = getDocument({ data: new Uint8Array(readFileSync(pdf)), cMapUrl: `${PDFJS_DIR}cmaps/`, standardFontDataUrl: `${PDFJS_DIR}standard_fonts/`, wasmUrl: `${PDFJS_DIR}wasm/`, verbosity: 0, fontExtraProperties: true });
  const doc = await task.promise;
  const g = await pdfjsPenGlyphs(await doc.getPage(pageNo));
  await task.destroy();
  return g.filter((x) => Math.abs(x.origin[1] - y) <= LINE_TOL_PT && !isBlank(x.unicode ?? '')).sort((a, b) => a.origin[0] - b.origin[0]).map((x) => ({ text: x.unicode, o: x.origin }));
}

// 원래 줄 a, 결과 줄 b: 앞(공통 앞부분)은 그대로, 뒤(공통 뒷부분)는 앞쪽부터 +d 이었다가 그대로.
function lineVerdict(a, b, oldWord, newWord, d, tol) {
  const ta = a.map((g) => g.text).join(''), tb = b.map((g) => g.text).join('');
  const i = ta.indexOf(oldWord);
  if (i < 0) return { ok: false, detail: `펜 원점 줄에서 '${oldWord}' 를 찾지 못함: '${ta}'` };
  if (tb !== ta.slice(0, i) + newWord + ta.slice(i + oldWord.length)) return { ok: false, detail: `줄 글자열이 다름: '${ta}' → '${tb}'` };
  const k0 = [...ta.slice(0, i)].length, na = a.length, nb = b.length, s = na - k0 - [...oldWord].length;
  let maxBefore = 0;
  for (let k = 0; k < k0; k++) maxBefore = Math.max(maxBefore, Math.hypot(a[k].o[0] - b[k].o[0], a[k].o[1] - b[k].o[1]));
  let shifted = 0, inShift = true, maxAfter = 0, bad = null;
  for (let j = 0; j < s; j++) {
    const p = a[na - s + j].o, q = b[nb - s + j].o;
    const e0 = Math.hypot(q[0] - p[0], q[1] - p[1]), e1 = Math.hypot(q[0] - p[0] - d, q[1] - p[1]);
    if (inShift && e1 <= tol && (e1 < e0 || Math.abs(d) <= tol)) { shifted++; maxAfter = Math.max(maxAfter, e1); continue; }
    inShift = false;
    if (e0 <= tol) { maxAfter = Math.max(maxAfter, e0); continue; }
    bad ??= `뒤 글자 '${a[na - s + j].text}' Δ ${(q[0] - p[0]).toFixed(3)},${(q[1] - p[1]).toFixed(3)} (d ${d.toFixed(3)})`;
  }
  const ok = maxBefore <= tol && !bad;
  return { ok, shifted, after: s, maxBefore, maxAfter, detail: ok ? `뒤 글자 ${shifted}/${s} 밀림, 앞 최대 ${maxBefore.toFixed(4)} 뒤 최대 ${maxAfter.toFixed(4)}pt` : (bad ?? `앞 글자 이동 ${maxBefore.toFixed(4)}pt`) };
}

// opts.spacing: true 면 새 쌍 간격을 그 쪽 문서에서 이어받는다(수정 1차 A4).
export async function realDocEdits(list, outDir, tol, opts = {}) {
  mkdirSync(outDir, { recursive: true });
  const rows = [];
  for (const { file, family, pages } of list) {
    const src = join(ROOT, 'samples/public', file);
    for (const pageNo of pages) {
      const base = { family, file, page: pageNo };
      let pick;
      try {
        const doc = await loadPdf(src);
        const page = doc.getPage(pageNo - 1);
        pick = pickWord(extractRuns(parseContent(readPageContent(page)).ops, pageFonts(page)));
      } catch (e) { rows.push({ ...base, outcome: 'error', detail: `읽기: ${String(e.message ?? e).slice(0, 120)}` }); continue; }
      if (!pick) { rows.push({ ...base, outcome: 'no-word', detail: '규칙에 맞는 낱말 없음' }); continue; }
      const ch = [...pick.word];
      for (const [dirn, replace] of [['narrow', ch[0] + ch.slice(2).join('')], ['wide', ch[0] + ch[1] + ch.slice(1).join('')]]) {
        const row = { ...base, dirn, word: pick.word, replace };
        const out = join(outDir, `${file.replace(/\.pdf$/, '')}-p${pageNo}-${dirn}.pdf`);
        try {
          row.edit = await runWidthEdit({ src, out, find: pick.word, replace, pageIndex: pageNo - 1, spacing: !!opts.spacing });
          const before = await penLine(src, pageNo, pick.y), after = await penLine(out, pageNo, pick.y);
          const v = lineVerdict(before, after, pick.word, replace, row.edit.shiftPt, tol);
          row.outcome = v.ok ? 'edited' : 'wrong';
          row.detail = `d ${row.edit.shiftPt.toFixed(3)}pt, 엔진 뒤 글자 ${row.edit.followers}, 경로 ${row.edit.emit}, 교정 ${row.edit.corrections.length} | ${v.detail}`;
          row.check = v;
        } catch (e) {
          row.outcome = e.code ? 'refused' : 'error';
          row.detail = e.code ? `${e.code}: ${String(e.message).slice(0, 160)}` : String(e.stack ?? e).split('\n').slice(0, 2).join(' ');
        }
        delete row.edit?.followersDetail;
        rows.push(row);
      }
    }
  }
  return rows;
}
