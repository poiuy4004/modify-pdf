// 과제 17 수정 3회차(재검토 I1): 굵은 획·교차·꽉 찬 도장·큰 원도 바탕으로 읽지 않는다. 가장자리를 부드럽게 하지 않은(딱 떨어지는)
// 합성 그림이라 잉크 화소·바탕 화소가 분명하다 — 잉크 안쪽(가장자리에서 1px 넘게 안)의 알파 최솟값 255, 바탕(잉크에서 2px 넘게 밖)의
// 알파 최댓값 0 을 단정한다. 끈 길·얇은 획·조명·그림자의 기존 수치는 paper-backdrop.test.ts 가 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PaperStats, unpaperRows, type PaperModel } from "./paper-backdrop.ts";

type Rgb = readonly [number, number, number];
const BLACK: Rgb = [20, 20, 25];
const RED: Rgb = [200, 30, 40];
const WHITE: Rgb = [255, 255, 255];
const BEIGE: Rgb = [232, 222, 200];

/** 모양: (x, y, 획 굵기 px, 너비, 높이) → 잉크면 그 색, 아니면 null */
type Shape = (x: number, y: number, t: number, w: number, h: number) => Rgb | null;

const SHAPES: Record<string, Shape> = {
  "긴 가로 획": (x, y, t, w, h) => (x > w * 0.08 && x < w * 0.92 && Math.abs(y - h / 2) < t / 2 ? BLACK : null),
  교차: (x, y, t, w, h) => {
    const across = x > w * 0.08 && x < w * 0.92 && Math.abs(y - h / 2) < t / 2;
    const down = y > h * 0.06 && y < h * 0.94 && Math.abs(x - w / 2) < t / 2;
    const diag = x > w * 0.2 && x < w * 0.8 && Math.abs((y - h / 2) - (x - w / 2) * 0.35) < t / 2;
    return across || down || diag ? BLACK : null;
  },
  "꽉 찬 도장": (x, y, t, w, h) => {
    const r = Math.hypot(x - w / 2, y - h / 2), R = h * 0.42;
    const ring = Math.abs(r - R) < t / 2;
    const block = Math.abs(x - w / 2) < h * 0.2 && Math.abs(y - h / 2) < h * 0.2;
    return ring || block ? RED : null;
  },
  "큰 검은 원": (x, y, t, w, h) => (Math.hypot(x - w / 2, y - h / 2) < h * 0.2 + t ? BLACK : null),
};

function scene(w: number, h: number, paper: (x: number, y: number) => Rgb, shape: Shape, t: number) {
  const px = new Uint8ClampedArray(w * h * 4);
  const ink = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = shape(x, y, t, w, h), i = y * w + x;
      ink[i] = c === null ? 0 : 1;
      const v = c ?? paper(x, y);
      px.set([Math.round(v[0]), Math.round(v[1]), Math.round(v[2]), 255], i * 4);
    }
  }
  return { px, ink };
}

/** 그림 전체를 한 번에 추정·걷기(image-convert.ts canvasAlpha 와 같은 순서) */
function unpaper(px: Uint8ClampedArray, w: number, h: number): Uint8ClampedArray {
  const s = new PaperStats(w, h);
  s.add(px, 0);
  const out = px.slice();
  unpaperRows(out, 0, w, s.model(), new Float32Array(w * 3));
  return out;
}

/** 잉크 안쪽(둘레 1px 가 모두 잉크)의 알파 최솟값과 바탕(둘레 2px 안에 잉크 없음)의 알파 최댓값 */
function measure(out: Uint8ClampedArray, ink: Uint8Array, w: number, h: number) {
  const around = (x: number, y: number, r: number, want: number) => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        if (ink[ny * w + nx] !== want) return false;
      }
    }
    return true;
  };
  let inkMin = 255, bgMax = 0, inkCount = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = out[(y * w + x) * 4 + 3]!;
      if (ink[y * w + x] === 1 && around(x, y, 1, 1)) (inkMin = Math.min(inkMin, a)), inkCount++;
      else if (ink[y * w + x] === 0 && around(x, y, 2, 0)) bgMax = Math.max(bgMax, a);
    }
  }
  return { inkMin, bgMax, inkCount };
}

