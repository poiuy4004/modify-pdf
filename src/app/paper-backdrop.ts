// 서명 그림의 바탕(종이) 지우기(과제 17 수정 1회차 — 검토 I1). 휴대폰으로 찍은 서명 사진은 종이가 흰색이 아니고(베이지·회색),
// 조명이 한쪽으로 기울거나 그림자가 지고, JPEG 얼룩이 있다. 그래서 바탕색을 그림마다 추정한다.
//  1. 그림을 칸(cell)으로 나누고, 칸마다 밝기 히스토그램을 모은다. 칸의 바탕 밝기는 밝기 80 백분위(잉크는 종이보다 어둡고 드물다),
//     바탕색은 그 밝기 둘레 화소들의 평균색이다. 잉크가 많은 칸·투명한 칸은 이웃 칸으로 채우고, 3×3 중앙값으로 튀는 칸을 누른다.
//     화소마다 칸 가운데 사이를 겹선형으로 이어 바탕색 B(x,y)를 얻는다 — 조명 기울기·부드러운 그림자를 따라간다.
//     굵은 획·도장(과제 17 수정 3회차 — 재검토 I1): 잉크가 한 칸을 거의 덮으면 그 칸의 80 백분위가 잉크 밝기가 된다. 그래서 칸 추정을
//     그림 전체의 바탕(전체 밝기 90 백분위 둘레의 색 — 잉크는 드물다)과 대조해, 전체 바탕의 GLOBAL_DROP 배보다 어둡거나 이웃 칸보다
//     NEIGHBOUR_DROP 넘게 어두운 칸은 "모름"으로 두고 이웃으로 채운다(조명 기울기·그림자는 칸 사이로 서서히 변하므로 따라간다).
//     또 그림 전체 바탕보다 KEEP_DK 이상 어두운 화소는 칸 추정과 상관없이 잉크로 둔다(추정이 틀려도 진한 잉크에 구멍이 나지 않는 하한).
//  2. 믿을 수 있는지: 바탕 밝기 둘레(±16)에 드는 화소가 절반 이상이고 바탕이 어둡지 않으면(중앙값 96 이상) 믿는다. 아니면(사진처럼
//     고르지 않은 바탕) 흰 종이로 보고 거의 흰 곳만 지운다(FALLBACK — 반투명 막이 생기지 않게 나머지는 그대로 불투명).
//  3. 화소 P 의 어둡기 dk = max_c (B_c − P_c)·255 / B_c(바탕보다 밝은 채널은 0 — 종이의 반사광을 잉크로 보지 않는다).
//     dk ≤ t0 이면 투명(바탕 — t0 는 종이 얼룩의 크기로 정한다), dk ≥ t1 이면 그대로(잉크), 사이는 a = (dk − t0)/(t1 − t0) 로 부드럽게 —
//     그리고 색에서 바탕색을 걷어 낸다: P = a·C + (1 − a)·B 로 보고 C 를 푼다(unblend). 그래서 가장자리의 바탕색 띠가 줄어들고(a 가 실제 덮임보다 커 1~2px 옅은 띠는 남을 수 있다 — 색 종이에서 더),
//     같은 바탕 위에 다시 얹으면 원래 값과 같다(C 가 0~255 로 잘리지 않는 범위 — 바탕보다 어두운 잉크의 가장자리). 원래 알파에 곱한다.
//  흰 종이(B = 255, t0 = 15, t1 = 127)이면 dk = 255 − min(R,G,B) 라 과제 17 의 처음 규칙(240 이상 투명·128 이하 그대로)과 같다.
//  한계: 칼처럼 끊긴 그림자 경계는 겹선형 보간이 계단을 따르지 못해 옅은 띠(알파 수십)가 남을 수 있다(재검토 Minor 1).
// 워커 안에서 돈다(image-worker.ts → image-convert.ts). 400만 화소에서 걸리는 시간은 task-17-report.md 「수정 1회차」.

