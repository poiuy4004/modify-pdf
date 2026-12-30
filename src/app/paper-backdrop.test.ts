// 과제 17 수정 1회차(검토 I1): 그림마다 바탕색을 추정해 지운다. 합성 그림(서명 획 + 여러 종이)을 가짜 캔버스에 담아 convertImage 를 돌리고
// 바탕 영역의 남은 알파 최댓값·잉크 영역의 알파 최솟값을 수치로 단정한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { convertImage, type CanvasLike, type ImageApi } from "./image-convert.ts";
import { PaperStats, whitePaper } from "./paper-backdrop.ts";

const W = 360, H = 140;
type Rgb = readonly [number, number, number];

/** 서명 획: 사인곡선 두 줄(굵기 반지름 2.5). 반환은 곡선까지의 거리 */
function strokeDistance(x: number, y: number): number {
  const a = Math.abs(y - (70 + 30 * Math.sin(x / 25)));
  const b = x > 80 && x < 280 ? Math.abs(y - (40 + 0.4 * (x - 80))) : Infinity;
  return Math.min(a, b);
}
const coverage = (x: number, y: number): number => Math.max(0, Math.min(1, 3 - strokeDistance(x, y)));
/** 결정적인 잡음(−1~1) */
const noise = (x: number, y: number): number => (((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) + 1) % 1 * 2 - 1;

interface Scene {
  paper(x: number, y: number): Rgb;
  ink: Rgb;
  /** 화소 값에 더할 얼룩(JPEG 등) */
  grain?(x: number, y: number): number;
  alpha?(x: number, y: number, cov: number): number;
}

function render(scene: Scene): Uint8ClampedArray {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const cov = coverage(x, y), p = scene.paper(x, y), g = scene.grain?.(x, y) ?? 0, i = (y * W + x) * 4;
      for (let c = 0; c < 3; c++) d[i + c] = p[c]! * (1 - cov) + scene.ink[c]! * cov + g;
      d[i + 3] = scene.alpha?.(x, y, cov) ?? 255;
    }
  }
  return d;
}

const png = (w: number, h: number): Uint8Array =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, w >> 8, w & 0xff, 0, 0, h >> 8, h & 0xff, 8, 6, 0, 0, 0]);

/** 가짜 API: 캔버스가 실제 화소 버퍼를 갖는다 */
function bufferApi(pixels: Uint8ClampedArray) {
  const buf = pixels.slice();
  const log = { writes: 0, encodes: [] as string[] };
  const api: ImageApi = {
    read: async (b) => ((b as unknown as { bytes: Uint8Array }).bytes).slice().buffer,
    decode: async () => ({ width: W, height: H, close() {} }) as unknown as ImageBitmap,
    canvas(size) {
      const c: CanvasLike = {
        draw() {},
        read: (y, rows) => buf.slice(y * size.width * 4, (y + rows) * size.width * 4),
        write: (y, _rows, data) => void (buf.set(data, y * size.width * 4), log.writes++),
        encode: async (type) => (log.encodes.push(type), { bytes: new Uint8Array([1]) } as unknown as Blob),
        bitmap: async (shown) => ({ ...shown, close() {} }) as unknown as ImageBitmap,
        release() {},
      };
      return c;
    },
  };
  return { api, buf, log };
}

const file = (): Blob => ({ bytes: png(W, H), size: 29 }) as unknown as Blob;

/** 바탕 영역(획에서 6px 넘게 떨어진 곳)의 알파 최댓값, 잉크 영역(획 가운데)의 알파 최솟값 */
function measure(out: Uint8ClampedArray): { bgMax: number; inkMin: number; translucent: number } {
  let bgMax = 0, inkMin = 255, translucent = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const a = out[(y * W + x) * 4 + 3]!, dist = strokeDistance(x, y);
      if (dist > 6) bgMax = Math.max(bgMax, a);
      if (dist < 1) inkMin = Math.min(inkMin, a);
      if (a > 0 && a < 255) translucent++;
    }
  }
  return { bgMax, inkMin, translucent };
}

async function run(scene: Scene) {
  const { api, buf, log } = bufferApi(render(scene));
  const out = await convertImage(file(), true, api);
  return { out, log, ...measure(buf), buf };
}

const BLACK: Rgb = [20, 20, 25];
const BEIGE: Rgb = [232, 222, 200];
const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

test("흰 종이(기존 동작 유지): 바탕 알파 0, 잉크는 불투명", async () => {
  const r = await run({ paper: () => [255, 255, 255], ink: BLACK });
  assert.equal(r.bgMax, 0);
  assert.equal(r.inkMin, 255);
  assert.equal(r.out.format, "png");
});

test("베이지 종이(232,222,200)·JPEG 같은 얼룩 ±4: 바탕이 막으로 남지 않는다(알파 0), 잉크는 불투명", async () => {
  const r = await run({ paper: () => BEIGE, ink: BLACK, grain: (x, y) => 4 * noise(x, y) });
  assert.equal(r.bgMax, 0, "바탕 알파 최댓값");
  assert.equal(r.inkMin, 255, "잉크 알파 최솟값");
});

test("조명 기울기(왼쪽 밝고 오른쪽이 35% 어두운 베이지): 바탕 알파 0", async () => {
  const r = await run({ paper: (x) => shade(BEIGE, 1 - (0.35 * x) / W), ink: BLACK });
  assert.equal(r.bgMax, 0);
  assert.equal(r.inkMin, 255);
});

