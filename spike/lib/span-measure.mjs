// 수정 2차 측정: 글자 묶음(span)을 잉크 골짜기에서 자른 창으로, 초과 표본(높은 해상도) 그림에서 정수 화소로 정렬해 잰다.
// (task-1-ruling-r2.md R2-a·R2-b. 아래 규칙은 보정을 다시 돌리기 전에 고정했다.)
//
// 그림: { width, height, gray, pxPerPt, offsetX = 0, offsetY = 0 } — offset 은 쪽 전체 그림에서 잘라 낸 자리(화소).
// a = 결과(변형), b = 정답(기준). 잉크 d = 255 − gray.
//
// 순서(높은 해상도 그림 hi):
//  1. 명목 창: 가로 = 두 span 의 원점~원점+전진폭 합집합, 세로 = 기준선 + 1.0em ~ 기준선 − 0.3em (em = 두 span 중 큰 값),
//     세로 여백 2화소(150dpi 기준, 해상도에 비례).
//  2. 정렬: 처음 이동 = 두 span 의 첫 글자 원점 차(반올림). 그 둘레 ±R 화소(R = ceil(0.3pt × 배율))에서 정수 이동만 탐색해
//     명목 창의 Σ|A−B| ÷ Σ(A+B) 가 가장 작은 이동을 고른다. 보간은 쓰지 않는다.
//     (판결문은 ±0.15pt 를 적었으나, 보정 neg 의 반화소 이동(bx50·by50)이 0.24pt 라 0.15pt 로는 그 이동을 찾을 수 없다.
//      보정 전에 0.3pt 로 정함. 화소로 올림하므로 실제 탐색 범위는 600dpi 에서 ±3화소 = ±0.36pt, mac 6400(7.6화소/pt)에서
//      ±3화소 ≈ ±0.39pt 다. 이 범위 안의 "그림에서만 생긴 이동"은 정렬이 흡수하므로, 찾은 이동과 추출 원점 차(기하)의 차이를
//      renderedShiftPt 로 내고 judgeSpan 이 POSITION_TOLERANCE_PT 를 넘으면 위치 결함 신호(positionSuspect)를 세운다(수정 3차).)
//  3. 잉크 골짜기 자르기: 왼쪽·오른쪽 끝을 각각 명목 끝 ±0.15em 안에서 "기준 + 정렬된 결과"의 세로 잉크 합이 가장 작은 열로
//     정한다(같으면 명목 끝에 가까운 열). 판결문은 기준 그림의 골짜기를 적었으나, 결과 글자가 더 넓으면(굵기·크기) 기준만의
//     골짜기가 결과 잉크를 자를 수 있어 두 그림 합의 골짜기로 정함(보정 전 결정). 골짜기 잉크는 valleyInk 로 기록한다.
//  4. 지표(창 A = 결과, B = 기준; 같은 크기, 결과는 정렬 이동만큼 옮긴 자리):
//     hiInkRatio   = ΣA ÷ ΣB
//     hiStrokeRatio= 굵기(A) ÷ 굵기(B), 굵기 = 2Σd ÷ Σ|∇d| (앞쪽 차분, 창 안 화소끼리만)
//     hiResidual   = Σ|A−B| ÷ Σ(A+B)
//     ds*          = 정렬한 두 창을 k×k 상자 평균으로 줄인 그림(k = round(배율 ÷ (150/72)), 150dpi 상당)에서의
//                    dsStrokeRatio·dsResidual. (잉크비는 상자 평균에서 변하지 않아 따로 두지 않음)
//  5. 원래 해상도 그림 nat 에서 natInkRatio: 3의 창을 pt 로 바꿔 nat 화소로 반올림한 창(결과는 정렬 이동을 nat 화소로 반올림해
//     옮김)의 잉크 합의 비. 낮은 해상도에서만 생기는 차이(힌팅·격자 맞춤)를 놓치지 않으려는 후보.
// 유효성(하나라도 어기면 status 'ERROR'): 두 그림 크기·배율·offset 같음, PDF.js 경고 없음, 창이 그림 안(정렬 탐색 포함),
//   창 위·아래 줄의 잉크 ≤ 창 잉크의 5%(두 그림 모두), 창 잉크 ≥ 화소 20개 분량(150dpi 기준, 면적 비례).
export const BAND_TOP_EM = 1.0;
export const BAND_BOTTOM_EM = 0.3;
export const VALLEY_EM = 0.15;
export const ALIGN_PT = 0.3;
export const REF_PX_PER_PT = 150 / 72;
export const MAX_EDGE_INK = 0.05;
export const MIN_INK_PX150 = 20;

const sameFrame = (a, b) => a.width === b.width && a.height === b.height && Math.abs(a.pxPerPt - b.pxPerPt) < 1e-9
  && (a.offsetX ?? 0) === (b.offsetX ?? 0) && (a.offsetY ?? 0) === (b.offsetY ?? 0);

