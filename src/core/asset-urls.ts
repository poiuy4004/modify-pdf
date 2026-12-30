// 같은 출처에서 받는 PDF.js 자원 주소의 한 곳(scripts/copy-pdfjs-assets.mjs 가 public/pdfjs/ 에 복사). 화면의 PDF.js 설정(viewer/pdfjs-setup.ts)과
// 엔진 워커의 CMap 로더(engine/worker.ts)가 함께 쓴다. PDF.js 본체를 import 하지 않는 작은 모듈이어야 한다 — pdfjs-setup.ts 를 워커가 import 하면
// 워커 번들에 PDF.js 본체가 딸려 온다(4단계 A 과제 9 에서 빌드로 확인: 워커 번들 약 1.34MB).
// import.meta.env.BASE_URL 은 Vite 가 화면·워커 번들 모두에서 빌드 때 바꿔 넣는다(빌드 결과로 확인). 주소는 BASE_URL 로 시작하는 경로라
// 절대 주소가 필요한 곳(워커의 new URL)은 location 을 기준으로 푼다.
const base = import.meta.env.BASE_URL;

export const PDFJS_ASSET_URLS: { cMapUrl: string; standardFontDataUrl: string; wasmUrl: string; iccUrl: string } = {
  cMapUrl: `${base}pdfjs/cmaps/`,
  standardFontDataUrl: `${base}pdfjs/standard_fonts/`,
  wasmUrl: `${base}pdfjs/wasm/`,
  iccUrl: `${base}pdfjs/iccs/`,
};
