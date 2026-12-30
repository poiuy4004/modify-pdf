// 눈에 보이는 차이 지표. 그림 a(결과)와 b(기준)의 같은 화소 사각형 box 안을 비교한다.
// 그림 모양: { width, height, gray: Uint8Array } (gray 0=검정, 255=흰색). box: [x0, y0, x1, y1] (양 끝 포함).
// 잉크 d = 255 - gray.
//
// 지표 정의(보정 실험 전에 고정):
// - inkRatio        = Σd(a) / Σd(b). 어두운 정도 합의 비.
// - strokeRatio     = 획 굵기 추정의 비. 굵기 = 2 × 잉크 넓이 ÷ 윤곽 길이.
//                     넓이 = Σd/255, 윤곽 길이 = Σ|∇d|/255 (앞쪽 차분. 가운데 차분은 0.5화소 이동에 획 굵기가 10% 바뀌어 버렸다). 길이 L·굵기 w 인 획은 넓이 wL, 윤곽 ≈ 2L 이라
//                     2×넓이/윤곽 ≈ w. 굵기에 단조이고 평행 이동에는 거의 변하지 않는다.
// - centroidShiftPx = 잉크 무게중심 사이 거리(화소).
// - bboxDiffPx      = 잉크 범위의 크기 차이(화소). 가로·세로 잉크 분포에서 2%·98% 분위 위치를 화소 안 선형 보간으로
//                     구해 폭·높이를 얻고, max(|폭 차|, |높이 차|). 위치 이동에는 변하지 않는 "크기" 지표.
// - diffPixels      = 회색값 차이가 8 을 넘는 화소 수(1A 의 화소 일치 판정과 같은 문턱, 기록용).
// - shapeDiff       = 무게중심을 맞춘 뒤의 모양 차이. b 를 무게중심 차만큼 쌍선형 보간으로 옮겨
//                     Σ|d(a) - d(b')| ÷ Σ(d(a) + d(b')). 0 = 같은 모양. (브리프에 없는 지표, 보고서 "계획과 달라진 점")
// - alignedResidual = (수정 1차 R-b) 정렬 뒤 남는 모양 차이. 두 그림의 잉크를 3×3 이항 필터([1,2,1]/4 를 가로·세로)로
//                     살짝 흐린 뒤, b 를 옮겨 Σ|A − B(x−s)| ÷ Σ(A + B(x−s)) 가 가장 작은 이동 s 를 찾는다.
//                     탐색: 무게중심 차를 반올림한 정수 이동 둘레 ±2화소(정수 25곳) → 그 최선점에서 0.5·0.25·0.125·0.0625
//                     화소 걸음으로 x·y 좌표 하강(걸음마다 최대 4회). 흐림은 화소 위상(0.5화소 이동) 잡음을 줄이려는 것.
//                     alignShiftPx(찾은 이동 크기)는 기록용.
const EXTENT_Q = 0.02;
const DIFF_THRESHOLD = 8;

function checkBox(img, [x0, y0, x1, y1]) {
  if (!(x0 >= 1 && y0 >= 1 && x1 <= img.width - 2 && y1 <= img.height - 2 && x0 < x1 && y0 < y1)) {
    throw new Error(`상자가 그림 안(가장자리 1화소 제외)에 있지 않음: ${JSON.stringify([x0, y0, x1, y1])} 그림 ${img.width}x${img.height}`);
  }
}

const dAt = (img, x, y) => 255 - img.gray[y * img.width + x];

// 상자 안 잉크의 합·무게중심·굵기·분위 범위.
function stats(img, box) {
  const [x0, y0, x1, y1] = box;
  const cols = new Float64Array(x1 - x0 + 1);
  const rows = new Float64Array(y1 - y0 + 1);
  let sum = 0, sx = 0, sy = 0, grad = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const d = dAt(img, x, y);
      sum += d; sx += d * x; sy += d * y;
      cols[x - x0] += d; rows[y - y0] += d;
      const gx = dAt(img, x + 1, y) - d; // 앞쪽 차분: 한 방향으로 오르내리는 윤곽의 합이 정확히 2×최고값이 된다
      const gy = dAt(img, x, y + 1) - d;
      grad += Math.hypot(gx, gy);
    }
  }
  if (sum === 0) throw new Error('상자에 잉크가 없음');
  return {
    ink: sum,
    cx: sx / sum + 0.5, cy: sy / sum + 0.5, // 화소 중심 좌표
    stroke: (2 * sum) / grad,
    width: extent(cols, sum), height: extent(rows, sum),
  };
}

