// 5단계 B2 과제 11(조정자 결정 2 — 재기만 하고 정책은 바꾸지 않는다): Chrome 앱 길에서 다시 쓴 손실 그림의 칸 밖을 잰다.
// 개발 서버(npm run dev -- --port 5183 --strictPort)가 내주는 모듈이다(앱 번들에 들지 않는다). 브라우저 쪽에서 import 해 measure(items, base) 를 부른다.
// 앱의 화면과 같은 PDF.js 길: getDocument 매개는 src/viewer/load-document.ts 와 같다(같은 출처 워커 sharedPdfWorker·자원 주소·cMapPacked·disableWorkerRendering·
// maxImageSize). 1·3성분 DCT 는 이 길에서 브라우저 JPEG 풀개로 그려진다(isImageDecoderSupported 기본값 — docs/verification/stage5b2.md 1.6).
// 짝 하나 = A(원래 DCT 그림 하나를 쪽 전체에)·B(엔진 풀개 표본을 Flate 로 — 다시 쓴 그림의 칸 밖과 같은 표본). 두 쪽을 같은 배율로 그려 화소 차를 낸다.
import { getDocument } from "pdfjs-dist";
import { MAX_IMAGE_PIXELS } from "../../src/core/limits.ts";
import { PDFJS_ASSET_URLS, PDFJS_VERBOSITY, sharedPdfWorker } from "../../src/viewer/pdfjs-setup.ts";

/** 큰 차의 선(성분 차 — decode-verdict.mjs LOSSY_LOCAL_DIFF 와 같다) */
const OVER = 16;

/** 앱과 같은 매개로 열어 1쪽을 scale 배로 그린 RGBA */
async function render(url, scale) {
  const data = new Uint8Array(await (await fetch(url)).arrayBuffer());
  const task = getDocument({ data, worker: sharedPdfWorker(), ...PDFJS_ASSET_URLS, cMapPacked: true, verbosity: PDFJS_VERBOSITY, disableWorkerRendering: true, maxImageSize: MAX_IMAGE_PIXELS });
  try {
    const page = await (await task.promise).getPage(1);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    await task.destroy();
  }
}

/** 두 RGBA 의 차: 다른 화소 수, 성분 차 최대·평균(RGB 성분), 성분 차 > OVER 인 화소 수와 비율 */
function diff(a, b) {
  if (a.width !== b.width || a.height !== b.height) return { sizeMismatch: true };
  let count = 0, max = 0, sum = 0, over = 0;
  const n = a.width * a.height;
  for (let i = 0; i < n; i++) {
    let worst = 0;
    for (let k = 0; k < 3; k++) { const d = Math.abs(a.data[i * 4 + k] - b.data[i * 4 + k]); sum += d; worst = Math.max(worst, d); }
    if (worst > 0) count++;
    if (worst > OVER) over++;
    max = Math.max(max, worst);
  }
  return { pixels: n, count, max, mean: sum / (n * 3), over, overRatio: over / n };
}

/** items: [{ name, page: [w, h] }], base: A·B 파일이 있는 주소(…/{name}-a.pdf, -b.pdf). 긴 변이 400 화소 아래면 키워 그린다 */
export async function measure(items, base) {
  const out = [];
  for (const it of items) {
    const scale = Math.max(1, 400 / Math.max(...it.page));
    const t0 = performance.now();
    try {
      const [a, b] = [await render(`${base}${encodeURIComponent(`${it.name}-a.pdf`)}`, scale), await render(`${base}${encodeURIComponent(`${it.name}-b.pdf`)}`, scale)];
      out.push({ name: it.name, scale, ...diff(a, b), ms: Math.round(performance.now() - t0) });
    } catch (e) {
      out.push({ name: it.name, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { ua: navigator.userAgent, results: out };
}