test("그림자(오른쪽 아래 모서리가 30% 어두운 부드러운 그림자): 바탕 알파 0", async () => {
  const r = await run({ paper: (x, y) => shade([245, 243, 238], 1 - 0.3 * Math.exp(-(((x - W) / 120) ** 2 + ((y - H) / 80) ** 2))), ink: BLACK });
  assert.equal(r.bgMax, 0);
  assert.equal(r.inkMin, 255);
});

test("JPEG 압축 얼룩(8×8 구획마다 ±6 의 계단): 바탕 알파 0", async () => {
  const r = await run({ paper: () => BEIGE, ink: BLACK, grain: (x, y) => 6 * noise(x >> 3, y >> 3) });
  assert.equal(r.bgMax, 0);
  assert.equal(r.inkMin, 255);
});

test("색 잉크(파랑·빨강) — 베이지 위에서도 잉크는 불투명, 색은 그대로", async () => {
  for (const ink of [[30, 60, 200], [200, 30, 40]] as Rgb[]) {
    const r = await run({ paper: () => BEIGE, ink });
    assert.equal(r.bgMax, 0, `바탕 ${ink}`);
    assert.equal(r.inkMin, 255, `잉크 ${ink}`);
    const i = (70 * W) * 4; // x = 0 에서 곡선 y = 70 — 획 가운데
    assert.deepEqual([...r.buf.subarray(i, i + 3)], [...ink], "잉크 색은 그대로");
  }
});

test("연필(옅은 회색 150) — 흰 종이 위에 다시 얹으면 원래 값(±2), 알파는 180 이상", async () => {
  const r = await run({ paper: () => [255, 255, 255], ink: [150, 150, 150] });
  assert.equal(r.bgMax, 0);
  assert.ok(r.inkMin >= 180, `연필 알파 최솟값 ${r.inkMin}`);
  const i = (70 * W + 0) * 4; // x = 0 에서 곡선 y = 70 — 획 가운데
  const over = [0, 1, 2].map((c) => (r.buf[i + c]! * r.buf[i + 3]!) / 255 + 255 * (1 - r.buf[i + 3]! / 255));
  over.forEach((v) => assert.ok(Math.abs(v - 150) <= 2, `흰 종이 위 ${v}`));
});

test("이미 알파가 있는 PNG(투명 바탕 + 검은 획): 투명은 그대로, 획은 불투명", async () => {
  const r = await run({ paper: () => [0, 0, 0], ink: BLACK, alpha: (_x, _y, cov) => Math.round(255 * cov) });
  assert.equal(r.bgMax, 0);
  assert.equal(r.inkMin, 255);
});

test("바탕을 믿을 수 없는 그림(사진 같은 거친 결): 흰색 기준으로 돌아가 반투명 막을 만들지 않는다", async () => {
  const r = await run({ paper: (x, y) => [130 + 70 * noise(x, y), 120 + 60 * noise(y, x), 110 + 50 * noise(x + 1, y)], ink: BLACK });
  assert.ok(r.translucent < W * H * 0.02, `반투명 화소 ${r.translucent}`);
  const s = new PaperStats(W, H);
  s.add(render({ paper: (x, y) => [130 + 70 * noise(x, y), 120 + 60 * noise(y, x), 110 + 50 * noise(x + 1, y)], ink: BLACK }), 0);
  assert.equal(s.model().reliable, false, "추정을 믿지 않는다");
  const beige = new PaperStats(W, H);
  beige.add(render({ paper: () => BEIGE, ink: BLACK }), 0);
  assert.equal(beige.model().reliable, true, "베이지 종이는 믿는다");
  assert.equal(r.inkMin, 255);
  assert.equal(r.out.backdropUncertain, true, "믿지 못했다고 돌려준다(서명 창이 알린다 — 수정 3회차)");
  assert.equal((await run({ paper: () => BEIGE, ink: BLACK })).out.backdropUncertain, undefined, "믿으면 표시 없음");
});

test("흰 바탕 지우기를 끈 길은 캔버스를 한 번도 고쳐 쓰지 않는다(과제 14 와 바이트까지 같다)", async () => {
  const src = render({ paper: () => BEIGE, ink: BLACK });
  const { api, buf, log } = bufferApi(src);
  const out = await convertImage(file(), false, api);
  assert.equal(log.writes, 0);
  assert.deepEqual(buf, src);
  assert.equal(out.format, "jpeg");
  assert.deepEqual(log.encodes, ["image/jpeg"]);
});

test("PaperStats: 바탕뿐인 칸이 없어도(투명) 흰 종이 대체 모형 — 믿지 않음", () => {
  const s = new PaperStats(32, 32);
  s.add(new Uint8ClampedArray(32 * 32 * 4), 0);
  const m = s.model();
  assert.equal(m.reliable, false);
  assert.equal(whitePaper().t1, 127);
});

test("넓은 중간 밝기 도장(회색 150, 64×64): 전체 바탕의 0.45배보다 밝아도 이웃 칸보다 40 넘게 어두운 칸은 바탕으로 보지 않는다 — 도장 속이 투명해지지 않는다(NEIGHBOUR_DROP, 최종 검토 A.m4)", async () => {
  const inStamp = (x: number, y: number) => x >= 150 && x < 214 && y >= 40 && y < 104;
  const { api, buf } = bufferApi(render({ paper: (x, y) => (inStamp(x, y) ? [150, 150, 150] : [245, 243, 238]), ink: BLACK }));
  await convertImage(file(), true, api);
  let min = 255;
  for (let y = 56; y < 88; y++) for (let x = 166; x < 198; x++) if (strokeDistance(x, y) > 6) min = Math.min(min, buf[(y * W + x) * 4 + 3]!);
  assert.ok(min >= 150, `도장 속(획에서 먼 곳) 알파 최솟값 ${min}`);
});
