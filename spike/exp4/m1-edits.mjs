// M1 편집 표본 S(자식 프로세스 하나 = 문서 하나)의 진입점: 관찰 집합을 만들고, 쪽마다 N2(손대지 않고 다시 쓰기),
// 낱말마다 m1-edit-word.mjs 의 wordRow 를 돌려 결과를 JSON 으로 남긴다.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { PDFDocument } from '@cantoo/pdf-lib';
import { isChild, runChild } from '../exp2/lib/child.mjs';
import { addObserved } from './m1-words.mjs';
import { pageCtx, makeOriginal, negativeRewrite } from './m1-edit-steps.mjs';
import { wordRow } from './m1-edit-word.mjs';

const P2_PER_DOC = 3, P3_PER_DOC = 1;

export async function editsJob(job) {
  const srcPath = join(job.publicDir, job.file);
  const buf = readFileSync(srcPath);
  const baseDoc = await PDFDocument.load(buf);
  const observed = new Map();
  for (const p of [...new Set([...job.obsPages, ...job.words.map((w) => w.page)])]) {
    try { const c = pageCtx(baseDoc, p); addObserved(observed, c.runs, c.fonts, p); } catch { /* 읽지 못한 쪽은 관찰에서 뺌 */ }
  }
  const tmpDir = join(job.tmpDir, job.file);
  const orig = makeOriginal(srcPath, buf, tmpDir);
  const n2 = [];
  for (const pageNo of [...new Set(job.words.map((w) => w.page))]) n2.push(await negativeRewrite(buf, pageNo, orig, join(tmpDir, `n2-${pageNo}.pdf`)));
  const rows = [];
  let p2 = 0, p3 = 0;
  for (const [wi, w] of job.words.entries()) {
    const t0 = Date.now();
    const row = await wordRow({ job, buf, baseDoc, observed, orig, tmp: (t) => join(tmpDir, `${wi}.${t}.pdf`), w, wantP2: p2 < P2_PER_DOC, wantP3: p3 < P3_PER_DOC });
    row.ms = Date.now() - t0;
    if (row.p2) p2++;
    if (row.p3) p3++;
    rows.push(row);
  }
  rmSync(tmpDir, { recursive: true, force: true });
  mkdirSync(dirname(job.outPath), { recursive: true });
  writeFileSync(job.outPath, JSON.stringify({ file: job.file, family: job.family, n2, rows }));
  return { summary: { words: rows.length, applied: rows.filter((r) => r.eqw?.applied).length, p1: rows.filter((r) => r.nat?.p1).length, p2, p3, errors: rows.filter((r) => r.nat?.error || r.eqw?.error).length } };
}

if (isChild()) runChild(editsJob);
