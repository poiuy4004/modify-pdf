// 5단계 B2 과제 1b: 그림 풀개 기록에서 문서 하나를 맡는 자식 프로세스(문서마다 새로 띄워 끝날 때 메모리를 모두 돌려준다).
// 입력: argv[2] 의 JSON { path, password, name, workDir, inputDir, quota, inputQuota, blocked }.
//   quota = 갈래별로 이 문서에서 더 고를 그림 수(코퍼스 전체에서 갈래마다 앞의 서른 — 문서 차례·객체 번호 차례, 고유 스트림)
//   inputQuota = 갈래별로 Chrome 대조용 입력 PDF 를 더 쓸 수(형식마다 앞의 열 — decode-input/)
//   blocked = B1 보고서에서 이 문서의 막힌 영역 [{ page(1부터), rect }] — 일부만 걸친 쪽 수준 그림을 대상(a)으로
// 출력: 표준 출력 마지막 줄에 JSON 한 줄 { rows, counts, selfRss }.
// 그림마다: 사전 → imageFactsOf → decodeImageForRecord(NODE_DECODER_ENV — 꺼진 형식까지 잰다, JBIG2 는 재지 않음) → 성공하면 원래 그림 한 쪽 PDF(A)와 풀린 표본을 /Filter 없이
// Flate 로 다시 쓴 한 쪽 PDF(B)를 만들어 PDF.js(node)·poppler(pdftoppm -r 72)로 그려 A↔B 화소 차를 잰다(과제 1a Step 5 와 같은 꼴).
// 쪽 크기 = 그림 화소 수(pt) — 72dpi 에서 표본 하나 = 화소 하나(긴 변이 RENDER_MAX 를 넘으면 줄인다).
// 추가 1: poppler 의 큰 차(성분 차 > 16) 화소가 어디 있는지(색 경계·그림 가장자리) 세고, node PDF.js 가 큰 JPX 원본을 줄여 푸는 착시를
// 바로잡는다(nodeJpxReducePower — 그때 PDF.js 대조는 같은 reducePower 로 우리가 푼 표본과 견주고, 전체 해상도 대조도 pdfjsFull 로 남긴다).
import { createHash } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument, PDFName, PDFNumber, PDFObjectCopier, PDFRawStream, PDFStream } from "@cantoo/pdf-lib";
import { decodeImageForRecord } from "../../src/engine/image-decode.ts";
import { loadCodecs } from "../../src/engine/image-codecs.ts";
import { imageFactsOf } from "../../src/engine/image-facts.ts";
import { NODE_DECODER_ENV } from "../../src/engine/test-support/decoder-env.ts";
import { rasterPage } from "../../src/engine/test-support/pdfjs-raster.ts";
import { pageGeometry } from "../../src/engine/page-geometry.ts";
import { placeInPage, quadOf } from "../../src/core/image-matrix.ts";
import { poppler } from "./edit-checks.mjs";
import { drawsOf } from "./image-usage.mjs";
import { openLib } from "./object-pdf.mjs";
import { readPpm } from "./raster.mjs";
import { pixelStats } from "./decode-verdict.mjs";

/** 그리는 쪽의 긴 변 상한(pt = 72dpi 화소) */
const RENDER_MAX = 3000;
const POPPLER_DPI = 72;
/** 색 경계로 보는 이웃 화소와의 성분 차 */
const EDGE_STEP = 32;
/** 그림 가장자리로 보는 띠(화소) */
const BORDER = 8;
/** node(OffscreenCanvas 없음)의 PDF.js ImageResizer.MAX_DIM — _areGoodDims 가 늘 거짓이라 MIN_IMAGE_DIM 에 머문다(설치본 legacy pdf.worker.mjs 8990–9090행) */
const NODE_PDFJS_MAX_DIM = 2048;
const DROP = ["Filter", "DecodeParms", "Length", "DL", "Alternates", "OPI", "Metadata", "SMaskInData"];

const job = JSON.parse(process.argv[2]);
const out = (result) => process.stdout.write(`${JSON.stringify({ ...result, selfRss: process.resourceUsage().maxRSS * 1024 })}\n`);
const msg = (e) => (e instanceof Error ? e.message : String(e));
const refKey = (r) => `${r.objectNumber} ${r.generationNumber}`;