/** 흰 종이의 투명 문턱·잉크 문턱(어둡기, 0~255) — 240·128 에 해당 */
export const WHITE_T0 = 15;
export const INK_T1 = 127;
/** 추정을 믿지 못할 때: 거의 흰 곳(min 채널 240 이상)만 지우고 224 이하는 그대로 */
const FALLBACK_T1 = 31;
/** 종이 얼룩에 맞춰 올리는 투명 문턱의 상한 */
const MAX_T0 = 60;
const BINS = 64; // 밝기 4 단계씩
const TOL_BINS = 4; // ±16
const MIN_PAPER_SHARE = 0.5;
const MIN_PAPER_LEVEL = 96;
/** 칸 바탕 밝기가 전체 바탕 밝기의 이 배보다 어두우면 그 칸은 잉크가 덮은 것으로 본다(50% 조명 기울기까지 따라간다) */
const GLOBAL_DROP = 0.45;
/** 칸 바탕 밝기가 이웃 칸(5×5) 중앙값보다 이만큼 넘게 어두우면 모름 */
const NEIGHBOUR_DROP = 40;
/** 그림 전체 바탕보다 이만큼(어둡기 0~255) 이상 어두운 화소는 언제나 잉크(그대로) — 50% 그늘(127)보다 크고 진한 색 잉크(≥ 200)보다 작다 */
export const KEEP_DK = 160;

export interface PaperModel {
  readonly reliable: boolean;
  /** 그림 전체의 바탕색(KEEP_DK 하한의 기준). null 이면 하한 없음(흰 종이 규칙 — t1 이 이미 하한) */
  readonly paper: readonly [number, number, number] | null;
  readonly t0: number;
  readonly t1: number;
  /** y 줄의 바탕색을 out(너비 × 3)에 채운다 */
  row(y: number, out: Float32Array): void;
}

const luma = (r: number, g: number, b: number): number => (r * 2 + g * 5 + b) >> 3;

/** 흰 종이(바탕 255)로 본 모형 — t1 을 주면 그 잉크 문턱 */
export function whitePaper(t1 = INK_T1, reliable = true): PaperModel {
  return { reliable, paper: null, t0: WHITE_T0, t1, row: (_y, out) => void out.fill(255) };
}

/** 칸마다의 밝기 히스토그램(개수·색 합) */
export class PaperStats {
  readonly cell: number;
  readonly gw: number;
  readonly gh: number;
  readonly count: Float64Array;
  readonly sums: Float64Array;
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.cell = Math.max(16, Math.ceil(Math.max(width, height) / 32));
    this.gw = Math.ceil(width / this.cell);
    this.gh = Math.ceil(height / this.cell);
    this.count = new Float64Array(this.gw * this.gh * BINS);
    this.sums = new Float64Array(this.gw * this.gh * BINS * 3);
  }

  /** y0 줄부터의 RGBA 묶음을 더한다(알파 128 미만은 바탕 추정에 쓰지 않는다) */
  add(data: Uint8ClampedArray, y0: number): void {
    const w = this.width;
    for (let i = 0; i + 3 < data.length; i += 4) {
      if (data[i + 3]! < 128) continue;
      const p = i >> 2;
      const x = p % w, y = y0 + ((p - x) / w);
      const cellIndex = Math.floor(y / this.cell) * this.gw + Math.floor(x / this.cell);
      const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
      const k = cellIndex * BINS + (luma(r, g, b) >> 2);
      const sums = this.sums, j = k * 3;
      this.count[k] = this.count[k]! + 1;
      sums[j] = sums[j]! + r;
      sums[j + 1] = sums[j + 1]! + g;
      sums[j + 2] = sums[j + 2]! + b;
    }
  }

  model(): PaperModel {
    return paperModel(this);
  }
}

interface CellEstimate {
  readonly color: [number, number, number] | null; // null = 바탕을 모름(투명·잉크가 많음)
  readonly inTol: number;
  readonly total: number;
  readonly level: number;
  readonly noise: number;
}

/** 한 칸: 80 백분위 밝기 칸(bin)과 그 둘레 화소의 평균색, 둘레에 드는 화소 수, 30 백분위까지의 어둡기(얼룩) */
function estimateCell(s: PaperStats, c: number): CellEstimate {
  const base = c * BINS;
  let total = 0;
  for (let b = 0; b < BINS; b++) total += s.count[base + b]!;
  if (total < (s.cell * s.cell) / 8) return { color: null, inTol: 0, total, level: 0, noise: 0 };
  const at = (q: number): number => {
    let acc = 0;
    for (let b = 0; b < BINS; b++) if ((acc += s.count[base + b]!) >= q * total) return b;
    return BINS - 1;
  };
  const p80 = at(0.8), p30 = at(0.3);
  let n = 0, r = 0, g = 0, bl = 0;
  for (let b = Math.max(0, p80 - TOL_BINS); b <= Math.min(BINS - 1, p80 + TOL_BINS); b++) {
    const k = base + b;
    n += s.count[k]!;
    r += s.sums[k * 3]!;
    g += s.sums[k * 3 + 1]!;
    bl += s.sums[k * 3 + 2]!;
  }
  const level = p80 * 4 + 2;
  const noise = level > 0 ? ((p80 - p30) * 4 * 255) / level : 0;
  const color: [number, number, number] | null = n >= total * 0.3 ? [r / n, g / n, bl / n] : null;
  return { color, inTol: n, total, level, noise };
}

