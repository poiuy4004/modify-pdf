// 실험 (c) 감싸기 — 결정 S3(계획 설계 결정 11·12·13, 과제 5 의 감싸기 규칙).
// 표본 전체(fixture + samples/public, 실행 때 센다)의 모든 쪽(20쪽을 넘으면 처음 20쪽)에 쪽 오른쪽 아래 구석 20×20 사각형을
// 감싸 덧붙인다(lib/append.mjs — 짝 없는 Q 사본·열린 BT 닫기·Q 맞추기). 기준 = 같은 문서의 고치지 않은 저장(정규화본 — 2단계에서
// 원본과 같게 보임을 확인한 다시 쓰기). 잰다: 사각형 영역(화소 상자 + 여백 2px) 밖 화소가 기준과 같은가(PDF.js 1배·poppler 72dpi),
// 영역 안이 달라졌는가(사각형이 그려졌는가), contentBalance 가 null 인 쪽 수, 짝 없는 Q 사본을 만든 스트림 수.
// 영역 밖이 다른 쪽은 그 쪽 내용 연산자의 앞뒤를 적는다(원인 조사).
// 사용(spike/ 에서): node exp3/c-wrap.mjs [이름 일부]   (문서 하나 = 자식 프로세스 하나, 한 번에 하나씩)
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { allTargets, inChild, isChild, message, outDir, readBytes, runChild, writeJson } from "./lib/tools.mjs";
import { appendWrapped, num } from "./lib/append.mjs";
import { openPdfjs, pdfjsDraw } from "./lib/pdfjs-render.mjs";
import { diffOutside, pixelBox, popplerRange, scaleBox, takePpm } from "./lib/region.mjs";
import { PDFArray, PDFStream } from "../exp2/lib/pdflib.mjs";
import { openDocument } from "../../src/engine/open.ts";
import { normalizeDocument, saveRewrite } from "../../src/engine/rewrite.ts";
import { rewritePipeline } from "../../src/engine/build.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { iterateContentOps } from "../../src/engine/content-tokens.ts";
import { decodeCapped } from "../../src/engine/scan-decode.ts";
import { N } from "../../src/engine/pdf-name.ts";

const NOW = new Date("2026-12-13T00:00:00Z");
const MAX_PAGES = 20;
const SIDE = 20;
const SID = "a";

/** 쪽 오른쪽 아래 구석(보이는 영역 기준, 돌리기 전) 20×20 사각형 — PDF 사용자 공간 [x0,y0,x1,y1] */
const cornerRect = (box) => [box[2] - SIDE, box[1], box[2], box[1] + SIDE];

function drawCorner(pdf, leaf, geom) {
  const [x0, y0] = cornerRect(geom.box);
  return appendWrapped(pdf, leaf, () => `q 1 0 0 rg 0 0 1 RG 1 w ${num(x0)} ${num(y0)} ${SIDE} ${SIDE} re B Q`);
}

/** 쪽 내용 연산자 이름(이어 붙인 스트림들) — 원인 조사용으로 앞 12개·뒤 12개 */
function opsAround(pdf, leaf) {
  const c = pdf.context;
  const contents = c.lookup(leaf.get(N("Contents")));
  const list = contents instanceof PDFArray ? contents.asArray().map((x) => c.lookup(x)) : [contents];
  const names = [];
  for (const s of list) {
    if (!(s instanceof PDFStream)) continue;
    try {
      for (const op of iterateContentOps(decodeCapped(s, 64 * 1024 * 1024))) names.push(op.op);
    } catch (e) {
      names.push(`<읽기 실패: ${message(e).slice(0, 60)}>`);
    }
  }
  return { count: names.length, head: names.slice(0, 12), tail: names.slice(-12) };
}

