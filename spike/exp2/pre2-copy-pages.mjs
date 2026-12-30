// 실험 ② 쪽 복사(copyPages).
// (가) 한 번 호출 vs 쪽마다 호출: 결과 크기·글꼴 객체 수(ko-nanumgothic.pdf 는 1쪽이라 같은 쪽 [0,0,0] 을 세 번, rich 는 10쪽 전부)
// (나) rich 쪽5→쪽6 링크: 복사 뒤 링크 대상 ref 와 끼워 넣은 쪽6 의 ref·객체 동일성. 대안(원본 ref 표로 되맞춤)도 해 본다
// (다) 복사 뒤 쪽 목록에 없는 /Type /Page 객체 수
// (라) 복사 전후 원본 PDFDocument 를 save 한 바이트가 같은가(대조: 복사 없이 두 번 save)
// (마) 열기 암호 문서(ko-nanumgothic-open.pdf, test1234)를 암호로 읽어 복사한 결과의 pdftotext
// (바) 100쪽·1,000쪽 합성 문서 복사 시간과 최대 RSS(크기마다 자식 프로세스 하나)
// 근거(설치본): node_modules/@cantoo/pdf-lib/src/api/PDFDocument.ts 의 copyPages(PDFObjectCopier 하나를 한 호출에 씀),
// src/core/PDFObjectCopier.ts:54-72(copyPDFPage 가 쪽을 clone 해 traversedObjects 열쇠가 원본이 아님), :125-140(ref 는 새 ref 로 한 번만).
// 사용(spike/ 에서): node exp2/pre2-copy-pages.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef } from "./lib/pdflib.mjs";
import { buildRich } from "./lib/rich-pdf.mjs";
import { inChild, isChild, runChild } from "./lib/child.mjs";
import { orphanPages } from "./lib/page-tree.mjs";
import { SPIKE, normText, outDir, pdftotext, writeJson } from "./lib/tools.mjs";
import { loadPdf } from "../../src/engine/load.ts";
import { syntheticBytes } from "../../src/engine/test-support/synthetic-pdf.ts";

const SAVE = { rewrite: true, objectsPerTick: Infinity, updateFieldAppearances: false, addDefaultPage: false };
const N = (s) => PDFName.of(s);

function countType(doc, type) {
  let n = 0;
  for (const [, o] of doc.context.enumerateIndirectObjects()) if (o instanceof PDFDict && o.get(N("Type")) === N(type)) n++;
  return n;
}
function countImages(doc) {
  let n = 0;
  for (const [, o] of doc.context.enumerateIndirectObjects()) if (o?.dict?.get?.(N("Subtype")) === N("Image")) n++;
  return n;
}

async function copyInto(src, indices, perPage) {
  const dest = await PDFDocument.create({ updateMetadata: false });
  const pages = perPage ? (await Promise.all(indices.map((i) => dest.copyPages(src, [i])))).flat() : await dest.copyPages(src, indices);
  for (const p of pages) dest.addPage(p);
  return { dest, pages };
}

async function partGa(dir) {
  const out = {};
  const rich = await buildRich();
  const cases = [
    ["ko-nanumgothic", readFileSync(join(SPIKE, "fixtures/pdf/ko-nanumgothic.pdf")), [0, 0, 0]],
    ["rich", rich.bytes, [...Array(10).keys()]],
  ];
  for (const [name, bytes, indices] of cases) {
    for (const perPage of [false, true]) {
      const src = await loadPdf(bytes, undefined);
      const { dest } = await copyInto(src, indices, perPage);
      const saved = await dest.save(SAVE);
      writeFileSync(join(dir, `ga-${name}-${perPage ? "per-page" : "one-call"}.pdf`), saved);
      out[`${name}/${perPage ? "per-page" : "one-call"}`] = { indices: indices.join(","), bytes: saved.length, fontObjects: countType(dest, "Font"), imageObjects: countImages(dest), objects: dest.context.enumerateIndirectObjects().length };
    }
  }
  return out;
}

