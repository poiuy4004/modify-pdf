// 실험 (d) 형광펜 모양 — 결정 S4(과제 8 의 HIGHLIGHT_ALPHA).
// 글자가 있는 한 쪽(fixture ko-nanumgothic.pdf 1쪽 — 다시 쓰기 상태)의 첫 글자 줄에 /Highlight 주석을 넣는다. 모양 스트림(/AP /N)은
// 노랑(1 1 0 rg) 사각형, 그래픽 상태 /BM /Multiply 와 /ca·/CA 를 0.3·0.5·1.0 셋으로. 대조군으로 /BM /Normal 0.5·1.0 도 만든다
// (섞기 판정 방법이 맞는지 보려고 — 곱하기를 따르지 않으면 1.0 에서 글자가 노랑에 덮인다).
// 잰다(PDF.js Node 1배·poppler 72dpi, 주석 영역 화소 상자를 1px 줄인 안쪽):
//  - 글자 화소: 주석 없는 그림에서 밝기((R+G+B)/3) < 64 인 화소 → 주석 있는 그림에서 밝기의 평균·최댓값
//  - 바탕 화소: 주석 없는 그림에서 밝기 ≥ 250 인 화소 → 주석 있는 그림에서 RGB 평균
// 사용(spike/ 에서): node exp3/d-highlight.mjs
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { SPIKE, outDir, readBytes, round1, writeJson, popplerRender } from "./lib/tools.mjs";
import { openPdfjs, pdfjsDraw, pdfjsText } from "./lib/pdfjs-render.mjs";
import { pixelBox, scaleBox } from "./lib/region.mjs";
import { PDFArray, PDFName } from "../exp2/lib/pdflib.mjs";
import { openDocument } from "../../src/engine/open.ts";
import { normalizeDocument, saveRewrite } from "../../src/engine/rewrite.ts";
import { rewritePipeline } from "../../src/engine/build.ts";
import { createDocState } from "../../src/core/doc-state.ts";
import { num } from "./lib/append.mjs";
import { N } from "../../src/engine/pdf-name.ts";

const NOW = new Date("2026-12-13T00:00:00Z");
const FILE = join(SPIKE, "fixtures/pdf/ko-nanumgothic.pdf");
const CASES = [
  { id: "multiply-0.3", bm: "Multiply", alpha: 0.3 },
  { id: "multiply-0.5", bm: "Multiply", alpha: 0.5 },
  { id: "multiply-1.0", bm: "Multiply", alpha: 1 },
  { id: "normal-0.5", bm: "Normal", alpha: 0.5 },
  { id: "normal-1.0", bm: "Normal", alpha: 1 },
];

/** 첫 글자 조각(빈 것 제외)의 사각형: 글자 크기 h 로 아래 0.25h·위 1.0h */
async function firstLineRect(bytes) {
  const items = (await pdfjsText(bytes, 1)).filter((i) => "str" in i && i.str.trim().length > 0);
  const it = items[0];
  const [, , , , e, f] = it.transform;
  const h = it.height || Math.hypot(it.transform[2], it.transform[3]);
  return { rect: [e - 1, f - 0.25 * h, e + it.width + 1, f + 1.0 * h], text: it.str };
}

async function withHighlight(doc, rect, { bm, alpha }) {
  const sources = new Map([["a", doc]]);
  const state = createDocState({ id: "a", name: "", byteLength: doc.original.length, pageCount: doc.pages.length });
  const { pdf, report } = await rewritePipeline(sources, state, NOW);
  const c = pdf.context;
  const leaf = c.lookup(report.rebuilt.kept[0]);
  const [x0, y0, x1, y1] = rect;
  const ap = c.register(c.stream(`/MPAg0 gs 1 1 0 rg ${num(x0)} ${num(y0)} ${num(x1 - x0)} ${num(y1 - y0)} re f`, {
    Type: "XObject", Subtype: "Form", BBox: rect,
    Resources: { ExtGState: { MPAg0: { Type: "ExtGState", BM: bm, ca: alpha, CA: alpha } } },
  }));
  const annot = c.register(c.obj({
    Type: "Annot", Subtype: "Highlight", Rect: rect, QuadPoints: [x0, y1, x1, y1, x0, y0, x1, y0],
    C: [1, 1, 0], F: 4, AP: { N: ap },
  }));
  const annots = c.lookup(leaf.get(N("Annots")));
  if (annots instanceof PDFArray) annots.push(annot);
  else leaf.set(PDFName.of("Annots"), c.obj([annot]));
  return saveRewrite(pdf);
}