async function child(job) {
  const bytes = readBytes(job.path);
  const doc = await openDocument(bytes, job.password);
  const n = doc.pages.length;
  const last = Math.min(n, MAX_PAGES);
  const sources = new Map([[SID, doc]]);
  const state = createDocState({ id: SID, name: "", byteLength: bytes.length, pageCount: n });
  const norm = await normalizeDocument(doc, { now: NOW });
  const { pdf, report } = await rewritePipeline(sources, state, NOW);
  const appends = [];
  for (let i = 0; i < last; i++) appends.push(drawCorner(pdf, pdf.context.lookup(report.rebuilt.kept[i]), doc.pages[i]));
  const out = await saveRewrite(pdf);

  const normPath = join(job.dir, `${job.slot}-norm.pdf`), outPath = join(job.dir, `${job.slot}-out.pdf`);
  writeFileSync(normPath, norm);
  writeFileSync(outPath, out);
  const pages = [];
  const a = await openPdfjs(norm), b = await openPdfjs(out);
  let pa, pb;
  try {
    pa = popplerRange(normPath, 1, last, join(job.dir, `${job.slot}-pn`));
    pb = popplerRange(outPath, 1, last, join(job.dir, `${job.slot}-po`));
    for (let i = 0; i < last; i++) {
      const geom = doc.pages[i];
      const row = { page: i + 1, rotate: geom.rotation, userUnit: geom.userUnit, append: appends[i] };
      try {
        const ia = await pdfjsDraw(a.pdf, i + 1), ib = await pdfjsDraw(b.pdf, i + 1);
        const box = pixelBox(ia.viewport, cornerRect(geom.box));
        row.pdfjs = diffOutside(ia, ib, box);
        row.pixelBox = box;
        const qa = takePpm(pa.files.get(i + 1)), qb = takePpm(pb.files.get(i + 1));
        row.poppler = diffOutside(qa, qb, scaleBox(box, ia, qa));
      } catch (e) {
        row.error = message(e).slice(0, 200);
      }
      if (row.pdfjs?.outside || row.poppler?.outside) row.ops = opsAround(pdf, pdf.context.lookup(report.rebuilt.kept[i]));
      pages.push(row);
    }
  } finally {
    await a.close();
    await b.close();
    for (const p of [pa, pb]) for (const f of p?.files.values() ?? []) rmSync(f, { force: true });
    rmSync(normPath, { force: true });
    rmSync(outPath, { force: true });
  }
  return { pageCount: n, checked: last, popplerStderr: [pa?.stderr, pb?.stderr].filter(Boolean).map((s) => s.slice(0, 200)), pages };
}

async function main() {
  const dir = outDir("c");
  const filter = process.argv[2];
  const targets = allTargets().filter((t) => !filter || t.name.includes(filter));
  console.log(`표본 ${targets.length}개`);
  const results = [];
  let slot = 0;
  for (const t of targets) {
    const r = await inChild(import.meta.url, { ...t, dir, slot: slot++ }, { timeoutMs: 1_200_000 });
    results.push({ name: t.name, ...r });
    if (r.error) { console.log(`${t.name}: 오류 ${r.error}`); continue; }
    const bad = r.pages.filter((p) => p.error || p.pdfjs?.outside || p.poppler?.outside || p.pdfjs?.sizeMismatch || p.poppler?.sizeMismatch);
    const nul = r.pages.filter((p) => !p.append.ok).length;
    const exq = r.pages.reduce((s, p) => s + p.append.excessStreams, 0);
    const drawn = r.pages.filter((p) => p.pdfjs?.inside > 0 && p.poppler?.inside > 0).length;
    console.log(`${t.name}: ${r.checked}/${r.pageCount}쪽 영역 밖 다름 ${bad.length} 감싸기 불가(null) ${nul} 짝 없는 Q 사본 ${exq} 사각형 보임 ${drawn} maxRSS ${Math.round((r.selfMaxRss ?? 0) / 2 ** 20)}MiB`);
  }
  writeJson(join(dir, filter ? `results-${filter.replace(/[^\w.-]/g, "_")}.json` : "results.json"), results);
}

if (isChild()) runChild(child);
else main();
