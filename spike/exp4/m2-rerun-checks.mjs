// M2.2 보조 판정: 폰트 지문(exp5 ⑧ 과 같은 식), 새 Type 3 조각의 CharProc 을 정답과 견줌, 쪽 전체 화소(poppler·PDF.js Node).
import { createHash } from 'node:crypto';
import { PDFName, PDFDict, PDFStream } from '@cantoo/pdf-lib';
import { loadPdf, decodeStream } from '../lib/pdf-io.mjs';
import { pageFonts } from '../lib/font-info.mjs';
import { renderPopplerPage, renderPdfjsPage, compareImages } from './m1-judge.mjs';

const hash = (b) => createHash('sha256').update(b).digest('hex');

// 쪽 1 폰트 사전마다 폰트 프로그램 바이트 지문(없으면 CharProcs 항목 수)
export async function fontPrints(path) {
  const doc = await loadPdf(path);
  const out = new Map();
  for (const [key, info] of pageFonts(doc.getPage(0))) {
    const prog = info.fontProgram();
    if (prog) { out.set(key, `${prog.length}:${hash(prog)}`); continue; }
    const procs = doc.context.lookup(info.ref, PDFDict).lookupMaybe(PDFName.of('CharProcs'), PDFDict);
    out.set(key, `CharProcs ${procs ? procs.keys().length : '없음'}`);
  }
  return out;
}

// 문서의 Type 3 폰트 CharProc(풀어 낸 바이트) 모음. only: 폰트 자원 이름 하나만.
async function charProcs(path, only = null) {
  const doc = await loadPdf(path);
  const out = [];
  for (const [key, info] of pageFonts(doc.getPage(0))) {
    if (info.subtype !== 'Type3' || (only && key !== only)) continue;
    const procs = doc.context.lookup(info.ref, PDFDict).lookupMaybe(PDFName.of('CharProcs'), PDFDict);
    for (const [name, ref] of procs?.entries() ?? []) out.push({ font: key, name: name.decodeText(), bytes: Buffer.from(decodeStream(doc.context.lookup(ref, PDFStream))).toString('latin1') });
  }
  return out;
}

// 결과의 새 조각(newName) CharProc 가운데 정답 문서의 어느 Type 3 CharProc 과 바이트가 같은 것의 수(.notdef g0 은 뺌)
export async function charProcCheck(out, truth, newName) {
  if (!newName) return { n: 0, same: 0 };
  const mine = (await charProcs(out, newName)).filter((p) => p.name !== 'g0');
  const pool = new Set((await charProcs(truth)).map((p) => p.bytes));
  return { n: mine.length, same: mine.filter((p) => pool.has(p.bytes)).length };
}

// 쪽 1 전체 화소 차(결과 대 정답): poppler 150dpi, PDF.js(Node 캔버스)
export async function pagePixels(out, truth, tmpDir, tag) {
  const pp = compareImages(renderPopplerPage(truth, 1, tmpDir), renderPopplerPage(out, 1, tmpDir), null);
  const pj = compareImages(await renderPdfjsPage(truth, 1), await renderPdfjsPage(out, 1), null);
  return { poppler: pp.outside, pdfjs: pj.outside, tag };
}