// 쪽 좌표(pt, 아래가 0) → 그림 화소(잘라 낸 그림 기준, 실수)
const toPx = (img, pageHeightPt, xPt, yPt) => [xPt * img.pxPerPt - (img.offsetX ?? 0), (pageHeightPt - yPt) * img.pxPerPt - (img.offsetY ?? 0)];

function windowInk(img, x0, y0, w, h) {
  const out = new Float64Array(w * h);
  for (let j = 0; j < h; j++) {
    const row = (y0 + j) * img.width + x0;
    for (let i = 0; i < w; i++) out[j * w + i] = 255 - img.gray[row + i];
  }
  return out;
}
const inside = (img, x0, y0, x1, y1) => x0 >= 0 && y0 >= 0 && x1 < img.width && y1 < img.height;

function residual(A, B) {
  let num = 0, den = 0;
  for (let p = 0; p < A.length; p++) { num += Math.abs(A[p] - B[p]); den += A[p] + B[p]; }
  return den ? num / den : 0;
}
function stroke(D, w, h) {
  let sum = 0, grad = 0;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const d = D[j * w + i];
    sum += d;
    const gx = i + 1 < w ? D[j * w + i + 1] - d : 0;
    const gy = j + 1 < h ? D[(j + 1) * w + i] - d : 0;
    grad += Math.hypot(gx, gy);
  }
  return grad ? (2 * sum) / grad : 0;
}
const total = (D) => D.reduce((s, v) => s + v, 0);
function boxDown(D, w, h, k) {
  const W = Math.floor(w / k), H = Math.floor(h / k), out = new Float64Array(W * H);
  for (let J = 0; J < H; J++) for (let I = 0; I < W; I++) {
    let s = 0;
    for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += D[(J * k + j) * w + I * k + i];
    out[J * W + I] = s / (k * k);
  }
  return { D: out, w: W, h: H };
}
function edgeFraction(D, w, h) {
  let edge = 0;
  for (let i = 0; i < w; i++) edge += D[i] + D[(h - 1) * w + i];
  const t = total(D);
  return t ? edge / t : 0;
}