// 분포 p(화소 하나 안에서는 고르게 퍼졌다고 봄)의 q 분위 ~ 1-q 분위 사이 길이.
function extent(p, total) {
  const at = (target) => {
    let acc = 0;
    for (let i = 0; i < p.length; i++) {
      if (acc + p[i] >= target && p[i] > 0) return i + (target - acc) / p[i];
      acc += p[i];
    }
    return p.length;
  };
  return at(total * (1 - EXTENT_Q)) - at(total * EXTENT_Q);
}

// 쌍선형 보간으로 (x, y) 의 잉크. 그림 밖은 0.
function sample(img, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const g = (xx, yy) => (xx < 0 || yy < 0 || xx >= img.width || yy >= img.height ? 0 : dAt(img, xx, yy));
  return (g(xi, yi) * (1 - fx) + g(xi + 1, yi) * fx) * (1 - fy) + (g(xi, yi + 1) * (1 - fx) + g(xi + 1, yi + 1) * fx) * fy;
}

// 상자를 margin 만큼 넓힌 영역의 잉크를 [1,2,1]/4 로 가로·세로 흐린 배열. 그림 밖은 0.
function blurred(img, [x0, y0, x1, y1], margin) {
  const X0 = x0 - margin, Y0 = y0 - margin, w = x1 - x0 + 1 + 2 * margin, h = y1 - y0 + 1 + 2 * margin;
  const raw = (x, y) => (x < 0 || y < 0 || x >= img.width || y >= img.height ? 0 : 255 - img.gray[y * img.width + x]);
  const tmp = new Float64Array(w * h), out = new Float64Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = X0 + i, y = Y0 + j;
    tmp[j * w + i] = (raw(x - 1, y) + 2 * raw(x, y) + raw(x + 1, y)) / 4;
  }
  const t = (i, j) => (j < 0 || j >= h ? 0 : tmp[j * w + i]);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out[j * w + i] = (t(i, j - 1) + 2 * t(i, j) + t(i, j + 1)) / 4;
  return { X0, Y0, w, h, v: out };
}

const SEARCH_MARGIN = 10;
export function alignedResidual(a, b, box, startShift = [0, 0]) {
  const [x0, y0, x1, y1] = box;
  const A = blurred(a, box, 0);
  const B = blurred(b, box, SEARCH_MARGIN);
  const bAt = (x, y) => { // B 의 쌍선형 보간(영역 밖 0)
    const fx = x - B.X0, fy = y - B.Y0;
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
    const g = (ii, jj) => (ii < 0 || jj < 0 || ii >= B.w || jj >= B.h ? 0 : B.v[jj * B.w + ii]);
    return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v;
  };
  const resid = (sx, sy) => {
    let num = 0, den = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const av = A.v[(y - y0) * A.w + (x - x0)];
      const bv = bAt(x - sx, y - sy);
      num += Math.abs(av - bv); den += av + bv;
    }
    return den ? num / den : 0;
  };
  const lim = SEARCH_MARGIN - 3;
  const clamp = (v) => Math.max(-lim, Math.min(lim, v));
  const c = [clamp(Math.round(startShift[0])), clamp(Math.round(startShift[1]))];
  let best = { r: Infinity, s: [0, 0] };
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const s = [clamp(c[0] + dx), clamp(c[1] + dy)];
    const r = resid(...s);
    if (r < best.r) best = { r, s };
  }
  for (const step of [0.5, 0.25, 0.125, 0.0625]) {
    for (let it = 0; it < 4; it++) {
      let moved = false;
      for (const [ddx, ddy] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        const s = [clamp(best.s[0] + ddx), clamp(best.s[1] + ddy)];
        const r = resid(...s);
        if (r < best.r - 1e-12) { best = { r, s }; moved = true; }
      }
      if (!moved) break;
    }
  }
  return { alignedResidual: best.r, alignShiftPx: Math.hypot(...best.s), alignShift: best.s };
}