const bright = (d, i) => (d[i] + d[i + 1] + d[i + 2]) / 3;

/** 기준 그림(주석 없음)의 글자·바탕 화소를 골라 주석 있는 그림에서 잰다 */
function measure(base, img, box) {
  const [bx0, by0, bx1, by1] = [box[0] + 1, box[1] + 1, box[2] - 1, box[3] - 1];
  let gN = 0, gSum = 0, gMax = 0, bN = 0;
  const bRGB = [0, 0, 0];
  for (let y = Math.max(0, by0); y <= Math.min(base.height - 1, by1); y++) {
    for (let x = Math.max(0, bx0); x <= Math.min(base.width - 1, bx1); x++) {
      const i = (y * base.width + x) * base.channels, j = (y * img.width + x) * img.channels;
      const b0 = bright(base.data, i);
      if (b0 < 64) { gN++; const v = bright(img.data, j); gSum += v; gMax = Math.max(gMax, v); }
      else if (b0 >= 250) { bN++; for (let k = 0; k < 3; k++) bRGB[k] += img.data[j + k]; }
    }
  }
  return { glyphPixels: gN, glyphMean: round1(gSum / gN), glyphMax: round1(gMax), backgroundPixels: bN, backgroundRGB: bRGB.map((s) => round1(s / bN)) };
}

async function main() {
  const dir = outDir("d");
  const doc = await openDocument(readBytes(FILE));
  const base = await normalizeDocument(doc, { now: NOW });
  const { rect, text } = await firstLineRect(base);
  const basePath = join(dir, "base.pdf");
  writeFileSync(basePath, base);
  const b = await openPdfjs(base);
  const baseImg = await pdfjsDraw(b.pdf, 1);
  await b.close();
  const box = pixelBox(baseImg.viewport, rect, 0);
  const basePop = popplerRender(basePath, 1, join(dir, "base-p"));
  const popBox = scaleBox(box, baseImg, basePop, 0);
  const results = { file: "fixture/ko-nanumgothic.pdf", page: 1, text, rect, pixelBox: box, cases: [] };
  results.baseline = { pdfjs: measure(baseImg, baseImg, box), poppler: measure(basePop, basePop, popBox) };
  for (const c of CASES) {
    const bytes = await withHighlight(doc, rect, c);
    const path = join(dir, `${c.id}.pdf`);
    writeFileSync(path, bytes);
    const o = await openPdfjs(bytes);
    const img = await pdfjsDraw(o.pdf, 1);
    const annots = (await (await o.pdf.getPage(1)).getAnnotations()).map((a) => a.subtype);
    await o.close();
    const pop = popplerRender(path, 1, join(dir, `${c.id}-p`));
    const row = { ...c, annots, pdfjs: measure(baseImg, img, box), poppler: measure(basePop, pop, popBox) };
    results.cases.push(row);
    console.log(`${c.id}: PDF.js 글자 평균 ${row.pdfjs.glyphMean}(최대 ${row.pdfjs.glyphMax}) 바탕 ${row.pdfjs.backgroundRGB} | poppler 글자 평균 ${row.poppler.glyphMean}(최대 ${row.poppler.glyphMax}) 바탕 ${row.poppler.backgroundRGB} | 주석 ${annots}`);
  }
  console.log(`기준(주석 없음): PDF.js 글자 화소 ${results.baseline.pdfjs.glyphPixels}개 평균 ${results.baseline.pdfjs.glyphMean} | poppler ${results.baseline.poppler.glyphPixels}개 평균 ${results.baseline.poppler.glyphMean}`);
  writeJson(join(dir, "results.json"), results);
}

main();