const W = 600, H = 240;

for (const [paperName, paper] of [["흰 종이", WHITE], ["베이지 종이", BEIGE]] as const) {
  test(`굵은 획(${paperName}): 굵기 1·3·5·8·12% × 가로 획·교차·꽉 찬 도장·큰 원 — 잉크 알파 255, 바탕 알파 0`, () => {
    const bad: string[] = [];
    for (const pct of [1, 3, 5, 8, 12]) {
      for (const [name, shape] of Object.entries(SHAPES)) {
        const { px, ink } = scene(W, H, () => paper, shape, (W * pct) / 100);
        const r = measure(unpaper(px, W, H), ink, W, H);
        assert.ok(r.inkCount > 0, `${name} ${pct}% 잉크 화소 없음`);
        if (r.inkMin !== 255 || r.bgMax !== 0) bad.push(`${name} ${pct}%: 잉크 ${r.inkMin} 바탕 ${r.bgMax}`);
      }
    }
    assert.deepEqual(bad, []);
  });
}

test("굵은 획 + 조명 기울기(오른쪽 35% 어두운 베이지)·모서리 그림자 30%: 잉크 알파 255, 바탕 알파 0", () => {
  const lit = (x: number): Rgb => BEIGE.map((c) => c * (1 - (0.35 * x) / W)) as unknown as Rgb;
  const shadow = (x: number, y: number): Rgb =>
    [245, 243, 238].map((c) => c * (1 - 0.3 * Math.exp(-(((x - W) / 200) ** 2 + ((y - H) / 130) ** 2)))) as unknown as Rgb;
  const bad: string[] = [];
  for (const [pname, paper] of [["기울기", lit], ["그림자", shadow]] as const) {
    for (const pct of [5, 8, 12]) {
      for (const name of ["교차", "꽉 찬 도장"]) {
        const { px, ink } = scene(W, H, paper, SHAPES[name]!, (W * pct) / 100);
        const r = measure(unpaper(px, W, H), ink, W, H);
        if (r.inkMin !== 255 || r.bgMax !== 0) bad.push(`${pname} ${name} ${pct}%: 잉크 ${r.inkMin} 바탕 ${r.bgMax}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

test("잉크가 테두리에 닿은 굵은 서명(위·왼쪽·오른쪽 끝까지, 굵기 8%) — 베이지: 잉크 알파 255, 바탕 알파 0", () => {
  const edge: Shape = (x, y, t, _w, h) => (Math.abs(y - h * 0.4) < t / 2 || (x < t && y < h * 0.7) || (y < t / 2 && x > 200 && x < 420) ? BLACK : null);
  const { px, ink } = scene(W, H, () => BEIGE, edge, W * 0.08);
  const r = measure(unpaper(px, W, H), ink, W, H);
  assert.deepEqual([r.inkMin, r.bgMax], [255, 0]);
});

test("큰 그림(2000×800, 칸 63px)에서도 굵기 8% 교차: 잉크 알파 255, 바탕 알파 0", () => {
  const w = 2000, h = 800;
  const { px, ink } = scene(w, h, () => BEIGE, SHAPES["교차"]!, w * 0.08);
  const r = measure(unpaper(px, w, h), ink, w, h);
  assert.deepEqual([r.inkMin, r.bgMax], [255, 0]);
});

test("하한: 칸 추정이 잉크 색으로 틀려도 전체 바탕보다 KEEP_DK 이상 어두운 화소는 그대로(알파 255), 덜 어두운 화소는 추정대로", () => {
  const wrong: PaperModel = { reliable: true, paper: [232, 222, 200], t0: 15, t1: 127, row: (_y, out) => void out.fill(30) };
  const d = new Uint8ClampedArray([20, 20, 25, 255, 200, 30, 40, 255, 150, 150, 150, 255]);
  unpaperRows(d, 0, 3, wrong, new Float32Array(9));
  assert.deepEqual([d[3], d[7]], [255, 255], "검정·빨강 잉크");
  assert.equal(d[11], 0, "회색(어둡기 KEEP_DK 아래)은 틀린 추정보다 밝아 바탕으로");
});
