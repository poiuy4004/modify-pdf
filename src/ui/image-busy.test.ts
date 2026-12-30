// 과제 14 검토 I2: 그림을 넣는 중의 실행 취소·다시 실행(키·단추)은 넣기 취소다 — 이력(past·future)은 그대로, 키는 먹는다,
// "그림 넣기를 취소했습니다"를 한 번 읽는다. 취소 뒤 워커·bitmap·자산이 남지 않는다. 글 입력 칸 안의 ⌘Z 는 브라우저 글 되돌리기로 둔다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAssetStore } from "../app/asset-store.ts";
import { createImageConverter, type ImageRequest, type ImageResponse, type ImageWorker } from "../app/image-client.ts";
import { createImageInsert } from "../app/image-insert.ts";
import { IMAGE_CANCELLED_TEXT } from "../app/image-text.ts";
import { createObjectClipboard } from "../app/object-clipboard.ts";
import { createObjectEdit } from "../app/object-edit.ts";
import { createObjectIds } from "../app/object-ids.ts";
import { allA4, openedStore, presentOf, rect } from "../app/test-support/object-fixtures.ts";
import type { EditActions } from "./edit-actions.ts";
import { busyHistoryActions, IMAGE_HISTORY_CANCEL_TEXT, onImageBusyKey } from "./image-busy.ts";

class FakeWorker implements ImageWorker {
  onmessage: ((event: MessageEvent<ImageResponse>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readonly got: ImageRequest[] = [];
  terminated = false;
  postMessage(m: ImageRequest): void {
    this.got.push(m);
  }
  terminate(): void {
    this.terminated = true;
  }
}

// Node 에는 DOM 이 없다 — isTextEntry 가 보는 Element 를 잠깐 둔다
class FakeElement {
  readonly textEntry: boolean;
  constructor(textEntry: boolean) {
    this.textEntry = textEntry;
  }
  closest(sel: string) {
    return this.textEntry && sel.includes("textarea") ? this : null;
  }
}
function withElement<T>(f: () => T): T {
  const g = globalThis as { Element?: unknown };
  const had = g.Element;
  g.Element = FakeElement;
  try {
    return f();
  } finally {
    g.Element = had;
  }
}

function key(k: string, mods: Partial<{ metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }> = {}, textEntry = false) {
  const e = {
    key: k, code: "", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods,
    defaultPrevented: false, isComposing: false, keyCode: 0, target: new FakeElement(textEntry) as unknown as EventTarget,
    prevented: 0, stopped: 0,
    preventDefault() { e.prevented++; e.defaultPrevented = true; },
    stopPropagation() { e.stopped++; },
  };
  return e;
}

function setup() {
  const store = openedStore();
  const assets = createAssetStore();
  const objects = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0, assets });
  const workers: FakeWorker[] = [];
  const converter = createImageConverter(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  });
  const images = createImageInsert({ store, objects, converter: () => converter, readHead: async () => new Uint8Array(0) });
  // 이력: 도형 둘을 넣고 하나를 되돌린다 → past 1·future 1
  objects.add("a:0", rect(100, 100));
  objects.add("a:0", rect(200, 200));
  store.dispatch({ type: "undo" } as never);
  return { store, assets, images, workers, objects };
}

const history = (s: ReturnType<typeof setup>) => {
  const h = s.store.getState().doc!.history;
  return { past: h.past.length, future: h.future.length, objects: Object.keys(h.present.objects).length };
};
const file = (name: string) => new File([new Uint8Array([1, 2, 3])], name, { type: "image/png" });
const tick = () => new Promise((r) => setTimeout(r, 0));

