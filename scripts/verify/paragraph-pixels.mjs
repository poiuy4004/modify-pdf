// verify:paragraphs 의 화소 사실(5단계 D 과제 16 — 계획 D26 ③·⑤·⑦): 문단 상자 밖 화소 차(poppler·PDF.js 두 렌더러)와 상자마다 잉크 유무(poppler).
// 그림 읽기는 poppler.mjs popplerRender(PPM)와 시험 도우미 pdfjs-raster.ts rasterPage(화면과 같은 PDF.js legacy). 상자 → 화소: PDF.js 그림은 PDF.js 의 쪽 viewport
// (convertToViewportPoint — CropBox∩MediaBox·회전), poppler 그림은 pdfinfo -box 의 **MediaBox**·회전(pdftoppm 은 -cropbox 를 주지 않으면 MediaBox 를 그린다 —
// CropBox 가 다른 표본에서 확인: 595×842pt 쪽이 827×1170 화소). 판정 부분은 그림을 받는 순수 함수(diffOutside·inkInRegion·pixelRect·mediaPoint)로 나눠 시험한다.
// 표본은 파싱·그리기만 한다(GC18). 임시 PDF·PPM 은 쓰고 바로 지운다.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PARAGRAPH_INK_MIN_PIXELS } from "../../src/core/paragraph-limits.ts";
import { rasterPage } from "../../src/engine/test-support/pdfjs-raster.ts";
import { POPPLER_DPI, popplerBoxInfo, popplerRender } from "./poppler.mjs";

/** 문단 상자를 화소로 옮길 때 넓히는 여유(화소 — 반올림·안티에일리어싱 가장자리) */
const MARGIN_PX = 2;
const SCALE = POPPLER_DPI / 72;

/** 상자 [x0,y0,x1,y1](PDF 점)를 점 사상 map 으로 옮긴 화소 상자 [x0,y0,x1,y1)(반열림 — 여유 margin, 그림 w×h 밖은 자른다) */
export function pixelRect(map, box, margin, w, h) {
  const pts = [[box[0], box[1]], [box[2], box[1]], [box[0], box[3]], [box[2], box[3]]].map(([x, y]) => map(x, y));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const clamp = (v, hi) => Math.min(hi, Math.max(0, v));
  return [clamp(Math.floor(Math.min(...xs)) - margin, w), clamp(Math.floor(Math.min(...ys)) - margin, h), clamp(Math.ceil(Math.max(...xs)) + margin, w), clamp(Math.ceil(Math.max(...ys)) + margin, h)];
}

/** pdfinfo -box 출력 → 그 쪽의 { media: [x0, y0, x1, y1], rot }. 없으면 null */
export function parseMedia(text, pageNo) {
  const at = (key) => new RegExp(`^Page\\s+${pageNo}\\s+${key}:\\s+(.+)$`, "m").exec(text)?.[1].trim().split(/\s+/).map(Number);
  const media = at("MediaBox"), rot = at("rot");
  return media?.length === 4 && rot?.length === 1 ? { media, rot: rot[0] } : null;
}

/** poppler 그림의 점 사상: PDF 점 → 화소(왼쪽 위 원점). media = 그린 영역(MediaBox), rot = 쪽 회전(시계 방향, 90 의 배수), s = 화소/pt */
export function mediaPoint(media, rot, s) {
  const W = media[2] - media[0], H = media[3] - media[1], r = ((rot % 360) + 360) % 360;
  return (x, y) => {
    const u = x - media[0], v = y - media[1];
    const [px, py] = r === 90 ? [v, u] : r === 180 ? [W - u, v] : r === 270 ? [H - v, W - u] : [u, H - v];
    return [px * s, py * s];
  };
}

const within = (r, x, y) => r !== null && x >= r[0] && x < r[2] && y >= r[1] && y < r[3];

/** 두 그림의 다른 화소 수(화소 상자 rect 안은 세지 않는다 — null 이면 전부). 크기나 채널이 다르면 -1 */
export function diffOutside(a, b, rect) {
  if (a.width !== b.width || a.height !== b.height || a.channels !== b.channels) return -1;
  let n = 0;
  for (let y = 0; y < a.height; y++) {
    for (let x = 0; x < a.width; x++) {
      if (within(rect, x, y)) continue;
      const i = (y * a.width + x) * a.channels;
      for (let k = 0; k < a.channels; k++) if (a.data[i + k] !== b.data[i + k]) { n++; break; }
    }
  }
  return n;
}

