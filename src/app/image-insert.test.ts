// 과제 14: 그림 넣기 묶음 — 한 번에 한 번, 취소, 문서 바뀜.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAssetStore } from "./asset-store.ts";
import type { ImageConverter } from "./image-client.ts";
import { createImageInsert } from "./image-insert.ts";
import { IMAGE_BUSY_TEXT, IMAGE_CANCELLED_TEXT } from "./image-text.ts";
import { createObjectClipboard } from "./object-clipboard.ts";
import { createObjectEdit } from "./object-edit.ts";
import { createObjectIds } from "./object-ids.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";
import { allA4, openedStore, presentOf } from "./test-support/object-fixtures.ts";

function gatedConverter() {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const closed: number[] = [];
  const converter: ImageConverter = {
    async convert(_f, _o, signal) {
      await Promise.race([gate, new Promise((r) => signal?.addEventListener("abort", r))]);
      if (signal?.aborted) throw new DOMException("취소", "AbortError");
      return { payload: { format: "png", bytes: new Uint8Array([1]), width: 10, height: 10 }, bitmap: { close: () => closed.push(1) } as unknown as ImageBitmap, downscaledFrom: null };
    },
    dispose() {},
  };
  return { converter, open, closed };
}

function setup() {
  const store = openedStore();
  const objects = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0, assets: createAssetStore() });
  const g = gatedConverter();
  const images = createImageInsert({ store, objects, converter: () => g.converter, readHead: async () => new Uint8Array(0) });
  return { store, images, ...g };
}

const file = { name: "a.png", size: 10, type: "image/png" } as unknown as File;
const imageCount = (store: ReturnType<typeof openedStore>) => Object.values(presentOf(store).objects).filter((o) => o.kind === "image").length;

test("넣는 중에 또 넣으면 까닭만 알린다. 끝나면 넣는다", async () => {
  const s = setup();
  const first = s.images.run([file], { page: "a:0", at: null });
  assert.equal(s.images.progress.get().busy, true);
  await s.images.run([file], { page: "a:0", at: null });
  assert.equal(s.store.getState().objectError?.text, IMAGE_BUSY_TEXT);
  s.open();
  await first;
  assert.equal(imageCount(s.store), 1);
  assert.equal(s.images.progress.get().busy, false);
});

test("취소: 넣지 않고 취소 알림. 끝난 뒤의 취소는 아무 일도 없다", async () => {
  const s = setup();
  const run = s.images.run([file], { page: "a:0", at: null });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(s.images.cancel(), true);
  assert.equal(s.images.cancel(), false, "두 번 멈추지 않는다");
  await run;
  assert.equal(imageCount(s.store), 0);
  assert.equal(s.store.getState().objectStatus?.text, IMAGE_CANCELLED_TEXT);
  assert.equal(s.images.cancel(), false);
});

test("변환 도중 다른 문서를 열면 넣지 않고 bitmap 을 닫는다", async () => {
  const s = setup();
  const run = s.images.run([file], { page: "a:0", at: null });
  const other = makeOpenDoc({ sourceId: "b", pageCount: 1 });
  for (const a of [{ type: "check-started", name: other.name }, { type: "read-started", name: other.name, total: 4 }, { type: "read-finished" }, { type: "opened", doc: other }]) {
    s.store.dispatch(a as never);
  }
  s.open();
  await run;
  assert.equal(s.store.getState().doc?.sourceId, "b");
  assert.equal(imageCount(s.store), 0);
  assert.equal(s.closed.length, 1);
  assert.equal(s.store.getState().objectError ?? null, null, "넣기를 시도하지 않는다(새 문서에 「넣지 못했습니다」를 알리지 않는다)");
});