/** (나)(다): rich 의 쪽5·6 을 복사(차례 [5,6] 와 [6,5])해 링크 대상을 본다 */
async function partNa(dir, richBytes) {
  const out = {};
  for (const indices of [[5, 6], [6, 5], [5, 6, 7, 8, 9]]) {
    const src = await loadPdf(richBytes, undefined);
    const { dest, pages } = await copyInto(src, indices, false);
    const p5 = pages[indices.indexOf(5)], p6 = pages[indices.indexOf(6)];
    const link = dest.context.lookup(p5.node.lookup(N("Annots"), PDFArray).get(0));
    const target = link.lookup(N("A"), PDFDict).lookup(N("D"), PDFArray).get(0);
    const r = {
      linkTarget: target.toString(), insertedPage6: p6.ref.toString(),
      sameRef: target === p6.ref || target.toString() === p6.ref.toString(),
      sameObject: dest.context.lookup(target) === p6.node,
      targetIsPageDict: dest.context.lookup(target)?.get?.(N("Type")) === N("Page"),
      orphanPageObjects: orphanPages(dest),
      pageObjectsTotal: countType(dest, "Page"),
    };
    // 대안: 복사 전에 원본에서 링크가 가리키는 쪽의 번호를 읽어 두고, 복사 뒤 그 번호의 새 ref 로 바꿔 쓴다
    const srcTarget = src.getPage(5).node.lookup(N("Annots"), PDFArray).lookup(0, PDFDict).lookup(N("A"), PDFDict).lookup(N("D"), PDFArray).get(0);
    const srcIndex = src.getPages().findIndex((p) => p.ref === srcTarget || p.ref.toString() === srcTarget.toString());
    const at = indices.indexOf(srcIndex);
    if (at >= 0) link.lookup(N("A"), PDFDict).lookup(N("D"), PDFArray).set(0, pages[at].ref);
    const saved = await dest.save(SAVE);
    const file = join(dir, `na-${indices.join("-")}-remapped.pdf`);
    writeFileSync(file, saved);
    const re = await loadPdf(saved, undefined);
    const reLink = re.getPage(indices.indexOf(5)).node.lookup(N("Annots"), PDFArray).lookup(0, PDFDict).lookup(N("A"), PDFDict).lookup(N("D"), PDFArray).get(0);
    r.sourceRemap = { srcIndex, resolvedAfterSave: re.getPages().findIndex((p) => p.ref.toString() === reLink.toString()), expected: indices.indexOf(6), orphanPageObjectsAfterSave: orphanPages(re) };
    out[indices.join(",")] = r;
  }
  return out;
}

/** (다-2) 쪽5 하나만 복사해도 링크 대상(쪽6)·묶음 자원 사전(Im5~Im9)이 끌려오는가 — 날바이트·풀어 본 스트림에서 찾는다 */
async function partDrag(rich) {
  const src = await loadPdf(rich.bytes, undefined);
  const { dest } = await copyInto(src, [5], false);
  const out = await dest.save({ ...SAVE, useObjectStreams: false });
  const buf = Buffer.from(out);
  const s = buf.toString("latin1");
  const inflated = [];
  for (const m of s.matchAll(/stream\r?\n/g)) {
    const st = m.index + m[0].length;
    try { inflated.push(inflateSync(buf.subarray(st, s.indexOf("endstream", st))).toString("latin1")); } catch { /* 압축 아님 */ }
  }
  const has = (needle) => s.includes(needle) || inflated.some((t) => t.includes(needle));
  return {
    orphanPageObjects: orphanPages(dest),
    marks: Object.fromEntries(rich.meta.marks.map((m, i) => [i, has(m)])),
    images: Object.fromEntries(rich.meta.images.map((b, i) => [i, buf.indexOf(Buffer.from(b)) >= 0])),
  };
}

