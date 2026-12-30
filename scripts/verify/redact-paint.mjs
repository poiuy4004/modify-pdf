// 5단계 B1 과제 13 ④ 의 화소 값: 가리기 없는 저장과 결과를 두 그리개(PDF.js·pdftoppm)로 그려 영역 안 검정과 상자 밖 다른 화소를 센다.
// 수정 1차(조사 Class A): 영역 상자를 **실제 그림의 화소 좌표**로 옮긴다. rasterPdfjs 는 캔버스를 Math.round 한 크기로 그림 전체를 줄이거나 늘리므로
// (object-pdf.mjs — 다른 검증 22곳이 쓰므로 고치지 않는다) 그 배율 sx·sy 를 곱한 소수 상자를 쓰고, 소수 끝에서 INSET_PX 이상 안쪽인 칸만 센다(그리개별 규칙 — innerCells).
// pdftoppm 은 압축하지 않고(배율 1) UserUnit 을 모른다(2026-12-28 실측: UserUnit 2 쪽도 72pt = 100dpi 에서 100화소) — 그래서 userUnit 1 로 옮긴다.
// 수정 1차(조사 Class B): 흔들림 구역(다시 쓴 찍기의 남은 글자) 안 차이는 따로 세고, 있으면 ALT_DPI 로 다시 그려 확인한다(redact-criteria.mjs checkPaint).
import { readFileSync, rmSync } from "node:fs";
import { applyMatrix, pageViewMatrix } from "../../src/core/coords.ts";
import { grow } from "./box-util.mjs";
import { poppler } from "./edit-checks.mjs";
import { diffOutside } from "./object-checks.mjs";
import { SCALE } from "./object-criteria.mjs";
import { popplerPage, rasterPdfjs } from "./object-pdf.mjs";
import { POPPLER_DPI } from "./poppler.mjs";
import { readPpm } from "./raster.mjs";
import { BLACK_TOL } from "./redact-criteria.mjs";
import { NODE_DECODER_ENV } from "../../src/engine/test-support/decoder-env.ts";

/**
 * PDF.js 그리개의 풀개 폴더(5단계 B2 과제 11): 없으면 PDF.js 가 JPX·JBIG2·CCITT 그림을 그리지 못해(test-support/pdfjs-raster.ts) 두 저장 모두 빈 자리로 같게 그린다 —
 * B2 는 그 그림을 다시 쓰므로 그려야 견줄 수 있다. B1 보고(stage5b1)는 이것 없이 그렸다
 */
export const WASM = { wasmUrl: NODE_DECODER_ENV.wasmUrl };

/** 화소 비교에서 빼는 상자의 여유(pt — A 의 EXTENT_MARGIN 과 같다: 경계의 앤티에일리어싱) */
export const SKIP_MARGIN = 2;
/**
 * 영역 안 검정을 볼 때 소수 끝에서 안쪽으로 두는 거리(화소 — 부동소수 끝자리 여유). 그리개마다 칸을 고르는 규칙이 다르다(innerCells):
 * PDF.js 캔버스는 덮인 넓이만큼 칠하므로(앤티에일리어싱) 칸 전체가 INSET_PX 안쪽인 칸, pdftoppm(Splash)은 축 정렬 사각형 채우기를 앤티에일리어싱 없이
 * 화소 가운데 규칙으로 칠하므로(2026-12-28 실측: 오른쪽 끝 132.45화소 → 마지막 칸 131, 132.55 → 132, 값은 0 또는 255) 가운데가 INSET_PX 안쪽인 칸.
 * 어느 격자 자리에서든 드러나는 빈틈: poppler 1 + INSET_PX = 1.25화소, PDF.js 는 반쯤 덮인 칸이 BLACK_TOL(8/255)을 넘어야 하므로 약 1.28화소.
 * 1pt(100dpi 1.39화소) 덜 칠한 것을 잡는다(redact-checks.test.mjs)
 */
export const INSET_PX = 0.25;
/** 흔들림 구역에 다른 화소가 있을 때 다시 그리는 해상도(dpi — 조사 Class B: 100dpi 정수 화소 경계에 걸린 원점이 101dpi 에서는 경계가 아니다) */
export const ALT_DPI = 101;

/** 쪽 공간 사각형 → 화면 사각형(반올림 없음 — pageViewMatrix 는 PDF.js getViewport 와 같다. g.userUnit 을 곱한다) */
export function screenRect(g, scale, r) {
  const m = pageViewMatrix(g, scale);
  const pts = [[r[0], r[1]], [r[2], r[1]], [r[0], r[3]], [r[2], r[3]]].map(([x, y]) => applyMatrix(m, { x: x + g.box[0], y: y + g.box[1] }));
  return [Math.min(...pts.map((p) => p.x)), Math.min(...pts.map((p) => p.y)), Math.max(...pts.map((p) => p.x)), Math.max(...pts.map((p) => p.y))];
}