/** 갈래: 마지막 필터로 형식, DCT 4성분(색 공간 기준)은 dct-cmyk */
function formatOf(facts) {
  const last = facts.filters.at(-1);
  if (last === "DCTDecode") return facts.comps === 4 ? "dct-cmyk" : "dct";
  if (last === "JPXDecode") return "jpx";
  if (last === "CCITTFaxDecode") return "ccitt";
  if (last === "JBIG2Decode") return "jbig2";
  return "flate";
}

/** 문서의 그림 XObject(객체 번호 차례) */
function imageStreams(doc) {
  const list = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFStream && obj.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Image")) list.push({ ref, stream: obj });
  }
  return list.sort((a, b) => a.ref.objectNumber - b.ref.objectNumber || a.ref.generationNumber - b.ref.generationNumber);
}

/** 막힌 영역이 일부만 걸친(겹치되 그림 바깥 상자를 다 덮지 않는) 쪽 수준 그림의 참조 */
function partialTargets(doc) {
  const keys = new Set();
  const byPage = new Map();
  for (const b of job.blocked) byPage.set(b.page, [...(byPage.get(b.page) ?? []), b.rect]);
  for (const [page, rects] of byPage) {
    if (page < 1 || page > doc.getPageCount()) continue;
    const r = drawsOf(doc, page - 1);
    if (r.error) continue;
    const { box } = pageGeometry(doc.getPage(page - 1).node);
    for (const d of r.draws) {
      if (d.ref === null) continue;
      const q = quadOf(placeInPage(d.ctm, box));
      const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
      const bb = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      for (const [x0, y0, x1, y1] of rects) {
        const overlaps = x0 < bb[2] && bb[0] < x1 && y0 < bb[3] && bb[1] < y1;
        const covers = x0 <= bb[0] && y0 <= bb[1] && x1 >= bb[2] && y1 >= bb[3];
        if (overlaps && !covers) keys.add(d.ref);
      }
    }
  }
  return keys;
}

/** 그림 하나를 쪽 전체에 그린 한 쪽 문서. image = 새 문서 안의 그림 참조 */
async function onePage(dst, imageRef, w, h) {
  const page = dst.addPage([w, h]);
  const ctx = dst.context;
  page.node.set(PDFName.of("Resources"), ctx.obj({ XObject: { Im0: imageRef } }));
  page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(`q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`)));
  return dst.save({ useObjectStreams: false });
}

/** 쪽 크기(pt): 그림 화소 수, 긴 변이 RENDER_MAX 를 넘으면 줄인다 */
function pageSize(facts) {
  const s = Math.min(1, RENDER_MAX / Math.max(facts.width, facts.height));
  return [Math.round(facts.width * s * 100) / 100, Math.round(facts.height * s * 100) / 100];
}

/** 원래 그림 사전의 사본(D7 — 뺄 열쇠를 빼고 깊이·크기·색 공간을 맞춤) + 표본을 Flate 로 쓴 한 쪽 문서 */
async function rewrittenPage(src, ref, image, samples, iw, ih) {
  const [w, h] = pageSize(image.facts);
  const b = await PDFDocument.create({ updateMetadata: false });
  const copied = b.context.lookup(PDFObjectCopier.for(src.context, b.context).copy(ref));
  const entries = {};
  for (const [k, v] of copied.dict.entries()) if (!DROP.includes(k.decodeText())) entries[k.decodeText()] = v;
  Object.assign(entries, { Width: PDFNumber.of(iw), Height: PDFNumber.of(ih), BitsPerComponent: PDFNumber.of(image.outBpc) });
  if (!image.facts.hasColorSpace && image.facts.family !== "stencil") entries.ColorSpace = PDFName.of(image.comps === 1 ? "DeviceGray" : "DeviceRGB");
  return onePage(b, b.context.register(b.context.flateStream(samples, entries)), w, h);
}

/** A(원래 그림 그대로)·B(풀린 표본을 Flate 로) 두 문서의 바이트 */
async function pair(src, ref, image) {
  const [w, h] = pageSize(image.facts);
  const a = await PDFDocument.create({ updateMetadata: false });
  const aBytes = await onePage(a, PDFObjectCopier.for(src.context, a.context).copy(ref), w, h);
  return { aBytes, bBytes: await rewrittenPage(src, ref, image, image.samples, image.facts.width, image.facts.height) };
}

