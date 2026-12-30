import { test } from "node:test";
import assert from "node:assert/strict";
import { createSketchBitmaps, followStoreCloses } from "./sketch-bitmaps.ts";
import { createAssetStore } from "../app/asset-store.ts";

interface Fake { readonly width: number; readonly height: number; closed: boolean; close(): void }
const bmp = (width: number, height: number): Fake => ({ width, height, closed: false, close() { this.closed = true; } });

/** 손으로 풀어 주는 줄인 비트맵 만들기 */
function manualResize() {
  const calls: { w: number; h: number; resolve: (b: Fake) => void; reject: (e: unknown) => void }[] = [];
  const resize = (_src: Fake, w: number, h: number) => new Promise<Fake>((resolve, reject) => calls.push({ w, h, resolve, reject }));
  return { calls, resize };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

test("덧그리기 그림: 처음에는 쓸 것이 없고(null — 화면은 스켈레톤), 줄인 비트맵이 오면 그 크기 그대로(exact)", async () => {
  const m = manualResize();
  const cache = createSketchBitmaps<Fake>(m.resize);
  const src = bmp(4000, 4000);
  assert.equal(cache.best(src, 500, 300), null);
  const done = cache.request(src, 500, 300);
  assert.deepEqual(m.calls.map((c) => [c.w, c.h]), [[500, 300]]);
  m.calls[0]!.resolve(bmp(500, 300));
  await done;
  const got = cache.best(src, 500, 300);
  assert.equal(got?.exact, true);
  assert.equal(got?.image.width, 500);
});

test("덧그리기 그림: 크기가 바뀌면 옛 줄인 것을 곧바로(exact false) 쓰고, 새 크기는 비동기로 한 번에 하나만 — 끄는 동안 마지막 크기만 만든다", async () => {
  const m = manualResize();
  const cache = createSketchBitmaps<Fake>(m.resize);
  const src = bmp(4000, 4000);
  void cache.request(src, 500, 300);
  m.calls[0]!.resolve(bmp(500, 300));
  await tick();
  const p1 = cache.request(src, 510, 306);
  const p2 = cache.request(src, 520, 312);
  const p3 = cache.request(src, 530, 318);
  assert.equal(cache.best(src, 530, 318)?.exact, false);
  assert.equal(cache.best(src, 530, 318)?.image.width, 500);
  assert.equal(m.calls.length, 2); // 하나만 돌고 있다
  m.calls[1]!.resolve(bmp(510, 306));
  await tick();
  assert.deepEqual(m.calls.map((c) => [c.w, c.h]), [[500, 300], [510, 306], [530, 318]]); // 520 은 건너뛴다
  m.calls[2]!.resolve(bmp(530, 318));
  await Promise.all([p1, p2, p3]);
  assert.equal(cache.best(src, 530, 318)?.exact, true);
});

test("덧그리기 그림: 한 그림에 둘 넘게 쌓지 않고 밀려난 것은 닫는다. 같은 크기는 다시 만들지 않는다", async () => {
  const m = manualResize();
  const cache = createSketchBitmaps<Fake>(m.resize);
  const src = bmp(4000, 4000);
  const made: Fake[] = [];
  for (const [w, h] of [[100, 100], [200, 200], [300, 300]] as const) {
    const p = cache.request(src, w, h);
    const b = bmp(w, h);
    made.push(b);
    m.calls.at(-1)!.resolve(b);
    await p;
  }
  assert.equal(made[0]!.closed, true);
  assert.equal(made[1]!.closed, false);
  const before = m.calls.length;
  await cache.request(src, 300, 300);
  assert.equal(m.calls.length, before);
});

test("덧그리기 그림: 원본이 닫혀 줄이기가 실패해도 던지지 않고 null 로 남는다", async () => {
  const m = manualResize();
  const cache = createSketchBitmaps<Fake>(m.resize);
  const src = bmp(10, 10);
  const p = cache.request(src, 5, 5);
  m.calls[0]!.reject(new DOMException("closed", "InvalidStateError"));
  await p;
  assert.equal(cache.best(src, 5, 5), null);
});

test("drop: 그 원본의 줄인 사본을 닫고, 다시 달라고 하면 새로 만든다", async () => {
  const m = manualResize();
  const cache = createSketchBitmaps<Fake>(m.resize);
  const src = bmp(4000, 4000);
  const p = cache.request(src, 500, 300);
  const small = bmp(500, 300);
  m.calls[0]!.resolve(small);
  await p;
  cache.drop(src);
  assert.equal(small.closed, true);
  assert.equal(src.closed, false); // 원본은 창고가 닫는다
  assert.equal(cache.best(src, 500, 300), null);
  void cache.request(src, 500, 300);
  assert.equal(m.calls.length, 2); // 줄이기 함수를 한 번 더 부른다
});

test("drop: 줄인 적 없는 원본은 조용히 지나간다", () => {
  const cache = createSketchBitmaps<Fake>(manualResize().resize);
  assert.doesNotThrow(() => cache.drop(bmp(10, 10)));
});

test("drop: 줄이는 중이던 것은 끝난 뒤 닫는다", async () => {
  const m = manualResize();
  const cache = createSketchBitmaps<Fake>(m.resize);
  const src = bmp(4000, 4000);
  const p = cache.request(src, 500, 300);
  cache.drop(src);
  const late = bmp(500, 300);
  m.calls[0]!.resolve(late);
  await p;
  assert.equal(late.closed, true);
  assert.equal(cache.best(src, 500, 300), null); // 캐시에 남지 않는다
});

test("창고 잇기(App 이 쓰는 followStoreCloses): 창고가 그림을 놓으면 그 원본의 줄인 사본이 닫히고, 잇기를 풀면 더는 닫지 않는다(검토 m6)", async () => {
  const m = manualResize();
  const cache = createSketchBitmaps<Fake>(m.resize);
  const store = createAssetStore();
  const off = followStoreCloses(store, cache as never);
  const put = (id: string) => {
    const src = bmp(4000, 4000);
    store.put(id, { payload: { format: "png", bytes: new Uint8Array([1]), width: 1, height: 1 }, bitmap: src as unknown as ImageBitmap, downscaledFrom: null });
    return src;
  };
  const shrink = async (src: Fake) => {
    const done = cache.request(src, 50, 30);
    const small = bmp(50, 30);
    m.calls.at(-1)!.resolve(small);
    await done;
    return small;
  };
  const a = put("img-1");
  const small = await shrink(a);
  store.discard("img-1");
  assert.equal(small.closed, true);
  assert.equal(cache.best(a, 50, 30), null);
  off();
  const b = put("img-2");
  const smallB = await shrink(b);
  store.discard("img-2");
  assert.equal(smallB.closed, false);
});