/** UserUnit 을 모르는 poppler(pdftoppm·pdftotext)의 쪽 기하 */
export const popplerGeometry = (g) => ({ ...g, userUnit: 1 });

/**
 * 그림 하나의 화소 틀: 쪽 공간 사각형 → 그 그림의 소수 화소 상자. PDF.js 그림은 캔버스 크기 / viewport 크기(압축 배율), poppler 그림은 배율 1.
 * raster 가 null 이면 null
 */
export function pixelFrame(g, scale, raster, squeezed) {
  if (raster === null) return null;
  const [, , vw, vh] = screenRect(g, scale, [0, 0, g.box[2] - g.box[0], g.box[3] - g.box[1]]);
  const [sx, sy] = squeezed ? [raster.width / vw, raster.height / vh] : [1, 1];
  return (r) => { const b = screenRect(g, scale, r); return [b[0] * sx, b[1] * sy, b[2] * sx, b[3] * sy]; };
}

/**
 * 소수 화소 상자 → 검정이어야 할 칸의 범위(양 끝 포함 — 칸 x 는 [x, x+1]). coverage(PDF.js): 칸 전체가 끝에서 INSET_PX 이상 안쪽,
 * 아니면(pdftoppm 화소 가운데 규칙): 가운데 x + 0.5 가 끝에서 INSET_PX 이상 안쪽
 */
export const innerCells = ([x0, y0, x1, y1], coverage) => (coverage
  ? [Math.ceil(x0 + INSET_PX), Math.ceil(y0 + INSET_PX), Math.floor(x1 - INSET_PX) - 1, Math.floor(y1 - INSET_PX) - 1]
  : [Math.ceil(x0 + INSET_PX - 0.5), Math.ceil(y0 + INSET_PX - 0.5), Math.floor(x1 - INSET_PX - 0.5), Math.floor(y1 - INSET_PX - 0.5)]);
/** 소수 화소 상자 → 닿는 칸 모두(diffOutside 의 skip — 양 끝 포함) */
export const outerCells = ([x0, y0, x1, y1]) => [Math.floor(x0), Math.floor(y0), Math.ceil(x1), Math.ceil(y1)];

/** 그림(RGBA·RGB)에서 칸 범위들 안(그림 밖은 자름)의 화소 수와 검정이 아닌(채널 > BLACK_TOL) 수 */
export function blackIn(r, cells) {
  if (r === null) return null;
  let total = 0, light = 0;
  for (const [x0, y0, x1, y1] of cells) {
    for (let y = Math.max(0, y0); y <= Math.min(r.height - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(r.width - 1, x1); x++) {
        const i = (y * r.width + x) * r.channels;
        total++;
        if (r.data[i] > BLACK_TOL || r.data[i + 1] > BLACK_TOL || r.data[i + 2] > BLACK_TOL) light++;
      }
    }
  }
  return { total, light };
}

/** pdftoppm 으로 쪽(1부터)을 dpi 로 그린다(-cropbox). 실패하면 null */
function popplerAt(path, n, password, prefix, dpi) {
  if (dpi === POPPLER_DPI) return popplerPage(path, n, password, prefix).raster;
  const r = poppler("pdftoppm", [...(password ? ["-upw", password] : []), "-cropbox", "-r", String(dpi), "-f", String(n), "-l", String(n), "-singlefile", path, prefix]);
  if (!r.ok) return null;
  try { return readPpm(new Uint8Array(readFileSync(`${prefix}.ppm`))); } finally { rmSync(`${prefix}.ppm`, { force: true }); }
}

/** 한 그리개의 두 그림(bare·out)을 dpi 로: { a, b, frame(쪽 공간 → 소수 화소) } */
async function renderPair(tool, { bare, out, n, password, g, workDir }, dpi) {
  const scale = dpi / 72;
  if (tool === "pdfjs") {
    const [a, b] = [await rasterPdfjs(bare.bytes, n, scale, password, WASM), await rasterPdfjs(out.bytes, n, scale, password, WASM)];
    return { a, b, frame: pixelFrame(g, scale, b, true) };
  }
  const a = popplerAt(bare.path, n, password, `${workDir}/r4a`, dpi), b = popplerAt(out.path, n, password, `${workDir}/r4b`, dpi);
  return { a, b, frame: pixelFrame(popplerGeometry(g), scale, b, false) };
}