for (const [name, mods, k] of [["⌘Z", { metaKey: true }, "z"], ["⇧⌘Z", { metaKey: true, shiftKey: true }, "Z"], ["Ctrl+Y", { ctrlKey: true }, "y"], ["Ctrl+Z", { ctrlKey: true }, "z"]] as const) {
  test(`넣는 중 ${name}: 넣기를 취소하고 키를 먹는다. 이력은 그대로, 워커는 끝나고 먼저 받은 bitmap 은 닫히며 자산은 없다`, async () => {
    const s = setup();
    const before = history(s);
    assert.deepEqual(before, { past: 1, future: 1, objects: 1 }, "되돌린 칸(future)이 있다");
    const run = s.images.run([file("a.png"), file("b.png")], { page: "a:0", at: null });
    await tick();
    // 첫 그림은 받았고 둘째는 변환 중
    const first = { width: 2, height: 1, closed: 0, close() { first.closed++; } };
    s.workers[0]!.onmessage?.({ data: { id: s.workers[0]!.got[0]!.id, ok: true, format: "png", bytes: new ArrayBuffer(1), width: 2, height: 1, bitmap: first as unknown as ImageBitmap, downscaledFrom: null } } as MessageEvent<ImageResponse>);
    await tick();
    await tick();
    assert.equal(s.workers[0]!.got.length, 2, "둘째 그림을 변환 중");
    const e = key(k, mods);
    const handled = withElement(() => onImageBusyKey(e, s.images, s.images.progress.get().busy, false));
    assert.equal(handled, true);
    assert.equal(e.prevented, 1);
    assert.equal(e.stopped, 1);
    await run;
    assert.deepEqual(history(s), before, "이력(past·future·개체)은 그대로");
    assert.equal(s.store.getState().objectStatus?.text, IMAGE_CANCELLED_TEXT);
    assert.equal(s.workers[0]!.terminated, true, "하던 풀기를 멈춘다");
    assert.equal(first.closed, 1, "먼저 받은 bitmap 을 닫는다");
    assert.equal(s.assets.get("img-1"), undefined, "자산을 두지 않는다");
    assert.equal(s.images.progress.get().busy, false);
  });
}

test("넣는 중이라도 글 입력 칸 안의 ⌘Z 는 맡지 않는다(브라우저 글 되돌리기), 넣지 않는 중의 ⌘Z·그 밖의 키도 맡지 않는다", async () => {
  const s = setup();
  const run = s.images.run([file("a.png")], { page: "a:0", at: null });
  await tick();
  for (const [e, busy] of [[key("z", { metaKey: true }, true), true], [key("z", { metaKey: true }), false], [key("=", { metaKey: true }), true], [key("z"), true]] as const) {
    assert.equal(withElement(() => onImageBusyKey(e, s.images, busy, false)), false);
    assert.equal(e.prevented, 0);
  }
  assert.equal(withElement(() => onImageBusyKey(key("z", { metaKey: true }), s.images, true, true)), false, "대화상자가 열려 있으면 그 창의 일");
  assert.equal(s.images.progress.get().busy, true, "넣기는 계속된다");
  s.images.cancel(true);
  await run;
});

test("이미 멈추는 중(두 번째 ⌘Z·Esc)이어도 키를 먹는다 — 전역 실행 취소로 새지 않는다. 취소 알림은 한 번", async () => {
  const s = setup();
  const statuses: string[] = [];
  s.store.subscribe(() => {
    const t = s.store.getState().objectStatus?.text;
    if (t !== undefined && t !== statuses.at(-1)) statuses.push(t);
  });
  const run = s.images.run([file("a.png")], { page: "a:0", at: null });
  await tick();
  const a = key("z", { metaKey: true }), b = key("z", { metaKey: true }), c = key("Escape");
  withElement(() => {
    assert.equal(onImageBusyKey(a, s.images, true, false), true);
    assert.equal(onImageBusyKey(b, s.images, true, false), true);
    assert.equal(onImageBusyKey(c, s.images, true, false), true);
  });
  assert.deepEqual([a.prevented, b.prevented, c.prevented], [1, 1, 1]);
  await run;
  assert.deepEqual(statuses.filter((t) => t === IMAGE_CANCELLED_TEXT), [IMAGE_CANCELLED_TEXT]);
});

test("[실행 취소]·[다시 실행] 단추: 넣는 중에는 넣기 취소(이력 그대로), 아니면 원래 동작", async () => {
  const calls: string[] = [];
  const base = { undo: () => calls.push("undo"), redo: () => calls.push("redo") } as unknown as EditActions;
  let cancelled = 0;
  const busy = busyHistoryActions(base, true, () => void cancelled++);
  busy.undo();
  busy.redo();
  assert.equal(cancelled, 2);
  assert.deepEqual(calls, []);
  const idle = busyHistoryActions(base, false, () => void cancelled++);
  assert.equal(idle, base, "넣지 않는 중에는 같은 객체");
  idle.undo();
  assert.deepEqual(calls, ["undo"]);
  assert.match(IMAGE_HISTORY_CANCEL_TEXT, /그림 넣기/);
});
