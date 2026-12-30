// 실험 (c) 보충 — contentBalance 가 null 인 쪽(스트림 경계가 토큰 한가운데)을 "스트림을 이어 붙인 한 내용"으로 읽어 균형을 세면
// 감쌀 수 있는가(과제 5 가 이 길을 넣을지 정하는 근거). 대상: (c) 에서 null 이 나온 두 쪽.
// 한 일: 쪽 내용 스트림을 모두 풀어 "\n" 으로 이어 붙여 iterateContentOps 로 읽고 q/Q·BT/ET 균형과 짝 없는 Q 수를 센다.
// 짝 없는 Q 가 없으면(있으면 멈추고 적는다) /Contents 를 [q, …원래, (ET)+Q×(1+깊이)+사각형] 으로 바꿔(원래 스트림 객체는 그대로)
// (c) 와 같은 20×20 구석 사각형을 그리고, 고치지 않은 저장(정규화본)과 영역 밖 화소를 PDF.js 1배·poppler 72dpi(-cropbox)로 비교한다.
// 비교를 위해 스트림을 하나씩 읽는 앱의 contentBalance 결과도 함께 적는다.
// 사용(spike/ 에서): node exp3/e-concat-balance.mjs
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { allTargets, inChild, isChild, message, outDir, readBytes, runChild, writeJson } from "./lib/tools.mjs";
import { num } from "./lib/append.mjs";
import { openPdfjs, pdfjsDraw } from "./lib/pdfjs-render.mjs";
import { diffOutside, pixelBox, popplerRange, scaleBox, takePpm } from "./lib/region.mjs";
import { PDFArray, PDFStream } from "../exp2/lib/pdflib.mjs";
import { openDocument } from "../../src/engine/open.ts";
import { normalizeDocument, saveRewrite } from "../../src/engine/rewrite.ts";
import { rewritePipeline } from "../../src/engine/build.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { contentBalance } from "../../src/engine/build-flatten-geom.ts";
import { iterateContentOps } from "../../src/engine/content-tokens.ts";
import { decodeCapped } from "../../src/engine/scan-decode.ts";
import { N } from "../../src/engine/pdf-name.ts";

const NOW = new Date("2026-12-13T00:00:00Z");
const SIDE = 20;
const TARGETS = [["public/foreigninvestment-au-kor.pdf", 1], ["public/nyc-tlc-covid-testing-korean.pdf", 1]];

/** 이어 붙인 내용의 균형: { depth, openText, excessQ, ops } (읽기 실패면 error) */
function concatBalance(streams) {
  const parts = streams.map((s) => decodeCapped(s, 64 * 1024 * 1024));
  const total = parts.reduce((n, p) => n + p.length + 1, 0);
  const joined = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { joined.set(p, at); at += p.length; joined[at++] = 0x0a; }
  let depth = 0, text = false, excessQ = 0, ops = 0;
  for (const op of iterateContentOps(joined)) {
    ops++;
    if (op.op === "q") depth++;
    else if (op.op === "Q" && depth > 0) depth--;
    else if (op.op === "Q") excessQ++;
    else if (op.op === "BT") text = true;
    else if (op.op === "ET") text = false;
  }
  return { depth, openText: text, excessQ, ops, bytes: joined.length };
}

async function child(job) {
  const bytes = readBytes(job.path);
  const doc = await openDocument(bytes, job.password);
  const i = job.page - 1;
  const state = createDocState({ id: "a", name: "", byteLength: bytes.length, pageCount: doc.pages.length });
  const norm = await normalizeDocument(doc, { now: NOW });
  const { pdf, report } = await rewritePipeline(new Map([["a", doc]]), state, NOW);
  const c = pdf.context;
  const leaf = c.lookup(report.rebuilt.kept[i]);
  const looked = c.lookup(leaf.get(N("Contents")));
  const list = looked instanceof PDFArray ? looked.asArray() : [leaf.get(N("Contents"))];
  const streams = list.map((x) => c.lookup(x)).filter((s) => s instanceof PDFStream);
  const perStream = contentBalance(list.map((x) => c.lookup(x)));
  let bal;
  try { bal = concatBalance(streams); } catch (e) { return { streams: list.length, perStreamNull: perStream === null, concatError: message(e) }; }
  const row = { streams: list.length, perStreamNull: perStream === null, concat: bal };
  if (bal.excessQ > 0) return { ...row, stopped: "이어 붙인 내용에 짝 없는 Q 가 있다 — 이 실험은 그 경우를 다루지 않는다" };
  const box = doc.pages[i].box;
  const rect = [box[2] - SIDE, box[1], box[2], box[1] + SIDE];
  const head = c.register(c.stream("q\n"));
  const tail = c.register(c.stream(`\n${bal.openText ? "ET\n" : ""}${"Q\n".repeat(1 + bal.depth)}q 1 0 0 rg 0 0 1 RG 1 w ${num(rect[0])} ${num(rect[1])} ${SIDE} ${SIDE} re B Q\n`));
  leaf.set(N("Contents"), c.obj([head, ...list, tail]));
  const out = await saveRewrite(pdf);
  const np = join(job.dir, `e${job.slot}-norm.pdf`), op = join(job.dir, `e${job.slot}-out.pdf`);
  writeFileSync(np, norm);
  writeFileSync(op, out);
  const a = await openPdfjs(norm), b = await openPdfjs(out);
  try {
    const ia = await pdfjsDraw(a.pdf, job.page), ib = await pdfjsDraw(b.pdf, job.page);
    const pbox = pixelBox(ia.viewport, rect);
    row.pdfjs = diffOutside(ia, ib, pbox);
    const pa = popplerRange(np, job.page, job.page, join(job.dir, `e${job.slot}-pn`));
    const pb = popplerRange(op, job.page, job.page, join(job.dir, `e${job.slot}-po`));
    const qa = takePpm(pa.files.get(job.page)), qb = takePpm(pb.files.get(job.page));
    row.poppler = diffOutside(qa, qb, scaleBox(pbox, ia, qa));
  } finally {
    await a.close();
    await b.close();
    rmSync(np, { force: true });
    rmSync(op, { force: true });
  }
  return row;
}

async function main() {
  const dir = outDir("e");
  const byName = new Map(allTargets().map((t) => [t.name, t]));
  const results = [];
  let slot = 0;
  for (const [name, page] of TARGETS) {
    const r = await inChild(import.meta.url, { ...byName.get(name), page, dir, slot: slot++ }, { timeoutMs: 300_000 });
    results.push({ name, page, ...r });
    console.log(`${name} ${page}쪽: 스트림 ${r.streams} 하나씩 null ${r.perStreamNull} 이어 붙임 ${JSON.stringify(r.concat ?? r.concatError)} ${r.stopped ?? ""} PDF.js 영역 밖 ${r.pdfjs?.outside} 안 ${r.pdfjs?.inside} poppler 영역 밖 ${r.poppler?.outside} 안 ${r.poppler?.inside} ${r.error ?? ""}`);
  }
  writeJson(join(dir, "results.json"), results);
}

if (isChild()) runChild(child);
else main();