export function compareRegion(a, b, box) {
  checkBox(a, box);
  checkBox(b, box);
  const A = stats(a, box);
  const B = stats(b, box);
  const [x0, y0, x1, y1] = box;
  const dx = A.cx - B.cx, dy = A.cy - B.cy;
  let diffPixels = 0, num = 0, den = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const da = dAt(a, x, y);
      if (Math.abs(da - dAt(b, x, y)) > DIFF_THRESHOLD) diffPixels++;
      const db = dx === 0 && dy === 0 ? dAt(b, x, y) : sample(b, x - dx, y - dy);
      num += Math.abs(da - db);
      den += da + db;
    }
  }
  const al = alignedResidual(a, b, box, [dx, dy]);
  return {
    inkRatio: A.ink / B.ink,
    strokeRatio: A.stroke / B.stroke,
    centroidShiftPx: Math.hypot(dx, dy),
    bboxDiffPx: Math.max(Math.abs(A.width - B.width), Math.abs(A.height - B.height)),
    diffPixels,
    shapeDiff: num / den,
    alignedResidual: al.alignedResidual,
    alignShiftPx: al.alignShiftPx,
  };
}

// 판정 후보 지표와 그 종류(수정 2차: span-measure.mjs 의 measureSpanPair 가 낸다). 'ratio' 는 max(v, 1/v) 로 접어
// 문턱과 비교하고, 'abs' 는 v 를 그대로 비교한다. 위치는 그림이 아니라 기하로 본다(visual-judge.mjs 의 compareGlyphOrigins).
// compareRegion 의 1차 지표들은 기록·시험용으로 남기고 판정 후보에서 뺐다.
export const METRIC_KIND = {
  hiInkRatio: 'ratio', hiStrokeRatio: 'ratio', hiResidual: 'abs', dsStrokeRatio: 'ratio', dsResidual: 'abs', natInkRatio: 'ratio',
};
export const foldMetric = (name, v) => (METRIC_KIND[name] === 'ratio' ? Math.max(v, 1 / v) : v);

export * from './visual-thresholds.mjs';
import { VISIBLE_THRESHOLDS } from './visual-thresholds.mjs';

// metrics 가 엔진 설정(engine = 'poppler@150' 같은 VISIBLE_THRESHOLDS 의 키)에서 채택된 지표의 문턱을 넘는가.
// 주의: visible=false 는 (1) 위치를 포함하지 않고(그림 정렬 뒤 모양만 본다), (2) INSTRUMENT_LIMITS 에 적힌
// 범주(예: 같은 굵기의 다른 고딕체)는 이 도구로 판정할 수 없다는 뜻이다. 그 범주가 걸리면 사람이 비교 그림을 본다.
export function isVisiblyDifferent(metrics, { engine } = {}) {
  const t = VISIBLE_THRESHOLDS[engine];
  if (!t) throw new Error(`문턱이 없는 엔진: ${engine} (있는 것: ${Object.keys(VISIBLE_THRESHOLDS).join(', ')})`);
  const reasons = [];
  for (const [name, th] of Object.entries(t.metrics)) {
    if (!th) continue;
    if (!Number.isFinite(metrics[name])) throw new Error(`채택 지표 ${name} 값이 없음(${metrics[name]}): 측정이 빠졌다`);
    const v = foldMetric(name, metrics[name]);
    if (v > th.threshold) reasons.push(`${name} ${+metrics[name].toFixed(4)} (기준 ${th.kind === 'ratio' ? `1/${th.threshold}~${th.threshold}` : th.threshold} 밖)`);
  }
  return { visible: reasons.length > 0, reasons };
}
