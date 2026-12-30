// 쪽 캔버스의 내부 화소 크기. CSS 크기 × 출력 배율(devicePixelRatio)을 정수로 반올림하되,
// 화소 수나 한 변 길이가 상한을 넘으면 출력 배율을 낮춘다(흐려질 뿐 캔버스 할당이 깨지지 않는다).

/** 캔버스 하나의 화소 수 상한(브라우저 캔버스 한계와 메모리 — 4바이트 × 16M ≈ 64MB) */
export const MAX_CANVAS_PIXELS = 16_000_000;

/**
 * 캔버스 한 변의 상한(px). 넘으면 캔버스를 쓸 수 없다(그리기 명령이 먹지 않는다 — MDN <canvas> "Maximum canvas size").
 * 값은 설치본 pdfjs-dist 6.5.438 web/pdf_viewer.mjs 의 maxCanvasDim 기본값 32767 을 그대로 따른다(브라우저 실제 한계와
 * 같다고는 보지 않는다 — 과제 9 검토의 실측과 달랐다).
 * MDN 은 iOS 가 4096×4096 으로 작다고만 적고, 브라우저별 표는 외부 측정 사이트로 넘긴다(확인하지 못함). 이 앱은
 * 데스크톱 전용이라(모바일은 안내 화면) iOS 값은 쓰지 않는다. 화소 수 상한 16M 이 함께 걸리므로 보통은 이 값까지 가지 않는다.
 */
export const MAX_CANVAS_SIDE = 32_767;

export function canvasSizeFor(cssWidth: number, cssHeight: number, dpr: number): { width: number; height: number; outputScale: number } {
  let outputScale = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const area = cssWidth * cssHeight;
  if (area * outputScale * outputScale > MAX_CANVAS_PIXELS) outputScale = Math.sqrt(MAX_CANVAS_PIXELS / area);
  const side = Math.max(cssWidth, cssHeight);
  if (side * outputScale > MAX_CANVAS_SIDE) outputScale = MAX_CANVAS_SIDE / side;
  let width = clampSide(Math.round(cssWidth * outputScale));
  let height = clampSide(Math.round(cssHeight * outputScale));
  // 반올림으로 상한을 살짝 넘으면 내림으로 맞춘다
  if (width * height > MAX_CANVAS_PIXELS) {
    width = clampSide(Math.floor(cssWidth * outputScale));
    height = clampSide(Math.floor(cssHeight * outputScale));
  }
  return { width, height, outputScale };
}

/** 최소 1px(아주 가는 쪽도 캔버스는 있어야 한다), 최대 MAX_CANVAS_SIDE */
function clampSide(px: number): number {
  return Math.min(MAX_CANVAS_SIDE, Math.max(1, px));
}