/**
 * node PDF.js 가 JPX 원본을 풀 때 쓰는 reducePower(설치본 pdf.worker.mjs getReducePowerForJPX → getReducePower: 한 변이 MAX_DIM 을 넘으면
 * minFactor = max(w/MAX_DIM, h/MAX_DIM, √(넓이/MAX_AREA)), MAX_AREA = MAX_DIM² 이라 셋째 항은 앞의 둘을 넘지 못한다)
 */
const nodeJpxReducePower = (w, h) => (Math.max(w, h) > NODE_PDFJS_MAX_DIM ? Math.ceil(Math.log2(Math.max(w, h) / NODE_PDFJS_MAX_DIM)) : 0);

/** 같은 reducePower 로 우리 풀개(PDF.js 와 같은 매개)가 푼 JPX 표본과 그 크기 */
async function reducedJpx(raw, image, power) {
  const codecs = await loadCodecs(NODE_DECODER_ENV);
  const f = image.facts;
  const opts = f.hasColorSpace ? { numComponents: f.comps, isIndexedColormap: f.family === "indexed", smaskInData: false, reducePower: power } : { reducePower: power };
  const out = await codecs.JpxImage.instance.decode(raw, opts);
  const factor = 2 ** power;
  return { samples: new Uint8Array(out.buffer, out.byteOffset, out.length), w: Math.ceil(f.width / factor), h: Math.ceil(f.height / factor) };
}

function popplerRaster(bytes, stem) {
  const pdf = `${stem}.pdf`;
  writeFileSync(pdf, bytes);
  try {
    const r = poppler("pdftoppm", ["-r", String(POPPLER_DPI), "-f", "1", "-l", "1", "-singlefile", pdf, stem]);
    if (!r.ok) throw new Error(`pdftoppm 실패 ${r.errors.join(" / ").slice(0, 200)}`);
    return readPpm(new Uint8Array(readFileSync(`${stem}.ppm`)));
  } finally {
    rmSync(pdf, { force: true });
    rmSync(`${stem}.ppm`, { force: true });
  }
}

const rgba = (r) => ({ width: r.width, height: r.height, channels: 4, data: r.data });
const round = (x) => (Number.isFinite(x) ? Math.round(x * 1e4) / 1e4 : x);

/** poppler 의 큰 차 화소(성분 차 > 16)가 색 경계(A 에서 4-이웃과 성분 차 > EDGE_STEP)·그림 가장자리(BORDER 화소 띠)에 있는 비율 */
function overWhere(a, b) {
  const { width: W, height: H, channels: ch } = a;
  let over = 0, edge = 0, border = 0;
  const at = (x, y, c) => a.data[(y * W + x) * ch + c];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * ch;
      let worst = 0;
      for (let c = 0; c < ch; c++) worst = Math.max(worst, Math.abs(a.data[i + c] - b.data[i + c]));
      if (worst <= 16) continue;
      over++;
      if (x < BORDER || y < BORDER || x >= W - BORDER || y >= H - BORDER) border++;
      let step = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        for (let c = 0; c < ch; c++) step = Math.max(step, Math.abs(at(x, y, c) - at(nx, ny, c)));
      }
      if (step > EDGE_STEP) edge++;
    }
  }
  return over === 0 ? { overEdge: null, overBorder: null } : { overEdge: round(edge / over), overBorder: round(border / over) };
}

const pdfjsStats = (a, b) => {
  const st = pixelStats(rgba(a), rgba(b));
  return { ...st, mean: round(st.mean), size: [a.width, a.height] };
};

