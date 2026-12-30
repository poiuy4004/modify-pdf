// 사람이 열어 확인하는 비교 그림: 결과 | 정답 | 차이 를 정수배로 확대해 가로로 붙인 PNG.
// 차이 칸: 회색값 차이가 8 을 넘는 화소는 빨강, 나머지는 결과를 옅게. 재는 상자(box)는 파란 테두리로 표시.
import { writePngRgb } from './png.mjs';

const DIFF_THRESHOLD = 8;

// a, b: { width, height, gray }. box: 잰 상자. contextPx: 상자 둘레에 함께 보일 화소 수(가로, 세로).
export function writeComparisonSheet(path, a, b, box, opts) {
  const p = comparisonPanel(a, b, box, opts);
  writePngRgb(path, p.W, p.H, p.rgb);
  return path;
}

// 여러 비교 그림을 세로로 이어 붙여 하나의 PNG 로(행 사이 12화소 회색 띠).
export function writeStackedSheets(path, panels) {
  const W = Math.max(...panels.map((p) => p.W)), sep = 12;
  const H = panels.reduce((s, p) => s + p.H, 0) + sep * (panels.length - 1);
  const rgb = new Uint8Array(W * H * 3).fill(200);
  let oy = 0;
  for (const p of panels) {
    for (let y = 0; y < p.H; y++) rgb.set(p.rgb.subarray(y * p.W * 3, (y + 1) * p.W * 3), ((oy + y) * W) * 3);
    oy += p.H + sep;
  }
  writePngRgb(path, W, H, rgb);
  return path;
}

export function comparisonPanel(a, b, box, { scale = 4, contextPx = [40, 6], gap = 8 } = {}) {
  const [bx0, by0, bx1, by1] = box;
  const x0 = Math.max(0, bx0 - contextPx[0]), y0 = Math.max(0, by0 - contextPx[1]);
  const x1 = Math.min(Math.min(a.width, b.width) - 1, bx1 + contextPx[0]);
  const y1 = Math.min(Math.min(a.height, b.height) - 1, by1 + contextPx[1]);
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const W = (cw * scale) * 3 + gap * 2, H = ch * scale;
  const rgb = new Uint8Array(W * H * 3).fill(255);
  const put = (X, Y, r, g, bl) => { const p = (Y * W + X) * 3; rgb[p] = r; rgb[p + 1] = g; rgb[p + 2] = bl; };
  const panel = (k, colorAt) => {
    const ox = k * (cw * scale + gap);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const inBoxEdge = (x + x0 === bx0 - 1 || x + x0 === bx1 + 1) && y + y0 >= by0 - 1 && y + y0 <= by1 + 1
        || (y + y0 === by0 - 1 || y + y0 === by1 + 1) && x + x0 >= bx0 - 1 && x + x0 <= bx1 + 1;
      const [r, g, bl] = inBoxEdge ? [40, 90, 255] : colorAt(x + x0, y + y0);
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) put(ox + x * scale + dx, y * scale + dy, r, g, bl);
    }
  };
  const ga = (x, y) => a.gray[y * a.width + x], gb = (x, y) => b.gray[y * b.width + x];
  panel(0, (x, y) => [ga(x, y), ga(x, y), ga(x, y)]);
  panel(1, (x, y) => [gb(x, y), gb(x, y), gb(x, y)]);
  panel(2, (x, y) => {
    if (Math.abs(ga(x, y) - gb(x, y)) > DIFF_THRESHOLD) return [230, 0, 0];
    const v = Math.round(ga(x, y) * 0.3 + 178);
    return [v, v, v];
  });
  return { W, H, rgb };
}
