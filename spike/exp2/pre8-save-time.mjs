// 실험 ⑧ 새로 읽어 저장하는 시간: loadPdf → (쪽 하나 삭제 = ①(A) 한 층 다시 쓰기 + ③ 자원 사전 정리·빈 껍데기·닿는 것만 남기기) → save.
// 단계별 시간과 최대 RSS 를 3번씩(한 번에 자식 프로세스 하나). 대상: samples/public/kostat-lib-000000001921.pdf(22,889,810바이트·777쪽),
// 3,000쪽·100쪽 합성 문서(src/engine/test-support/synthetic-pdf.ts 의 syntheticBytes). 저장 옵션은 엔진 build.ts 와 같다.
// 나누기: 같은 문서에서 쪽 하나짜리 파일 하나를 만드는 시간(원본 바이트에서 새로 읽기부터 저장까지)을 앞 5쪽에 대해 잰다.
// 사용(spike/ 에서): node exp2/pre8-save-time.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inChild, isChild, runChild } from "./lib/child.mjs";
import { flatRewrite } from "./lib/page-tree.mjs";
import { shellOrphanPages, sweepUnreachable } from "./lib/sweep.mjs";
import { pruneSharedResources, sharedResourceDicts } from "./lib/prune.mjs";
import { ROOT, outDir, writeJson } from "./lib/tools.mjs";
import { loadPdf } from "../../src/engine/load.ts";
import { syntheticBytes } from "../../src/engine/test-support/synthetic-pdf.ts";

const SAVE = { rewrite: true, objectsPerTick: Infinity, updateFieldAppearances: false, addDefaultPage: false };

async function inputBytes(job) {
  if (job.path) return new Uint8Array(readFileSync(job.path));
  const pages = Array.from({ length: job.synthetic }, (_, i) => ({ content: `q 100 0 0 100 50 50 cm /Im${i} Do Q 0 0 m ${i % 190} 10 l S`, uses: [`Im${i}`], compress: i % 2 === 0 }));
  return syntheticBytes({ pages, xobjects: Object.fromEntries(pages.map((_, i) => [`Im${i}`, { kind: "image" }])) });
}

/** 한 번 저장: keep = 남길 쪽 번호 목록을 만드는 함수 */
async function oneSave(bytes, keepOf) {
  const ms = {};
  let t = performance.now();
  const lap = (k) => { const now = performance.now(); ms[k] = Math.round((now - t) * 10) / 10; t = now; };
  const doc = await loadPdf(bytes, undefined);
  lap("load");
  const shared = sharedResourceDicts(doc);
  const order = keepOf(doc.getPageCount());
  flatRewrite(doc, order);
  lap("rewrite");
  const prune = pruneSharedResources(doc, shared);
  lap("prune");
  shellOrphanPages(doc);
  const sweep = sweepUnreachable(doc);
  lap("sweep");
  const out = await doc.save(SAVE);
  lap("save");
  ms.total = Math.round(Object.values(ms).reduce((a, b) => a + b, 0) * 10) / 10;
  return { ms, outBytes: out.length, objects: sweep, prunedNames: prune.pruned, unreadable: prune.unreadable.length, out };
}

async function child(job) {
  const t0 = performance.now();
  const bytes = await inputBytes(job);
  const buildMs = Math.round(performance.now() - t0);
  const rssAfterInput = process.resourceUsage().maxRSS * 1024;
  if (job.mode === "delete") {
    const r = await oneSave(bytes, (n) => [...Array(n).keys()].filter((i) => i !== 0));
    if (job.keep) writeFileSync(job.keep, r.out);
    delete r.out;
    return { inputBytes: bytes.length, buildMs, rssAfterInput, ...r };
  }
  // split: 앞 5쪽 각각을 쪽 하나짜리 파일로
  const files = [];
  for (let i = 0; i < 5; i++) {
    const r = await oneSave(bytes, () => [i]);
    files.push({ page: i, ms: r.ms, outBytes: r.outBytes });
  }
  return { inputBytes: bytes.length, buildMs, rssAfterInput, files };
}

async function main() {
  const dir = outDir("pre8");
  const targets = [
    { name: "kostat-lib-000000001921", path: join(ROOT, "samples/public/kostat-lib-000000001921.pdf") },
    { name: "synthetic-3000", synthetic: 3000 },
    { name: "synthetic-100", synthetic: 100 },
  ];
  const results = [];
  for (const t of targets) {
    for (let run = 1; run <= 3; run++) {
      const r = await inChild(import.meta.url, { ...t, mode: "delete", keep: run === 1 ? join(dir, `${t.name}-del0.pdf`) : null }, { timeoutMs: 600_000 });
      results.push({ target: t.name, mode: "delete", run, ...r });
      console.log(`${t.name} 삭제 #${run}: ${JSON.stringify(r.ms ?? r.error)} 입력 ${r.inputBytes} 결과 ${r.outBytes} 객체 ${JSON.stringify(r.objects)} maxRSS ${Math.round((r.selfMaxRss ?? 0) / 2 ** 20)}MiB (감시 ${Math.round((r.watchedMaxRss ?? 0) / 2 ** 20)}MiB)`);
    }
    const s = await inChild(import.meta.url, { ...t, mode: "split" }, { timeoutMs: 600_000 });
    results.push({ target: t.name, mode: "split", ...s });
    console.log(`${t.name} 나누기 파일 하나: ${(s.files ?? []).map((f) => f.ms.total).join(", ")} ms ${s.error ?? ""} maxRSS ${Math.round((s.selfMaxRss ?? 0) / 2 ** 20)}MiB`);
  }
  writeJson(join(dir, "results.json"), results);
}

if (isChild()) runChild(child);
else main();