/** A↔B 화소 차(PDF.js·poppler). reduced 가 있으면 PDF.js 대조는 그것(node PDF.js 의 JPX 줄여 풀기 착시를 바로잡음) */
async function compare(aBytes, bBytes, stem, reduced) {
  // drawnB(5단계 B2 과제 11 — 과제 1b 검토 M5): B 쪽도 흰 바탕이 아닌 화소가 있는지 남겨 "그리지 못함"과 "흰 그림"을 가른다
  const res = { pdfjs: null, poppler: null, drawn: null, drawnB: null, renderError: null };
  try {
    const a = await rasterPage(aBytes, 1, 1, NODE_DECODER_ENV.wasmUrl);
    const b = await rasterPage(bBytes, 1, 1, NODE_DECODER_ENV.wasmUrl);
    res.drawn = a.data.some((v, i) => i % 4 !== 3 && v !== 255);
    res.drawnB = b.data.some((v, i) => i % 4 !== 3 && v !== 255);
    res.pdfjs = pdfjsStats(a, b);
    if (reduced) {
      res.pdfjsFull = res.pdfjs;
      res.pdfjsReducePower = reduced.power;
      res.pdfjs = pdfjsStats(a, await rasterPage(reduced.bytes, 1, 1, NODE_DECODER_ENV.wasmUrl));
    }
  } catch (e) { res.renderError = `PDF.js: ${msg(e)}`; }
  try {
    const pa = popplerRaster(aBytes, `${stem}-a`), pb = popplerRaster(bBytes, `${stem}-b`);
    const st = pixelStats(pa, pb);
    res.poppler = { ...st, mean: round(st.mean) }; // overRatio 는 문턱(0.1%) 가까이에서 반올림하지 않는다
    if (st.over > 0 && Number.isFinite(st.over)) Object.assign(res.poppler, overWhere(pa, pb));
  } catch (e) { res.renderError = `${res.renderError ?? ""} poppler: ${msg(e)}`.trim(); }
  return res;
}

async function main() {
  const doc = await openLib(new Uint8Array(readFileSync(job.path)), job.password);
  const ctx = doc.context;
  const partial = partialTargets(doc);
  const quota = { ...job.quota }, inputQuota = { ...job.inputQuota };
  const counts = {};
  const rows = [];
  for (const { ref, stream } of imageStreams(doc)) {
    const key = refKey(ref);
    const f = imageFactsOf(ctx, stream.dict);
    const format = f.ok ? formatOf(f.facts) : "unknown";
    counts[format] = (counts[format] ?? 0) + 1;
    const inA = partial.has(key);
    const inB = (quota[format] ?? 0) > 0;
    if (!inA && !inB) continue;
    if (inB) quota[format]--;
    const base = { doc: job.name, ref: key, set: inA && inB ? "ab" : inA ? "a" : "b", format };
    if (!f.ok) { rows.push({ ...base, ok: false, reason: f.reason, detail: "imageFactsOf" }); continue; }
    const facts = f.facts;
    const head = { ...base, filter: facts.filters.join("+") || "none", family: facts.family, comps: facts.comps, bpc: facts.bpc, width: facts.width, height: facts.height, hasColorSpace: facts.hasColorSpace, smask: facts.smask !== null };
    if (!(stream instanceof PDFRawStream)) { rows.push({ ...head, ok: false, reason: "unsupported", detail: "날스트림이 아님" }); continue; }
    const t0 = performance.now();
    const r = await decodeImageForRecord(NODE_DECODER_ENV, facts, stream.contents, null);
    const ms = Math.round((performance.now() - t0) * 10) / 10;
    if (!r.ok) { rows.push({ ...head, ok: false, reason: r.reason, detail: r.detail.slice(0, 200), ms }); continue; }
    const img = r.image;
    const row = {
      ...head, ok: true, reason: null, ms, comps: img.comps, family: img.facts.family, outBpc: img.outBpc, lossy: img.lossy, depthChanged: img.depthChanged,
      sampleSha256: createHash("sha256").update(img.samples).digest("hex"),
    };
    try {
      const { aBytes, bBytes } = await pair(doc, ref, img);
      const power = format === "jpx" ? nodeJpxReducePower(facts.width, facts.height) : 0;
      let reduced = null;
      if (power > 0) {
        const r2 = await reducedJpx(stream.contents, img, power);
        reduced = { power, bytes: await rewrittenPage(doc, ref, img, r2.samples, r2.w, r2.h) };
      }
      Object.assign(row, await compare(aBytes, bBytes, join(job.workDir, `img-${ref.objectNumber}`), reduced));
      if ((inputQuota[format] ?? 0) > 0) {
        inputQuota[format]--;
        row.input = `${job.name.replace(/[^A-Za-z0-9._-]/g, "_")}-${ref.objectNumber}-${ref.generationNumber}.pdf`;
        writeFileSync(join(job.inputDir, row.input), aBytes);
      }
    } catch (e) { row.renderError = `쪽 만들기: ${msg(e)}`; }
    rows.push(row);
  }
  out({ rows, counts, partialRefs: partial.size });
}

main().catch((e) => out({ fail: msg(e) }));
