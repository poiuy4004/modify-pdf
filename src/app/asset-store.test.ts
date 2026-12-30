import { test } from "node:test";
import assert from "node:assert/strict";
import { createAssetStore, type StoredImage } from "./asset-store.ts";

/** close 를 센 가짜 ImageBitmap */
function stored(): { image: StoredImage; closed: () => number } {
  let n = 0;
  const bitmap = { width: 1, height: 1, close: () => void (n += 1) } as unknown as ImageBitmap;
  return { image: { payload: { format: "png", bytes: new Uint8Array([1]), width: 1, height: 1 }, bitmap, downscaledFrom: null }, closed: () => n };
}

test("put·get·release(keep 밖을 놓고 bitmap.close)·clear·subscribe", () => {
  const store = createAssetStore();
  let calls = 0;
  const off = store.subscribe(() => void (calls += 1));
  const a = stored();
  const b = stored();
  store.put("img-1", a.image);
  store.put("img-2", b.image);
  assert.equal(store.get("img-1"), a.image);
  store.release(new Set(["img-1"]));
  assert.equal(store.get("img-2"), undefined);
  assert.equal(b.closed(), 1);
  assert.equal(a.closed(), 0);
  const before = calls;
  store.release(new Set(["img-1"]));
  assert.equal(calls, before, "놓을 것이 없으면 알리지 않는다");
  store.clear();
  assert.equal(store.get("img-1"), undefined);
  assert.equal(a.closed(), 1);
  off();
  store.put("img-3", stored().image);
  assert.equal(calls, before + 1, "구독을 풀면 알리지 않는다");
});

test("같은 번호에 다른 그림을 두면 앞 bitmap 을 닫는다. bitmap 이 없는 그림도 둔다", () => {
  const store = createAssetStore();
  const a = stored();
  store.put("img-1", a.image);
  store.put("img-1", { ...stored().image, bitmap: null });
  assert.equal(a.closed(), 1);
  assert.equal(store.get("img-1")?.bitmap, null);
});

test("자산을 놓으면 닫기 전에 알린다", () => {
  const store = createAssetStore();
  const a = stored();
  const seen: { bitmap: ImageBitmap; closedThen: number }[] = [];
  const off = store.onClose((bitmap) => seen.push({ bitmap, closedThen: a.closed() }));
  store.put("img-1", a.image);
  store.discard("img-1");
  assert.deepEqual(seen, [{ bitmap: a.image.bitmap, closedThen: 0 }]); // 그 비트맵으로 한 번, 그때 아직 닫히지 않았다
  assert.equal(a.closed(), 1);
  // 같은 번호에 다른 그림을 두어 앞 그림을 닫을 때도, bitmap 이 없는 그림은 알리지 않는다
  const b = stored();
  store.put("img-2", b.image);
  store.put("img-2", { ...b.image, bitmap: null });
  store.clear();
  assert.deepEqual(seen.map((s) => s.bitmap), [a.image.bitmap, b.image.bitmap]);
  off();
  const c = stored();
  store.put("img-3", c.image);
  store.clear();
  assert.equal(seen.length, 2, "구독을 풀면 알리지 않는다");
});
