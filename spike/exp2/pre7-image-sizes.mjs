// 실험 ⑦ 가장 큰 그림: samples/public 과 fixture 의 모든 그림 XObject(/Subtype /Image)의 /Width × /Height 를 파싱만으로 모은다
// (스트림을 풀지 않는다). 문서마다 자식 프로세스 하나에서 pdf-lib 로 읽고 간접 객체를 훑는다. 인라인 그림(BI)은 XObject 가 아니라 세지 않는다.
// 결과: 문서별 최댓값, 전체 최대·상위 10개, 1,600만·2,500만·5,000만·1억 화소를 넘는 그림 수.
// 사용(spike/ 에서): node exp2/pre7-image-sizes.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFName, PDFNumber, PDFRawStream } from "./lib/pdflib.mjs";
import { inChild, isChild, runChild } from "./lib/child.mjs";
import { allTargets, outDir, writeJson } from "./lib/tools.mjs";
import { loadPdf } from "../../src/engine/load.ts";

const N = (s) => PDFName.of(s);

async function child(job) {
  const doc = await loadPdf(new Uint8Array(readFileSync(job.path)), job.password);
  const ctx = doc.context;
  const num = (v) => { const o = ctx.lookup(v); return o instanceof PDFNumber ? o.asNumber() : null; };
  const images = [];
  let bad = 0;
  for (const [ref, o] of ctx.enumerateIndirectObjects()) {
    if (!(o instanceof PDFRawStream) || o.dict.get(N("Subtype")) !== N("Image")) continue;
    const w = num(o.dict.get(N("Width"))), h = num(o.dict.get(N("Height")));
    if (w === null || h === null) { bad++; continue; }
    images.push({ ref: ref.toString(), w, h, px: w * h, filter: String(o.dict.get(N("Filter")) ?? "") });
  }
  images.sort((a, b) => b.px - a.px);
  return { count: images.length, unreadableSize: bad, top: images.slice(0, 10) };
}

async function main() {
  const dir = outDir("pre7");
  const docs = [];
  for (const t of allTargets()) {
    const r = await inChild(import.meta.url, t, { timeoutMs: 300_000 });
    docs.push({ name: t.name, ...r });
    console.log(`${t.name}: 그림 ${r.count ?? "?"}개 최대 ${r.top?.[0] ? `${r.top[0].w}×${r.top[0].h}=${r.top[0].px}` : "-"}${r.error ? " 오류 " + r.error : ""}`);
  }
  const all = docs.flatMap((d) => (d.top ?? []).map((x) => ({ doc: d.name, ...x })));
  all.sort((a, b) => b.px - a.px);
  const over = Object.fromEntries([16e6, 25e6, 50e6, 100e6].map((t) => [t, all.filter((x) => x.px > t).length]));
  // 주의: 문서마다 상위 10개만 실었으므로 "넘는 수"는 문서당 10개를 넘으면 모자라게 센다 — 그런 문서가 있는지 함께 적는다
  const capped = docs.filter((d) => (d.top ?? []).length === 10 && d.top[9].px > 16e6).map((d) => d.name);
  const summary = { documents: docs.length, totalImages: docs.reduce((n, d) => n + (d.count ?? 0), 0), max: all[0], top10: all.slice(0, 10), over, cappedDocs: capped, errors: docs.filter((d) => d.error).map((d) => `${d.name}: ${d.error}`) };
  writeJson(join(dir, "results.json"), { summary, docs });
  console.log(JSON.stringify(summary, null, 1));
}

if (isChild()) runChild(child);
else main();