const median = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b);
  return s[s.length >> 1]!;
};

/** 모르는 칸을 이웃 칸의 평균으로 채운다(이웃이 없으면 다음 바퀴로). 채울 칸이 남지 않거나 더 채우지 못하면 멈춘다 */
function fillUnknown(grid: ([number, number, number] | null)[], gw: number, gh: number): void {
  for (let pass = 0; pass < gw + gh; pass++) {
    const next = grid.slice();
    let missing = 0;
    for (let i = 0; i < grid.length; i++) {
      if (grid[i] !== null) continue;
      const x = i % gw, y = (i - x) / gw;
      const near = neighbours(grid, gw, gh, x, y);
      if (near.length === 0) missing++;
      else next[i] = [0, 1, 2].map((k) => near.reduce((a, c) => a + c[k]!, 0) / near.length) as [number, number, number];
    }
    grid.splice(0, grid.length, ...next);
    if (missing === 0) return;
  }
}

function neighbours(grid: ([number, number, number] | null)[], gw: number, gh: number, x: number, y: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      const v = nx >= 0 && ny >= 0 && nx < gw && ny < gh ? grid[ny * gw + nx] : null;
      if (v != null) out.push(v);
    }
  }
  return out;
}

/** 그림 전체: 밝기 90 백분위 칸(bin)과 그 둘레(±16) 화소의 평균색 — 잉크가 그림의 10% 넘게 덮어도 바탕을 가리킨다 */
function globalPaper(s: PaperStats): { level: number; color: [number, number, number] } | null {
  const count = new Float64Array(BINS), sums = new Float64Array(BINS * 3);
  for (let c = 0; c < s.gw * s.gh; c++) {
    for (let b = 0; b < BINS; b++) {
      const k = c * BINS + b;
      count[b] = count[b]! + s.count[k]!;
      for (let j = 0; j < 3; j++) sums[b * 3 + j] = sums[b * 3 + j]! + s.sums[k * 3 + j]!;
    }
  }
  const total = count.reduce((a, v) => a + v, 0);
  if (total === 0) return null;
  let acc = 0, p90 = BINS - 1;
  for (let b = 0; b < BINS; b++) if ((acc += count[b]!) >= 0.9 * total) { p90 = b; break; }
  let n = 0;
  const color: [number, number, number] = [0, 0, 0];
  for (let b = Math.max(0, p90 - TOL_BINS); b <= Math.min(BINS - 1, p90 + TOL_BINS); b++) {
    n += count[b]!;
    for (let j = 0; j < 3; j++) color[j] = color[j]! + sums[b * 3 + j]!;
  }
  return { level: p90 * 4 + 2, color: color.map((v) => Math.max(1, v / Math.max(1, n))) as [number, number, number] };
}

/** 잉크가 덮은 칸을 모름으로(머리 주석 1 — 굵은 획): 전체 바탕보다 훨씬 어둡거나 이웃 칸(5×5)보다 훨씬 어두운 칸 */
function rejectInkCells(cells: CellEstimate[], gw: number, gh: number, globalLevel: number): ([number, number, number] | null)[] {
  const level = cells.map((c) => (c.color !== null && c.level >= globalLevel * GLOBAL_DROP ? c.level : null));
  return cells.map((c, i) => {
    const own = level[i];
    if (own == null) return null;
    const x = i % gw, y = (i - x) / gw, near: number[] = [];
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx, ny = y + dy, v = nx >= 0 && ny >= 0 && nx < gw && ny < gh ? level[ny * gw + nx] : null;
        if (v != null) near.push(v);
      }
    }
    return own < median(near) - NEIGHBOUR_DROP ? null : c.color;
  });
}

