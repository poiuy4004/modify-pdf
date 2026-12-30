import { test } from "node:test";
import assert from "node:assert/strict";
import { contentKey } from "../core/content-key.ts";
import { previewKey } from "../core/view-pages.ts";
import { withoutObjects } from "../core/object-drag.ts";
import type { PreviewEntry, PreviewStatus } from "../viewer/preview-store.ts";
import { createInterimStore } from "./interim-store.ts";
import { interimAssets, watchInterimRelease } from "./interim-release.ts";
import { createObjectEdit } from "./object-edit.ts";
import { createObjectClipboard } from "./object-clipboard.ts";
import { createObjectIds } from "./object-ids.ts";
import { allA4, image, openedStore, presentOf, rect } from "./test-support/object-fixtures.ts";
import { moveObject } from "../core/object-geometry.ts";

const PAGE = "a:0";

/** 상태만 바꿔 알리는 가짜 미리보기 저장소 */
function fakePreviews() {
  const status = new Map<string, PreviewStatus>();
  const listeners = new Set<() => void>();
  return {
    get: (key: string): PreviewEntry | undefined => {
      const s = status.get(key);
      return s === undefined ? undefined : { status: s, pdf: null, error: null };
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    set(key: string, s: PreviewStatus) {
      status.set(key, s);
      for (const l of [...listeners]) l();
    },
  };
}

function setup() {
  const store = openedStore();
  const interim = createInterimStore();
  const previews = fakePreviews();
  const objects = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4 });
  const id = objects.add(PAGE, rect())!;
  const stop = watchInterimRelease(store, previews, interim);
  return { store, interim, previews, objects, id, stop };
}

test("끄는 동안(지금 상태가 그대로)은 중간 상태를 두고, commit 뒤 목표 판이 준비되면 비운다", () => {
  const { store, interim, previews, objects, id } = setup();
  interim.set(PAGE, withoutObjects(presentOf(store), [id]));
  assert.notEqual(interim.get(PAGE), null);
  objects.change({ [id]: moveObject(presentOf(store).objects[id]!, 10, 0) });
  assert.notEqual(interim.get(PAGE), null, "목표 판이 아직이면 그대로");
  const key = previewKey(PAGE, 0, contentKey(presentOf(store), PAGE));
  previews.set(key, "loading");
  assert.notEqual(interim.get(PAGE), null);
  previews.set(key, "ready");
  assert.equal(interim.get(PAGE), null);
});

test("목표 판이 실패해도 비운다", () => {
  const { store, interim, previews, objects, id } = setup();
  interim.set(PAGE, withoutObjects(presentOf(store), [id]));
  objects.change({ [id]: moveObject(presentOf(store).objects[id]!, 10, 0) });
  previews.set(previewKey(PAGE, 0, contentKey(presentOf(store), PAGE)), "failed");
  assert.equal(interim.get(PAGE), null);
});

test("실행 취소로 돌아간 판이 이미 준비돼 있으면 바로 비운다", () => {
  const { store, interim, previews, objects, id } = setup();
  const before = presentOf(store);
  previews.set(previewKey(PAGE, 0, contentKey(before, PAGE)), "ready");
  interim.set(PAGE, withoutObjects(before, [id]));
  objects.change({ [id]: moveObject(before.objects[id]!, 10, 0) });
  assert.notEqual(interim.get(PAGE), null);
  store.dispatch({ type: "undo" });
  assert.equal(interim.get(PAGE), null);
});

test("개체가 모두 사라진 쪽(판 \"\")·도구 바뀜·문서 닫힘이면 비운다", () => {
  const a = setup();
  a.interim.set(PAGE, withoutObjects(presentOf(a.store), [a.id]));
  a.objects.remove([a.id]);
  assert.equal(a.interim.get(PAGE), null);

  const b = setup();
  b.interim.set(PAGE, withoutObjects(presentOf(b.store), [b.id]));
  b.objects.setTool("rect");
  assert.equal(b.interim.get(PAGE), null);
});

test("멈추면 더는 비우지 않는다", () => {
  const { store, interim, objects, id, stop } = setup();
  stop();
  interim.set(PAGE, withoutObjects(presentOf(store), [id]));
  objects.remove([id]);
  assert.notEqual(interim.get(PAGE), null);
});

test("interimAssets: 중간 상태들이 가리키는 그림 자산", () => {
  const store = openedStore();
  const interim = createInterimStore();
  const objects = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4 });
  objects.add(PAGE, image("img-7"));
  const r = objects.add(PAGE, rect())!;
  assert.deepEqual([...interimAssets(interim)], []);
  interim.set(PAGE, withoutObjects(presentOf(store), [r]));
  assert.deepEqual([...interimAssets(interim)], ["img-7"]);
});
