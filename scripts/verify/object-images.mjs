// 3단계 검증(과제 19)의 그림: 앱의 그림 변환 순서(src/app/image-convert.ts convertImage — 메타데이터 걷기·다시 인코딩)를 Node 에서
// 그대로 돌리려고 ImageApi 를 @napi-rs/canvas 로 채우고(브라우저의 createImageBitmap·OffscreenCanvas 자리), 넣을 그림을 만든다.
// 한계(문서에 적는다): Node 캔버스는 EXIF 방향을 반영하지 않고 색 관리도 없다 — 여기 그림은 방향 정보·ICC 가 없어 결과는 같은 길을 탄다.
// 다시 인코딩된 바이트는 브라우저와 다르다(인코더가 다름). 검사 1(화면=저장)은 미리보기·저장이 같은 바이트를 쓰므로 영향이 없다.
import { ImageData, createCanvas, loadImage } from "@napi-rs/canvas";
import { convertImage } from "../../src/app/image-convert.ts";

const decodeTo = async (blob, size) => {
  const img = await loadImage(Buffer.from(await blob.arrayBuffer()));
  if (size === undefined) return { width: img.width, height: img.height, img, close() {} };
  const c = createCanvas(size.width, size.height);
  c.getContext("2d").drawImage(img, 0, 0, size.width, size.height);
  return { width: size.width, height: size.height, img: c, close() {} };
};

function canvasOf(size) {
  const c = createCanvas(size.width, size.height);
  const g = c.getContext("2d");
  return {
    draw: (image) => g.drawImage(image.img, 0, 0, size.width, size.height),
    read: (y, rows) => g.getImageData(0, y, size.width, rows).data,
    write: (y, rows, data) => g.putImageData(new ImageData(data, size.width, rows), 0, y),
    encode: async (type, quality) => new Blob([type === "image/png" ? c.encodeSync("png") : c.encodeSync("jpeg", Math.round((quality ?? 0.92) * 100))]),
    bitmap: async (shown) => ({ ...shown, close() {} }),
    release() {},
  };
}

/** convertImage 가 받는 ImageApi 의 Node 판 */
export const nodeImageApi = {
  read: async (blob) => blob.arrayBuffer(),
  decode: (blob, opts) => decodeTo(blob, opts.resize),
  canvas: canvasOf,
};

/** 그림 바이트를 앱과 같은 변환으로 엔진 짐(ImagePayload)으로 */
export async function toPayload(bytes, removeWhite = false) {
  const out = await convertImage(new Blob([bytes]), removeWhite, nodeImageApi);
  return { format: out.format, bytes: out.bytes, width: out.width, height: out.height };
}

/** 결정적인 의사 난수(씨앗) */
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) ^ Math.imul(s ^ (s >>> 13), 3266489917)) >>> 0) / 2 ** 32;
}

/** 사진 같은 JPEG(그러데이션 + 원). 기준선 JPEG 이면 앱은 다시 압축하지 않고 넣는다 */
export function photoJpeg(w = 640, h = 480) {
  const c = createCanvas(w, h);
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, "#2a6fb0");
  grad.addColorStop(1, "#e0a030");
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  g.fillStyle = "#c03030";
  g.beginPath();
  g.arc(w / 2, h / 2, Math.min(w, h) / 4, 0, Math.PI * 2);
  g.fill();
  return new Uint8Array(c.encodeSync("jpeg", 90));
}

/** 투명 바탕의 서명 같은 PNG(알파가 있어 PNG 로 다시 인코딩된다) */
export function strokePng(w = 360, h = 120) {
  const c = createCanvas(w, h);
  const g = c.getContext("2d");
  g.strokeStyle = "#102080";
  g.lineWidth = 6;
  g.beginPath();
  for (let x = 10; x < w - 10; x += 4) g.lineTo(x, h / 2 + Math.sin(x / 17) * h * 0.3);
  g.stroke();
  return new Uint8Array(c.encodeSync("png"));
}

/** 무작위 화소·알파의 표지 그림(크기 61×53 — 문서 안에서 이 크기로 그림을 찾는다) */
export function markerPng(seed, w = 61, h = 53) {
  const r = rng(seed);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < data.length; i++) data[i] = (i % 4 === 3) ? 64 + Math.floor(r() * 191) : Math.floor(r() * 256);
  const c = createCanvas(w, h);
  c.getContext("2d").putImageData(new ImageData(data, w, h), 0, 0);
  return new Uint8Array(c.encodeSync("png"));
}