/** 칸마다 추정 → 믿을 수 있는지 → 잉크 칸을 버리고 채운 뒤 3×3 중앙값으로 고른 바탕 격자 */
function paperModel(s: PaperStats): PaperModel {
  const cells = Array.from({ length: s.gw * s.gh }, (_, c) => estimateCell(s, c));
  const total = cells.reduce((a, c) => a + c.total, 0);
  const known = cells.filter((c) => c.color !== null);
  const share = total > 0 ? cells.reduce((a, c) => a + c.inTol, 0) / total : 0;
  const global = globalPaper(s);
  if (global === null || known.length === 0 || share < MIN_PAPER_SHARE || median(known.map((c) => c.level)) < MIN_PAPER_LEVEL) {
    return whitePaper(FALLBACK_T1, false);
  }
  const grid = rejectInkCells(cells, s.gw, s.gh, global.level);
  if (grid.every((c) => c === null)) return whitePaper(FALLBACK_T1, false);
  fillUnknown(grid, s.gw, s.gh);
  const smooth = grid.map((_, i) => {
    const x = i % s.gw, near = neighbours(grid, s.gw, s.gh, x, (i - x) / s.gw);
    return [0, 1, 2].map((k) => Math.max(1, median(near.map((c) => c[k]!)))) as [number, number, number];
  });
  const t0 = Math.min(MAX_T0, Math.max(WHITE_T0, Math.round(2 * median(known.map((c) => c.noise)))));
  return { reliable: true, paper: global.color, t0, t1: INK_T1, row: (y, out) => interpolateRow(smooth, s, y, out) };
}

/** 칸 가운데 사이를 겹선형으로(가장자리 바깥은 가장 가까운 칸) */
function interpolateRow(grid: [number, number, number][], s: PaperStats, y: number, out: Float32Array): void {
  const fy = Math.min(s.gh - 1, Math.max(0, (y + 0.5) / s.cell - 0.5));
  const y0 = Math.floor(fy), y1 = Math.min(s.gh - 1, y0 + 1), ty = fy - y0;
  for (let x = 0; x < s.width; x++) {
    const fx = Math.min(s.gw - 1, Math.max(0, (x + 0.5) / s.cell - 0.5));
    const x0 = Math.floor(fx), x1 = Math.min(s.gw - 1, x0 + 1), tx = fx - x0;
    const a = grid[y0 * s.gw + x0]!, b = grid[y0 * s.gw + x1]!, c = grid[y1 * s.gw + x0]!, d = grid[y1 * s.gw + x1]!;
    for (let k = 0; k < 3; k++) {
      const top = a[k]! + (b[k]! - a[k]!) * tx, bottom = c[k]! + (d[k]! - c[k]!) * tx;
      out[x * 3 + k] = top + (bottom - top) * ty;
    }
  }
}

/** 바탕색 bg 에 대한 화소의 어둡기(머리 주석 3 의 dk) */
function darkness(d: Uint8ClampedArray, i: number, bg: readonly [number, number, number]): number {
  let dk = 0;
  for (let c = 0; c < 3; c++) {
    const v = ((bg[c]! - d[i + c]!) * 255) / bg[c]!;
    if (v > dk) dk = v;
  }
  return dk;
}

/** 화소 하나(i 바이트부터)의 바탕을 걷는다(머리 주석 3). bg 는 그 화소의 바탕색(j 부터 셋) */
export function unpaperPixel(d: Uint8ClampedArray, i: number, bg: ArrayLike<number>, j: number, t0: number, t1: number): void {
  let dk = 0;
  for (let c = 0; c < 3; c++) {
    const b = bg[j + c]!;
    const v = ((b - d[i + c]!) * 255) / b;
    if (v > dk) dk = v;
  }
  if (dk >= t1) return;
  if (dk <= t0) {
    d[i + 3] = 0;
    return;
  }
  const a = (dk - t0) / (t1 - t0);
  for (let c = 0; c < 3; c++) d[i + c] = (d[i + c]! - (1 - a) * bg[j + c]!) / a;
  d[i + 3] = d[i + 3]! * a;
}

/** y0 줄부터의 RGBA 묶음에서 바탕을 걷는다(rowBuf 는 너비 × 3) */
export function unpaperRows(data: Uint8ClampedArray, y0: number, width: number, model: PaperModel, rowBuf: Float32Array): void {
  const rows = data.length / 4 / width;
  const g = model.paper;
  for (let r = 0; r < rows; r++) {
    model.row(y0 + r, rowBuf);
    const base = r * width * 4;
    for (let x = 0; x < width; x++) {
      const i = base + x * 4;
      if (g !== null && darkness(data, i, g) >= KEEP_DK) continue; // 진한 잉크는 칸 추정과 상관없이 그대로(머리 주석 1)
      unpaperPixel(data, i, rowBuf, x * 3, model.t0, model.t1);
    }
  }
}