/** 화소 상자 rect 안에 잉크가 있는가: 그 상자 화소의 최빈색과 다른 화소가 min 개 이상(칠한 바탕도 잉크가 아니다). 그림 밖은 잘라서 본다 */
export function inkInRegion(img, rect, min) {
  const [x0, y0, x1, y1] = [Math.max(0, rect[0]), Math.max(0, rect[1]), Math.min(img.width, rect[2]), Math.min(img.height, rect[3])];
  const key = (x, y) => { const i = (y * img.width + x) * img.channels; let k = 0; for (let c = 0; c < img.channels; c++) k = k * 256 + img.data[i + c]; return k; };
  const tally = new Map();
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const k = key(x, y); tally.set(k, (tally.get(k) ?? 0) + 1); }
  if (tally.size === 0) return false;
  const total = (x1 - x0) * (y1 - y0), mode = Math.max(...tally.values());
  return total - mode >= min;
}

/** 쪽(0부터)의 PDF.js viewport 사상(배율 1) — 그림 크기에 맞춰 늘려 쓴다 */
async function viewportOf(bytes, pageIndex, password) {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...(password ? { password } : {}) });
  try {
    const page = await (await task.promise).getPage(pageIndex + 1);
    const vp = page.getViewport({ scale: 1 });
    page.cleanup();
    return { width: vp.width, height: vp.height, point: (x, y) => vp.convertToViewportPoint(x, y) };
  } finally {
    await task.destroy();
  }
}

const scaled = (vp, img) => (x, y) => { const [vx, vy] = vp.point(x, y); return [(vx * img.width) / vp.width, (vy * img.height) / vp.height]; };

/** poppler 로 쪽 하나를 그린다 → { img, map(PDF 점 → 화소) }(임시 파일은 바로 지운다) */
function popplerOf(bytes, pageIndex, password) {
  const dir = mkdtempSync(join(tmpdir(), "modifypdf-para-px-"));
  try {
    const path = join(dir, "a.pdf");
    writeFileSync(path, bytes);
    const box = parseMedia(popplerBoxInfo(path, pageIndex + 1, password), pageIndex + 1);
    if (box === null) throw new Error("pdfinfo 에 MediaBox·rot 가 없음");
    return { img: popplerRender(path, pageIndex + 1, join(dir, "r"), password), map: mediaPoint(box.media, box.rot, SCALE) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const pdfjsOf = async (bytes, pageIndex) => { const r = await rasterPage(bytes, pageIndex + 1, SCALE); return { width: r.width, height: r.height, channels: 4, data: r.data }; };

/** ③ 화소: 상자 exclude(2 화소 넓힘)를 뺀 나머지에서 원본·저장본의 다른 화소 수 — { poppler, pdfjs }. PDF.js 시험 도우미는 암호를 받지 않아 암호 문서는 -1 */
export async function comparePagePixels({ before, after, pageIndex, password, exclude }) {
  const a = popplerOf(before, pageIndex, password), b = popplerOf(after, pageIndex, null);
  const poppler = diffOutside(a.img, b.img, pixelRect(a.map, exclude, MARGIN_PX, a.img.width, a.img.height));
  if (password) return { poppler, pdfjs: -1 };
  const vp = await viewportOf(before, pageIndex, password);
  const ja = await pdfjsOf(before, pageIndex), jb = await pdfjsOf(after, pageIndex);
  return { poppler, pdfjs: diffOutside(ja, jb, pixelRect(scaled(vp, ja), exclude, MARGIN_PX, ja.width, ja.height)) };
}

/** ⑤·⑦: poppler 렌더에서 잉크가 없는 상자 수(상자는 넓히지 않는다) */
export async function inklessBoxes({ bytes, pageIndex, password, boxes }) {
  if (boxes.length === 0) return 0;
  const { img, map } = popplerOf(bytes, pageIndex, password);
  return boxes.filter((b) => !inkInRegion(img, pixelRect(map, b, 0, img.width, img.height), PARAGRAPH_INK_MIN_PIXELS)).length;
}
