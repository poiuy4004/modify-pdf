// PDF.js(Node, legacy 빌드)로 쪽을 그린다. 앱(src/viewer/render-page.ts)과 같은 그리기 방식: getViewport({ scale }) →
// 캔버스 크기 = viewport 크기 반올림, transform 으로 꼭 맞게 늘림. Node 에서는 @napi-rs/canvas 캔버스를 준다
// (설치본 legacy/build/pdf.mjs 의 NodeCanvasFactory 가 같은 패키지를 쓴다 — 저장소 루트 node_modules 의 1.2.1).
// getDocument 옵션 이름(data·password·verbosity·cMapUrl·cMapPacked·standardFontDataUrl·wasmUrl·iccUrl)과
// render 의 canvas·viewport·transform 은 설치본 types/src/display/api.d.ts 로 확인했다.
import { createRequire } from "node:module";
import { join } from "node:path";
import { ROOT } from "./tools.mjs";

const PDFJS = join(ROOT, "node_modules/pdfjs-dist");
const { getDocument } = await import(join(PDFJS, "legacy/build/pdf.mjs"));
const { createCanvas } = createRequire(join(ROOT, "package.json"))("@napi-rs/canvas");

export async function openPdfjs(bytes, password) {
  const task = getDocument({
    data: bytes.slice(),
    verbosity: 0,
    cMapUrl: `${PDFJS}/cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${PDFJS}/standard_fonts/`,
    wasmUrl: `${PDFJS}/wasm/`,
    iccUrl: `${PDFJS}/iccs/`,
    ...(password !== undefined ? { password } : {}),
  });
  const pdf = await task.promise;
  return { pdf, close: () => task.destroy() };
}

/** 쪽 하나(1부터)를 scale 배로 그린 RGBA 그림과 viewport. rotation 을 주지 않으면 쪽의 /Rotate 그대로 */
export async function pdfjsDraw(pdf, pageNo, scale = 1) {
  const page = await pdf.getPage(pageNo);
  const viewport = page.getViewport({ scale });
  const width = Math.max(1, Math.round(viewport.width));
  const height = Math.max(1, Math.round(viewport.height));
  const canvas = createCanvas(width, height);
  await page.render({ canvas, viewport, transform: [width / viewport.width, 0, 0, height / viewport.height, 0, 0] }).promise;
  const data = new Uint8Array(canvas.getContext("2d").getImageData(0, 0, width, height).data);
  page.cleanup();
  return { width, height, channels: 4, data, viewport };
}

/** 바이트를 열어 쪽 하나를 그리고 닫는다 */
export async function pdfjsRenderBytes(bytes, pageNo, password, scale = 1) {
  const { pdf, close } = await openPdfjs(bytes, password);
  try {
    return await pdfjsDraw(pdf, pageNo, scale);
  } finally {
    await close();
  }
}

/** 쪽 글자(PDF.js getTextContent 조각을 이은 것) */
export async function pdfjsText(bytes, pageNo) {
  const { pdf, close } = await openPdfjs(bytes);
  try {
    const content = await (await pdf.getPage(pageNo)).getTextContent();
    return content.items;
  } finally {
    await close();
  }
}