async function partRa(richBytes) {
  const out = {};
  for (const [name, bytes] of [["rich", richBytes], ["ko-nanumgothic", readFileSync(join(SPIKE, "fixtures/pdf/ko-nanumgothic.pdf"))]]) {
    const src = await loadPdf(bytes, undefined);
    const s1 = await src.save(SAVE);
    const s2 = await src.save(SAVE);
    const dest = await PDFDocument.create({ updateMetadata: false });
    const pages = await dest.copyPages(src, src.getPageIndices());
    pages.forEach((p) => dest.addPage(p));
    await dest.save(SAVE);
    const s3 = await src.save(SAVE);
    const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
    out[name] = { controlSaveTwiceSame: eq(s1, s2), sameAfterCopy: eq(s2, s3), lengths: [s1.length, s2.length, s3.length] };
  }
  return out;
}

async function partMa(dir) {
  const path = join(SPIKE, "fixtures/pdf/ko-nanumgothic-open.pdf");
  const src = await loadPdf(new Uint8Array(readFileSync(path)), "test1234");
  const { dest } = await copyInto(src, [0], false);
  const saved = await dest.save(SAVE);
  const file = join(dir, "ma-open-copied.pdf");
  writeFileSync(file, saved);
  const got = normText(pdftotext(file));
  const want = normText(pdftotext(path, { password: "test1234" }));
  return { srcDecrypted: src.context.isDecrypted, resultText: got.slice(0, 120), sameAsOriginal: got === want, resultLength: got.length };
}

/** (바) 자식: 합성 문서를 만들어 한 번에 전부 복사 */
async function childBa(job) {
  const pages = Array.from({ length: job.pages }, (_, i) => ({ content: `q 100 0 0 100 50 50 cm /Im${i} Do Q 0 0 m ${i % 190} 10 l S`, uses: [`Im${i}`], compress: i % 2 === 0 }));
  const xobjects = Object.fromEntries(pages.map((_, i) => [`Im${i}`, { kind: "image" }]));
  const bytes = await syntheticBytes({ pages, xobjects });
  const rssBefore = process.resourceUsage().maxRSS * 1024;
  const t0 = performance.now();
  const src = await loadPdf(bytes, undefined);
  const t1 = performance.now();
  const dest = await PDFDocument.create({ updateMetadata: false });
  const copied = await dest.copyPages(src, src.getPageIndices());
  const t2 = performance.now();
  for (const p of copied) dest.addPage(p);
  const t3 = performance.now();
  const saved = await dest.save(SAVE);
  const t4 = performance.now();
  return { pages: job.pages, inputBytes: bytes.length, outputBytes: saved.length, ms: { load: t1 - t0, copyPages: t2 - t1, addPage: t3 - t2, save: t4 - t3 }, rssAfterBuild: rssBefore };
}

async function main() {
  const dir = outDir("pre2");
  const rich = await buildRich();
  writeFileSync(join(dir, "rich.pdf"), rich.bytes);
  const result = {};
  result.ga = await partGa(dir);
  result.na = await partNa(dir, rich.bytes);
  result.drag = await partDrag(rich);
  result.ra = await partRa(rich.bytes);
  result.ma = await partMa(dir);
  result.ba = [];
  for (const pages of [100, 1000]) {
    for (let run = 0; run < 3; run++) {
      const r = await inChild(import.meta.url, { pages }, { timeoutMs: 300_000 });
      result.ba.push(r);
      console.log(`(바) ${pages}쪽 #${run + 1}: ${JSON.stringify(r.ms)} maxRSS ${Math.round(r.selfMaxRss / 2 ** 20)}MiB`);
    }
  }
  writeJson(join(dir, "results.json"), result);
  console.log(JSON.stringify({ ga: result.ga, na: result.na, drag: result.drag, ra: result.ra, ma: result.ma }));
}

if (isChild()) runChild(childBa);
else main();
