// 2단계 성능 재기(스펙 6.3)의 준비와 엔진 쪽 수치(Node).
//  1) 화면 재기에 쓸 합성 문서 verification-out/perf/perf-3000.pdf·perf-100.pdf 를 만든다(이미 있으면 그대로, --regen 이면 새로).
//  2) 엔진 수치: 문서마다 열기(openDocument)·정규화본(normalizeDocument — 화면이 그리는 것, 과제 2b)·쪽 하나 지운 저장(3회)의 시간.
// 화면 수치(편집 반영·끌기·저장의 웹 워커 시간)는 preview 에 Playwright 로 붙어 따로 잰다(docs/verification/stage2.md).
// 사용: node scripts/perf-stage2.mjs [--regen] [추가 PDF 경로...]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { PDFDocument, StandardFonts, rgb } from "@cantoo/pdf-lib";
import { createDocState } from "../src/core/doc-state.ts";
import { deletePages } from "../src/core/page-ops.ts";
import { buildDocument } from "../src/engine/build.ts";
import { openDocument } from "../src/engine/open.ts";
import { normalizeDocument } from "../src/engine/rewrite.ts";

const OUT = resolve(import.meta.dirname, "../verification-out/perf");
const RUNS = 3;

/** 쪽마다 글자 몇 줄과 색 상자 하나가 있는 A4 문서(글꼴은 한 번만 넣는다) */
async function makeSynthetic(pages) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([595, 842]);
    page.drawRectangle({ x: 60, y: 600, width: 200, height: 120, color: rgb((i % 7) / 7, 0.4, 0.6) });
    page.drawText(`Synthetic page ${i} of ${pages}`, { x: 60, y: 760, size: 28, font });
    for (let l = 0; l < 12; l++) page.drawText(`Line ${l + 1} on page ${i}: the quick brown fox jumps over the lazy dog.`, { x: 60, y: 560 - l * 24, size: 12, font });
  }
  return doc.save();
}

async function ensureDocs(regen) {
  mkdirSync(OUT, { recursive: true });
  const made = [];
  for (const n of [3000, 100]) {
    const path = join(OUT, `perf-${n}.pdf`);
    if (regen || !existsSync(path)) writeFileSync(path, await makeSynthetic(n));
    made.push(path);
  }
  return made;
}

const ms = (t0) => Math.round(performance.now() - t0);

async function measure(path) {
  const bytes = new Uint8Array(readFileSync(path));
  let t0 = performance.now();
  const doc = await openDocument(bytes);
  const open = ms(t0);
  t0 = performance.now();
  await normalizeDocument(doc);
  const normalize = ms(t0);
  const state = createDocState({ id: "p", name: basename(path), byteLength: bytes.length, pageCount: doc.pages.length });
  const edited = deletePages(state, [state.order[0]]);
  const saves = [];
  for (let i = 0; i < RUNS; i++) {
    t0 = performance.now();
    await buildDocument(new Map([["p", doc]]), edited);
    saves.push(ms(t0));
  }
  return { file: basename(path), bytes: bytes.length, pages: doc.pages.length, openMs: open, normalizeMs: normalize, deleteOneSaveMs: saves };
}

async function main() {
  const args = process.argv.slice(2);
  const docs = [...(await ensureDocs(args.includes("--regen"))), ...args.filter((a) => !a.startsWith("--"))];
  const results = [];
  for (const path of docs) {
    const r = await measure(path);
    results.push(r);
    console.log(`${r.file} (${r.pages}쪽, ${(r.bytes / 2 ** 20).toFixed(1)}MB): 열기 ${r.openMs}ms · 정규화본 ${r.normalizeMs}ms · 쪽 하나 지운 저장 ${r.deleteOneSaveMs.join("/")}ms`);
  }
  const rss = Math.round(process.resourceUsage().maxRSS / 1024);
  console.log(`최대 RSS ${rss} MiB (Node ${process.version})`);
  writeFileSync(join(OUT, "engine-perf.json"), JSON.stringify({ node: process.version, maxRssMiB: rss, results }, null, 2));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.stack : e);
  process.exitCode = 1;
});
