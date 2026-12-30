// 그림의 영역 계산: PDF 사용자 공간의 사각형 → 그림 화소 상자(PDF.js viewport 로), 영역 밖만 비교하는 화소 비교, poppler 여러 쪽 한 번에 그리기.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { readPpm } from "../../../scripts/verify/raster.mjs";

/** PDF 사용자 공간 사각형 [x0,y0,x1,y1] → viewport 화소 상자 [x0,y0,x1,y1](margin 만큼 넓힘, 정수) */
export function pixelBox(viewport, rect, margin = 2) {
  const pts = [[rect[0], rect[1]], [rect[2], rect[1]], [rect[0], rect[3]], [rect[2], rect[3]]].map(([x, y]) => viewport.convertToViewportPoint(x, y));
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.floor(Math.min(...xs)) - margin, Math.floor(Math.min(...ys)) - margin, Math.ceil(Math.max(...xs)) + margin, Math.ceil(Math.max(...ys)) + margin];
}

/** 상자를 다른 크기의 그림으로 옮긴다(가로·세로 비율) */
export function scaleBox(box, from, to, margin = 1) {
  const sx = to.width / from.width, sy = to.height / from.height;
  return [Math.floor(box[0] * sx) - margin, Math.floor(box[1] * sy) - margin, Math.ceil(box[2] * sx) + margin, Math.ceil(box[3] * sy) + margin];
}

const inside = (b, x, y) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];

/** 두 그림의 다른 화소를 상자 안·밖으로 나눠 센다(채널 하나라도 다르면 다름, 문턱 없음). 크기가 다르면 sizeMismatch */
export function diffOutside(a, b, box) {
  if (a.width !== b.width || a.height !== b.height || a.channels !== b.channels) return { sizeMismatch: true, outside: -1, inside: -1, bbox: null };
  const { width, channels } = a;
  let outside = 0, ins = 0;
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0, px = 0; i < a.data.length; i += channels, px++) {
    let differs = false;
    for (let k = 0; k < channels; k++) if (a.data[i + k] !== b.data[i + k]) { differs = true; break; }
    if (!differs) continue;
    const x = px % width, y = (px - x) / width;
    if (inside(box, x, y)) { ins++; continue; }
    outside++;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { sizeMismatch: false, outside, inside: ins, bbox: outside ? [x0, y0, x1, y1] : null };
}

/** path 의 first~last 쪽을 dpi 로 그려 Map(쪽 → PPM 경로). 읽은 뒤 부르는 쪽이 지운다. -cropbox: PDF.js 처럼 보이는 영역을 그린다(기본은 MediaBox) */
export function popplerRange(path, first, last, prefix, password, dpi = 72) {
  const args = [...(password ? ["-upw", password] : []), "-cropbox", "-r", String(dpi), "-f", String(first), "-l", String(last), path, prefix];
  const r = spawnSync("pdftoppm", args, { encoding: "utf8", timeout: 600_000 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`pdftoppm 실패(${r.status ?? r.signal}): ${(r.stderr ?? "").trim().slice(0, 300)}`);
  const stem = `${basename(prefix)}-`;
  const files = new Map();
  for (const f of readdirSync(dirname(prefix))) {
    const m = f.startsWith(stem) && /-(\d+)\.ppm$/.exec(f);
    if (m) files.set(Number(m[1]), join(dirname(prefix), f));
  }
  return { files, stderr: (r.stderr ?? "").trim() };
}

/** PPM 파일을 읽고 지운다 */
export function takePpm(file) {
  try {
    return readPpm(new Uint8Array(readFileSync(file)));
  } finally {
    rmSync(file, { force: true });
  }
}
