// 시험 전용: 화면과 같은 해석기(PDF.js legacy 빌드)로 쪽을 그려 화소를 본다(Node 전용, 본 코드에서 가져오지 않는다).
// 캔버스는 @napi-rs/canvas(pdfjs-dist 의 선택 의존 — package-lock 에 1.2.1 로 이미 들어 있고, 설치본 legacy/build/pdf.mjs 의
// NodeCanvasFactory 가 같은 패키지를 쓴다. 새로 더한 패키지가 아니다). 그리기 방식은 앱(src/viewer/render-page.ts)·사전 실험
// (spike/exp3/lib/pdfjs-render.mjs)과 같다: getViewport({ scale }) → 캔버스 크기 = viewport 크기 반올림, transform 으로 꼭 맞게.
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

export interface Raster {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
  /** PDF 기본 사용자 공간 점 → 화소(쪽 회전·보이는 영역·배율 반영) */
  pixelOf(x: number, y: number): [number, number];
  /** PDF 사용자 공간 점의 화소 RGBA */
  at(x: number, y: number): [number, number, number, number];
}

/** 쪽 하나(1부터)를 scale 배로 그린다. wasmUrl 을 주면 JPX·JBIG2·CCITT 풀개를 그 폴더에서 불러온다(없으면 PDF.js 가 그 그림을 그리지 못한다) */
export async function rasterPage(bytes: Uint8Array, page = 1, scale = 1, wasmUrl?: string): Promise<Raster> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...(wasmUrl === undefined ? {} : { wasmUrl }) });
  try {
    const p = await (await task.promise).getPage(page);
    const viewport = p.getViewport({ scale });
    const width = Math.max(1, Math.round(viewport.width));
    const height = Math.max(1, Math.round(viewport.height));
    const canvas = createCanvas(width, height);
    await p.render({ canvas: canvas as unknown as HTMLCanvasElement, viewport, transform: [width / viewport.width, 0, 0, height / viewport.height, 0, 0] }).promise;
    const data = new Uint8Array(canvas.getContext("2d").getImageData(0, 0, width, height).data);
    p.cleanup();
    const pixelOf = (x: number, y: number): [number, number] => {
      const [vx, vy] = viewport.convertToViewportPoint(x, y) as [number, number];
      return [Math.min(width - 1, Math.max(0, Math.floor(vx * (width / viewport.width)))), Math.min(height - 1, Math.max(0, Math.floor(vy * (height / viewport.height))))];
    };
    const at = (x: number, y: number): [number, number, number, number] => {
      const [px, py] = pixelOf(x, y);
      const i = (py * width + px) * 4;
      return [data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!];
    };
    return { width, height, data, pixelOf, at };
  } finally {
    await task.destroy();
  }
}

/** 두 그림에서 다른 화소 수(크기가 다르면 무한대). skip(px, py) 가 참인 화소는 세지 않는다 */
export function diffPixels(a: Raster, b: Raster, skip: (px: number, py: number) => boolean = () => false): number {
  if (a.width !== b.width || a.height !== b.height) return Number.POSITIVE_INFINITY;
  let n = 0;
  for (let py = 0; py < a.height; py++) {
    for (let px = 0; px < a.width; px++) {
      if (skip(px, py)) continue;
      const i = (py * a.width + px) * 4;
      if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) n++;
    }
  }
  return n;
}

/** 화소가 대략 그 색인가(각 성분 차이 ≤ tol) */
export function near(px: readonly number[], rgb: readonly [number, number, number], tol = 8): boolean {
  return Math.abs(px[0]! - rgb[0]) <= tol && Math.abs(px[1]! - rgb[1]) <= tol && Math.abs(px[2]! - rgb[2]) <= tol;
}
