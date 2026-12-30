// 3단계 검증(과제 19)이 PDF 를 그리고 읽는 일: PDF.js(화면과 같은 해석기, Node 의 legacy 빌드 + @napi-rs/canvas — 시험 도우미
// src/engine/test-support/pdfjs-raster.ts 와 같은 그리기에 암호·CMap·표준 글꼴 경로를 더함), 쪽 /Contents 의 풀린 바이트, 쪽 기하, 주석 글.
// 화면 = 저장 비교는 미리보기와 저장본을 **같은 해석기·같은 배율**로 그려 견준다(어느 해석기인지보다 둘이 같은 길인 것이 핵심).
import { readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { createCanvas } from "@napi-rs/canvas";
import { PDFArray, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { loadPdf } from "../../src/engine/load.ts";
import { pageGeometry } from "../../src/engine/page-geometry.ts";
import { poppler } from "./edit-checks.mjs";
import { POPPLER_DPI } from "./poppler.mjs";
import { readPpm } from "./raster.mjs";

const PDFJS = resolve(import.meta.dirname, "../../node_modules/pdfjs-dist");
// Node 의 기본 읽기 공장은 파일 경로를 받는다(끝에 / 필요 — DocumentInitParameters cMapUrl·standardFontDataUrl)
const PDFJS_PATHS = { cMapUrl: `${join(PDFJS, "cmaps")}/`, cMapPacked: true, standardFontDataUrl: `${join(PDFJS, "standard_fonts")}/` };

/** 바이트 ↔ latin1 글(내용 스트림을 글로 다룰 때) */
export const latin1 = (b) => Buffer.from(b).toString("latin1");
export const fromLatin1 = (s) => new Uint8Array(Buffer.from(s, "latin1"));

const open = (bytes, password, extra = {}) => getDocument({ data: bytes.slice(), verbosity: 0, ...PDFJS_PATHS, ...extra, ...(password ? { password } : {}) });

/**
 * 쪽(1부터)을 scale 배로 그린다(쪽 /Rotate 그대로 — 화면과 같이 회전 인자 없이). { width, height, channels: 4, data }.
 * extra: getDocument 에 더할 매개(5단계 B2 과제 11 — verify:redact 가 wasmUrl 을 넘겨 JPX·JBIG2·CCITT 를 그린다. 다른 검증은 넘기지 않아 그대로)
 */
export async function rasterPdfjs(bytes, pageNo, scale, password = null, extra = {}) {
  const task = open(bytes, password, extra);
  try {
    const page = await (await task.promise).getPage(pageNo);
    const viewport = page.getViewport({ scale });
    const width = Math.max(1, Math.round(viewport.width));
    const height = Math.max(1, Math.round(viewport.height));
    const canvas = createCanvas(width, height);
    await page.render({ canvas, viewport, transform: [width / viewport.width, 0, 0, height / viewport.height, 0, 0] }).promise;
    const data = new Uint8Array(canvas.getContext("2d").getImageData(0, 0, width, height).data);
    page.cleanup();
    return { width, height, channels: 4, data };
  } finally {
    await task.destroy();
  }
}

/** 쪽(1부터)의 주석 가운데 메모(Text)의 글(PDF.js 가 푼 값 — 암호 문서는 password 로) */
export async function noteTexts(bytes, pageNo, password = null) {
  const task = open(bytes, password);
  try {
    const page = await (await task.promise).getPage(pageNo);
    const annots = await page.getAnnotations({ intent: "any" });
    return annots.filter((a) => a.subtype === "Text").map((a) => a.contentsObj?.str ?? a.contents ?? "");
  } finally {
    await task.destroy();
  }
}

/**
 * 문서를 여는 암호: 준 것이 있으면 그것, 없으면 /Encrypt 가 있을 때(열기 암호 없이 권한만 잠긴 문서) 엔진처럼 빈 암호
 * (rewrite-io.ts 의 openPassword ?? ""), 아니면 undefined. /Encrypt 가 다른 곳에 글로 있어 잘못 짚어도 암호 없는 문서에는 해가 없다
 */
export const lockPassword = (bytes, password = null) => password ?? (Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes("/Encrypt") ? "" : undefined);

/** pdf-lib 로 연 문서(암호 문서는 엔진과 같은 방법으로 풀어 읽는다 — engine/load.ts) */
export const openLib = (bytes, password = null) => loadPdf(bytes, lockPassword(bytes, password));

/** 쪽 i(0부터)의 /Contents 스트림들의 풀린 바이트(차례대로) */
export function contentsOf(doc, i) {
  const c = doc.context;
  const leaf = doc.getPage(i).node;
  const raw = leaf.Contents();
  const list = raw === undefined ? [] : raw instanceof PDFArray ? raw.asArray() : [raw];
  return list.map((ref) => {
    const s = c.lookup(ref);
    return s instanceof PDFRawStream ? decodePDFRawStream(s).decode() : s.getContents();
  });
}

/** 쪽 i(0부터)의 기하(엔진 page-geometry.ts — 화면이 쓰는 PageInfo 와 같은 판정) */
export const geometryOf = (doc, i) => pageGeometry(doc.getPage(i).node);

/**
 * poppler pdftoppm(100dpi — verify/poppler.mjs 와 같은 해상도)으로 쪽(1부터)을 그리고, stderr 의 Error 줄도 함께 돌려준다.
 * -cropbox: 보이는 영역(CropBox)을 그린다 — pdftoppm 의 기본은 MediaBox 라 CropBox 가 다른 쪽에서 개체 상자(쪽 공간 = CropBox 기준)와
 * 화소가 어긋난다(과제 19 실측: nabo-fid1345 60쪽, CropBox [28.3 42.5 566.7 799.5]). 화면·PDF.js 도 CropBox 를 그린다
 */
export function popplerPage(path, pageNo, password, prefix) {
  const r = poppler("pdftoppm", [...(password ? ["-upw", password] : []), "-cropbox", "-r", String(POPPLER_DPI), "-f", String(pageNo), "-l", String(pageNo), "-singlefile", path, prefix]);
  if (!r.ok) return { raster: null, errors: r.errors.length ? r.errors : ["pdftoppm 실패"] };
  const file = `${prefix}.ppm`;
  try {
    return { raster: readPpm(new Uint8Array(readFileSync(file))), errors: r.errors };
  } finally {
    rmSync(file, { force: true });
  }
}

/** 대조 변형(과제 19 Step 4)용: 쪽 i(0부터)의 /Contents 풀린 바이트 목록을 fn 으로 바꿔 다시 저장한다(바뀐 스트림만 새로 쓴다. 암호 없는 문서만) */
export async function editContents(bytes, i, fn) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  const c = doc.context;
  const node = doc.getPage(i).node;
  const v = c.lookup(node.get(PDFName.of("Contents")));
  const refs = v instanceof PDFArray ? v.asArray() : [node.get(PDFName.of("Contents"))];
  const before = contentsOf(doc, i);
  const after = fn(before);
  after.forEach((b, j) => { if (b !== before[j]) c.assign(refs[j], c.flateStream(b)); });
  return doc.save({ useObjectStreams: false });
}
