// 읽고 그대로 다시 쓴 PDF가 원본과 화소까지 같은지 확인한다.
// 사용: node exp/exp2-roundtrip.mjs            (1A 대상: fixture + samples/ 바로 아래)
//       node exp/exp2-roundtrip.mjs <폴더>     (Task 4: 그 폴더의 PDF 전부, 결과는 spike/out/exp2-<폴더 이름>/)
import { writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join, basename, resolve } from 'node:path';
import { listTargets, OUT_DIR } from '../lib/targets.mjs';
import { loadPdf, readPageContent, writePageContent, savePdf } from '../lib/pdf-io.mjs';
import { parseContent, serializeContent } from '../lib/content-stream.mjs';
import { renderPage, readPpm, diffImages, pageCount } from '../lib/render.mjs';

const MAX_PAGES = 20;
const argDir = process.argv[2] ? resolve(process.argv[2]) : null;
const targets = argDir
  ? readdirSync(argDir).filter((f) => f.toLowerCase().endsWith('.pdf')).sort().map((f) => ({ name: f, path: join(argDir, f), kind: basename(argDir) }))
  : listTargets();
const dir = join(OUT_DIR, argDir ? `exp2-${basename(argDir)}` : 'exp2');
mkdirSync(dir, { recursive: true });
const results = [];

for (const t of targets) {
  const r = { name: t.name, kind: t.kind, status: 'PASS', notes: [] };
  try {
    const doc = await loadPdf(t.path);
    const pages = doc.getPages().slice(0, MAX_PAGES);
    for (const [idx, page] of pages.entries()) {
      const original = readPageContent(page);
      const rewritten = serializeContent(parseContent(original));
      if (!Buffer.from(original).equals(rewritten)) {
        r.status = 'FAIL';
        r.notes.push(`${idx + 1}쪽: 읽고 쓴 바이트가 원문과 다름`);
      }
      writePageContent(page, rewritten);
    }
    const outPath = join(dir, t.name);
    await savePdf(doc, outPath);
    const n = Math.min(pageCount(t.path), MAX_PAGES);
    for (let p = 1; p <= n; p++) {
      const a = readPpm(renderPage(t.path, p, join(dir, `${t.name}.orig`)));
      const b = readPpm(renderPage(outPath, p, join(dir, `${t.name}.out`)));
      const d = diffImages(a, b);
      if (!d.same) {
        r.status = 'FAIL';
        r.notes.push(`${p}쪽: 화소 ${d.diffPixels}개 다름`);
      }
    }
  } catch (e) {
    r.status = 'ERROR';
    r.notes.push(String(e.message ?? e));
  }
  results.push(r);
  console.log(r.status, r.name, r.notes.join(' / '));
}
writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2));

// 폴더 모드(Task 4)의 양성 대조: 첫 문서 1쪽에 검은 사각형(50pt)을 일부러 더한 파일을 같은 화소 비교로 재서 차이를 잡는지 본다.
if (argDir && targets.length) {
  const t = targets[0];
  const doc = await loadPdf(t.path);
  const page = doc.getPage(0);
  writePageContent(page, new Uint8Array(Buffer.concat([Buffer.from(readPageContent(page)), Buffer.from('\nq 0 0 0 rg 100 100 50 50 re f Q\n')])));
  const ctlPath = join(dir, '_control.pdf');
  await savePdf(doc, ctlPath);
  const d = diffImages(readPpm(renderPage(t.path, 1, join(dir, '_control.orig'))), readPpm(renderPage(ctlPath, 1, join(dir, '_control.out'))));
  const control = { source: t.name, detected: !d.same, diffPixels: d.diffPixels, bbox: d.bbox };
  writeFileSync(join(dir, 'control.json'), JSON.stringify(control, null, 2));
  console.log(`${control.detected ? 'PASS' : 'FAIL'} 양성 대조(일부러 그린 사각형): ${JSON.stringify(control)}`);
  if (!control.detected) process.exitCode = 1;
}
