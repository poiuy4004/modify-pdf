// 실험 ⑤ 구조 정보·쪽 이름표: rich 에서 쪽3 을 지운 뒤(①의 (A) 다시 쓰기)
// (A) /StructTreeRoot·/MarkInfo 를 카탈로그에서 통째로 뺀다 (B) /Pg 가 지운 쪽인 요소와 /ParentTree 의 그 쪽 항목만 뺀다(lib/struct-prune.mjs).
// 두 결과 모두 빈 껍데기 + 닿는 것만 남기기(③)까지 한다. 쪽 이름표(/PageLabels)는 두 결과에서 지운다(스펙 5.2).
// 잰다: 세 뷰어(poppler·macOS·PDF.js)에서 열리는가(쪽 수, 그림이 A↔B 같음), (B) 에서 지운 쪽 객체가 구조 트리에서 닿지 않는가,
// samples/public·fixture 가운데 카탈로그에 /StructTreeRoot 가 있는 표본(개수를 센다)에서 (B) 가 예외 없이 도는가(쪽0 을 지움, 2쪽 이상만).
// 사용(spike/ 에서): node exp2/pre5-structure.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDict, PDFName } from "./lib/pdflib.mjs";
import { buildRich } from "./lib/rich-pdf.mjs";
import { inChild, isChild, runChild } from "./lib/child.mjs";
import { flatRewrite } from "./lib/page-tree.mjs";
import { reachable, shellOrphanPages, sweepUnreachable } from "./lib/sweep.mjs";
import { pruneStructTree, reachableFrom } from "./lib/struct-prune.mjs";
import { pdfjsClose, pdfjsCompare, pdfjsOpen } from "./lib/pdfjs-stage.mjs";
import { allTargets, compareMac, comparePoppler, message, outDir, pdfinfoPages, rel, writeJson } from "./lib/tools.mjs";
import { loadPdf } from "../../src/engine/load.ts";

const SAVE = { rewrite: true, objectsPerTick: Infinity, updateFieldAppearances: false, addDefaultPage: false };
const N = (s) => PDFName.of(s);

async function make(bytes, password, order, which) {
  const t0 = performance.now();
  const doc = await loadPdf(bytes, password);
  const all = doc.getPages().map((p) => p.ref);
  const deletedRefs = all.filter((_, i) => !order.includes(i));
  flatRewrite(doc, order);
  doc.catalog.delete(N("PageLabels"));
  const info = { which };
  if (which === "A") { doc.catalog.delete(N("StructTreeRoot")); doc.catalog.delete(N("MarkInfo")); }
  else info.prune = pruneStructTree(doc, deletedRefs);
  info.shelled = shellOrphanPages(doc);
  info.sweep = sweepUnreachable(doc);
  const root = doc.catalog.get(N("StructTreeRoot"));
  if (root) {
    const fromStruct = reachableFrom(doc.context, root);
    info.deletedReachableFromStruct = deletedRefs.filter((r) => fromStruct.has(r.toString())).length;
  }
  const all2 = reachable(doc);
  info.deletedReachableAtAll = deletedRefs.filter((r) => all2.has(r.toString())).length; // 책갈피·링크 등 다른 길(껍데기)로도 닿는 수 — 참고
  info.ms = Math.round(performance.now() - t0);
  return { bytes: await doc.save(SAVE), info };
}

async function child(job) {
  const bytes = new Uint8Array(readFileSync(job.path));
  const probe = await loadPdf(bytes, job.password);
  const hasStruct = probe.catalog.lookup(N("StructTreeRoot")) instanceof PDFDict;
  const n = probe.getPageCount();
  if (!job.always && (!hasStruct)) return { name: job.name, hasStruct, pages: n };
  if (n < 2) return { name: job.name, hasStruct, pages: n, skip: "1쪽 문서(지울 쪽 없음)" };
  const order = job.order ?? [...Array(n).keys()].filter((i) => i !== 0);
  const out = { name: job.name, hasStruct, pages: n, results: {} };
  for (const w of job.both ? ["A", "B"] : ["B"]) {
    try {
      const r = await make(bytes, job.password, order, w);
      const f = join(job.dir, `${w}.pdf`);
      writeFileSync(f, r.bytes);
      out.results[w] = { ...r.info, file: rel(f), popplerPages: pdfinfoPages(f) };
      // 다시 읽어도 되는가(pdf-lib)
      const re = await loadPdf(r.bytes, undefined);
      out.results[w].reloadPages = re.getPageCount();
    } catch (e) {
      out.results[w] = { error: message(e) };
    }
  }
  if (job.both && out.results.A?.file && out.results.B?.file) {
    const fa = join(job.dir, "A.pdf"), fb = join(job.dir, "B.pdf");
    const k = Math.min(order.length, 9);
    out.popplerAB = comparePoppler(fa, fb, Array.from({ length: k }, (_, i) => [i + 1, i + 1]), job.dir).map((x) => x.same);
    out.macAB = compareMac(fa, fb, k, job.dir);
    out.macAB = { aPages: out.macAB.aPages, bPages: out.macAB.bPages, same: out.macAB.pages?.map((p) => p.same), error: out.macAB.error };
  }
  return out;
}

async function main() {
  const dir = outDir("pre5");
  const rich = await buildRich();
  const richPath = join(dir, "rich.pdf");
  writeFileSync(richPath, rich.bytes);
  const jobs = [{ name: "rich-del3", path: richPath, order: [0, 1, 2, 4, 5, 6, 7, 8, 9], always: true, both: true }, ...allTargets()];
  await pdfjsOpen();
  const all = [];
  try {
    for (const j of jobs) {
      const d = outDir("pre5", j.name.replace(/[/]/g, "_"));
      const r = await inChild(import.meta.url, { ...j, dir: d }, { timeoutMs: 600_000 });
      if (j.both && r.results?.A?.file && r.results?.B?.file) {
        const res = await pdfjsCompare(join(d, "A.pdf"), join(d, "B.pdf"), 9);
        r.pdfjsAB = { pageCount: res.pageCount, pageCountB: res.pageCountB, same: res.pages?.map((p) => p.same || !!p.sameOnRetry), error: res.error ?? res.openError };
      }
      all.push(r);
      if (r.results || r.error) console.log(`${j.name}: ${JSON.stringify(r.results ?? r.error)} ${r.popplerAB ? `poppler A=B ${JSON.stringify(r.popplerAB)} mac ${JSON.stringify(r.macAB)} pdfjs ${JSON.stringify(r.pdfjsAB)}` : ""}`);
      else if (r.skip) console.log(`${j.name}: 건너뜀 — ${r.skip}`);
    }
  } finally {
    await pdfjsClose();
  }
  const tagged = all.filter((r) => r.hasStruct);
  const ok = tagged.filter((r) => r.results?.B && !r.results.B.error && r.results.B.deletedReachableFromStruct === 0 && r.results.B.popplerPages === r.pages - 1);
  console.log(`구조 트리 있는 표본(rich 포함): ${tagged.length}개, (B) 예외 없음+지운 쪽 닿지 않음+poppler 쪽 수 맞음: ${ok.length}개, 건너뜀 ${tagged.filter((r) => r.skip).length}개`);
  writeJson(join(dir, "results.json"), all);
}

if (isChild()) runChild(child);
else main();