// hi: { a, b } 높은 해상도 그림, nat: { a, b } 원래 해상도 그림(없으면 natInkRatio 를 재지 않음).
export function measureSpanPair(hi, nat, spanA, spanB, pageHeightA, pageHeightB) {
  const errors = [];
  for (const [n, p] of [['hi', hi], ['nat', nat]]) {
    if (!p) continue;
    if (!sameFrame(p.a, p.b)) errors.push(`${n} 그림 틀 불일치 ${p.a.width}x${p.a.height}@${p.a.offsetX},${p.a.offsetY} / ${p.b.width}x${p.b.height}@${p.b.offsetX},${p.b.offsetY}`);
    for (const [k, im] of [['a', p.a], ['b', p.b]]) if (im.warnings?.length) errors.push(`PDF.js 경고(${n}.${k}): ${im.warnings.join(' | ').slice(0, 300)}`);
  }
  if (errors.length) return { status: 'ERROR', errors };
  const { a, b } = hi;
  const s = b.pxPerPt, scale = s / REF_PX_PER_PT;
  const em = Math.max(spanA.emPt, spanB.emPt);
  const marginY = Math.ceil(2 * scale);
  // 1. 명목 창(기준 그림 좌표)
  const [bx0, bTop] = toPx(b, pageHeightB, Math.min(spanA.x0, spanB.x0), spanB.baseline + BAND_TOP_EM * em);
  const [bx1, bBot] = toPx(b, pageHeightB, Math.max(spanA.x1, spanB.x1), spanB.baseline - BAND_BOTTOM_EM * em);
  const nx0 = Math.round(bx0), nx1 = Math.round(bx1);
  const y0 = Math.floor(bTop) - marginY, y1 = Math.ceil(bBot) + marginY;
  // 2. 정렬
  const [ax0, ay0] = toPx(a, pageHeightA, spanA.x0, spanA.baseline);
  const [cx0, cy0] = toPx(b, pageHeightB, spanB.x0, spanB.baseline);
  const start = [Math.round(ax0 - cx0), Math.round(ay0 - cy0)];
  const R = Math.ceil(ALIGN_PT * s);
  const V = Math.ceil(VALLEY_EM * em * s);
  const L = nx0 - V - R - 1, T = y0 - R - 1;
  if (!inside(b, nx0 - V, y0, nx1 + V, y1) || !inside(a, L + start[0], T + start[1], nx1 + V + R + 1 + start[0], y1 + R + 1 + start[1])) {
    return { status: 'ERROR', errors: [`창이 그림 밖 x ${nx0}..${nx1} y ${y0}..${y1} 그림 ${b.width}x${b.height}`] };
  }
  const w0 = nx1 - nx0 + 1, h0 = y1 - y0 + 1;
  const B0 = windowInk(b, nx0, y0, w0, h0);
  let best = { r: Infinity, s: start };
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    const sh = [start[0] + dx, start[1] + dy];
    const r = residual(windowInk(a, nx0 + sh[0], y0 + sh[1], w0, h0), B0);
    if (r < best.r - 1e-12 || (Math.abs(r - best.r) <= 1e-12 && Math.hypot(dx, dy) < Math.hypot(best.s[0] - start[0], best.s[1] - start[1]))) best = { r, s: sh };
  }
  const [sx, sy] = best.s;
  // 3. 골짜기 자르기
  const colInk = (x) => {
    let t = 0;
    for (let y = y0; y <= y1; y++) t += 510 - b.gray[y * b.width + x] - a.gray[(y + sy) * a.width + x + sx];
    return t;
  };
  const valley = (nominal) => {
    let bestX = nominal, bestV = Infinity;
    for (let x = nominal - V; x <= nominal + V; x++) {
      const v = colInk(x);
      if (v < bestV || (v === bestV && Math.abs(x - nominal) < Math.abs(bestX - nominal))) { bestV = v; bestX = x; }
    }
    return { x: bestX, ink: bestV };
  };
  const vl = valley(nx0), vr = valley(nx1);
  if (vr.x - vl.x < 2) return { status: 'ERROR', errors: [`골짜기 창이 너무 좁음 ${vl.x}..${vr.x}`] };
  const wx0 = vl.x, wx1 = vr.x, w = wx1 - wx0 + 1, h = h0;
  const A = windowInk(a, wx0 + sx, y0 + sy, w, h), B = windowInk(b, wx0, y0, w, h);
  const inkA = total(A), inkB = total(B);
  const minInk = MIN_INK_PX150 * 255 * scale * scale;
  if (Math.min(inkA, inkB) < minInk) errors.push(`창 잉크 부족 ${Math.round(inkA)}/${Math.round(inkB)} < ${Math.round(minInk)}`);
  const edge = Math.max(edgeFraction(A, w, h), edgeFraction(B, w, h));
  if (edge > MAX_EDGE_INK) errors.push(`창 위·아래 줄 잉크 ${edge.toFixed(3)} > ${MAX_EDGE_INK}`);
  const colMean = (inkA + inkB) / w;
  const valleyInk = +(Math.max(vl.ink, vr.ink) / (colMean || 1)).toFixed(4); // 골짜기 열 잉크 ÷ 창의 열 평균 잉크
  // 그림 정렬 이동 − 기하 원점 차(pt). 기하가 맞는데 그림만 옮겨졌으면 커진다.
  const renderedShiftPt = +(Math.hypot(sx - (ax0 - cx0), sy - (ay0 - cy0)) / s).toFixed(4);
  const win = { x0: wx0, y0, x1: wx1, y1, shift: [sx, sy], valleyInk, renderedShiftPt };
  if (errors.length) return { status: 'ERROR', errors, window: win };
  // 4. 지표
  const k = Math.max(1, Math.round(scale));
  const dA = boxDown(A, w, h, k), dB = boxDown(B, w, h, k);
  const metrics = {
    hiInkRatio: inkA / inkB,
    hiStrokeRatio: stroke(A, w, h) / stroke(B, w, h),
    hiResidual: residual(A, B),
    dsStrokeRatio: stroke(dA.D, dA.w, dA.h) / stroke(dB.D, dB.w, dB.h),
    dsResidual: residual(dA.D, dB.D),
  };
  // 5. 원래 해상도 잉크비
  if (nat) {
    const t = nat.b.pxPerPt / s;
    const conv = (x, off, natOff) => Math.round((x + off) * t) - natOff;
    const n0 = conv(wx0, b.offsetX ?? 0, nat.b.offsetX ?? 0), n1 = conv(wx1 + 1, b.offsetX ?? 0, nat.b.offsetX ?? 0) - 1;
    const m0 = conv(y0, b.offsetY ?? 0, nat.b.offsetY ?? 0), m1 = conv(y1 + 1, b.offsetY ?? 0, nat.b.offsetY ?? 0) - 1;
    const nsx = Math.round(sx * t), nsy = Math.round(sy * t);
    if (!inside(nat.b, n0, m0, n1, m1) || !inside(nat.a, n0 + nsx, m0 + nsy, n1 + nsx, m1 + nsy)) {
      return { status: 'ERROR', errors: ['원래 해상도 창이 그림 밖'], window: win };
    }
    const nA = total(windowInk(nat.a, n0 + nsx, m0 + nsy, n1 - n0 + 1, m1 - m0 + 1));
    const nB = total(windowInk(nat.b, n0, m0, n1 - n0 + 1, m1 - m0 + 1));
    const natMin = MIN_INK_PX150 * 255 * (nat.b.pxPerPt / REF_PX_PER_PT) ** 2;
    if (Math.min(nA, nB) < natMin) return { status: 'ERROR', errors: [`원래 해상도 창 잉크 부족 ${nA}/${nB}`], window: win };
    metrics.natInkRatio = nA / nB;
    win.nat = { x0: n0, y0: m0, x1: n1, y1: m1, shift: [nsx, nsy] };
  }
  return { status: 'OK', errors, window: win, metrics };
}