const count = (a, b, skip) => (a === null || b === null ? -1 : diffOutside(a, b, skip).count);
const within = (cells, x, y) => cells.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1);

/**
 * 손실 원본을 다시 쓴 그리기 상자(boxes — 칸 범위) 안, skip 밖 화소의 성분 차: { pixels, mean(성분 차 평균), max, over(성분 차 > 16 인 화소) }.
 * 그림이 없거나 크기가 다르면 null(5단계 B2 과제 11 — 조정자 결정: poppler 는 평균 ≤ 2 로 판정, 최대·큰 차는 기록).
 * 겹친 상자의 화소는 한 번만 센다(고침 1 M1 — 앞 상자에 든 화소는 건너뛴다)
 */
export function boxDiffStats(a, b, boxes, skip) {
  if (a === null || b === null || a.width !== b.width || a.height !== b.height || a.channels !== b.channels) return null;
  let pixels = 0, sum = 0, max = 0, over = 0;
  for (const [bi, [x0, y0, x1, y1]] of boxes.entries()) {
    const before = boxes.slice(0, bi);
    for (let y = Math.max(0, y0); y <= Math.min(a.height - 1, y1); y++) {
      for (let x = Math.max(0, x0); x <= Math.min(a.width - 1, x1); x++) {
        if (within(skip, x, y) || within(before, x, y)) continue;
        const i = (y * a.width + x) * a.channels;
        let worst = 0;
        for (let k = 0; k < Math.min(3, a.channels); k++) { const d = Math.abs(a.data[i + k] - b.data[i + k]); sum += d; worst = Math.max(worst, d); }
        pixels++;
        max = Math.max(max, worst);
        if (worst > 16) over++;
      }
    }
  }
  return { pixels, mean: pixels === 0 ? 0 : sum / (pixels * Math.min(3, a.channels)), max, over };
}

/**
 * ④ 의 값: 가리기 없는 저장(bare)과 결과(out)를 두 그리개로 그려 영역 안 검정과 밖 다른 화소를 센다(redact-criteria.mjs checkPaint 의 꼴).
 * areas·skip(뺀 글자 판정·지운 주석, B2: 통째로 지운 그리기 상자·채운 칸 + 1칸 — D24)·jitter(흔들림 구역 글자 상자)는 쪽 공간. bare·out: { bytes, path }, n: 쪽 번호(1부터).
 * lossy(5단계 B2 과제 11): 손실 원본을 다시 쓴 그리기 상자(쪽 공간) — poppler 는 이 상자를 문턱 0 에서 빼고 boxDiffStats(평균 ≤ 2 판정)로 따로 잰다.
 * PDF.js 는 그대로 문턱 0(node PDF.js 그리기 길의 표본이 칸 밖에서 같다 — 조정자 결정)
 */
export async function paintValues({ bare, out, n, password, g, areas, skip, jitter = [], lossy = [], workDir }) {
  const io = { bare, out, n, password, g, workDir };
  const black = {}, outside = {}, lossyStats = {};
  for (const tool of ["pdfjs", "poppler"]) {
    const { a, b, frame } = await renderPair(tool, io, POPPLER_DPI);
    black[tool] = frame === null ? null : blackIn(b, areas.map((r) => innerCells(frame(r), tool === "pdfjs")));
    if (frame === null || a === null) { outside[tool] = null; continue; }
    const skipPx = [...areas, ...skip].map((r) => outerCells(frame(grow(r, SKIP_MARGIN))));
    const jitterPx = jitter.map((r) => outerCells(frame(grow(r, SKIP_MARGIN))));
    const lossyPx = tool === "poppler" ? lossy.map((r) => outerCells(frame(r))) : [];
    if (lossyPx.length > 0) lossyStats[tool] = boxDiffStats(a, b, lossyPx, skipPx);
    const strict = count(a, b, [...skipPx, ...jitterPx, ...lossyPx]), all = count(a, b, [...skipPx, ...lossyPx]);
    const loose = strict < 0 || all < 0 ? 0 : all - strict;
    let recheck = null;
    if (loose > 0) {
      const alt = await renderPair(tool, io, ALT_DPI);
      const c = alt.frame === null ? -1 : count(alt.a, alt.b, [...areas, ...skip].map((r) => outerCells(alt.frame(grow(r, SKIP_MARGIN)))));
      recheck = c < 0 ? null : c;
    }
    outside[tool] = { strict, loose, recheck };
  }
  return { black, outside, lossy: lossyStats };
}
