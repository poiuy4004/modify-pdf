// 과제 10: 엔진 요청에 싣는 자산 짐 — 미리보기는 그 쪽이 쓰는 것만, 저장은 상태 전체가 쓰는 것.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addObjects } from "../core/object-ops.ts";
import type { FontKey } from "../core/objects.ts";
import { EMPTY_ASSETS } from "../engine/protocol.ts";
import { createAssetStore, type StoredImage } from "./asset-store.ts";
import { MissingAssetError, payloadForPage, payloadForState, type FontSource } from "./engine-payload.ts";
import { NO_FONTS } from "./test-support/no-fonts.ts";
import { baseState } from "./test-support/open-doc.ts";
import { image, rect, text } from "./test-support/object-fixtures.ts";

const png = (n: number): StoredImage => ({ payload: { format: "png", bytes: new Uint8Array([n]), width: 1, height: 1 }, bitmap: null, downscaledFrom: null });
const fontBytes = (key: FontKey) => new TextEncoder().encode(key);
const ALL_FONTS: FontSource = { bytes: fontBytes };

function scene() {
  let s = baseState("a", 3);
  s = addObjects(s, "a:0", [{ id: "obj-1", obj: image("img-1") }, { id: "obj-2", obj: rect() }]);
  s = addObjects(s, "a:1", [{ id: "obj-3", obj: image("img-2") }, { id: "obj-4", obj: text("serif-700") }]);
  const assets = createAssetStore();
  assets.put("img-1", png(1));
  assets.put("img-2", png(2));
  return { s, assets };
}

test("payloadForPage: 그 쪽 그림만, 글꼴 없음", () => {
  const { s, assets } = scene();
  const p = payloadForPage(s, "a:0", assets, ALL_FONTS);
  assert.deepEqual(Object.keys(p.images), ["img-1"]);
  assert.equal(p.images["img-1"], assets.get("img-1")!.payload, "창고의 바이트를 그대로(엔진 요청이 복사로 보낸다)");
  assert.deepEqual(p.fonts, {});
});

test("payloadForPage: 텍스트가 있으면 그 글꼴 + sans-400", () => {
  const { s, assets } = scene();
  const p = payloadForPage(s, "a:1", assets, ALL_FONTS);
  assert.deepEqual(Object.keys(p.images), ["img-2"]);
  assert.deepEqual(Object.keys(p.fonts).sort(), ["sans-400", "serif-700"]);
  assert.deepEqual(p.fonts["serif-700"], fontBytes("serif-700"));
});

test("개체 없는 쪽·상태는 EMPTY_ASSETS 그대로(2단계와 같은 요청)", () => {
  const { s, assets } = scene();
  assert.equal(payloadForPage(s, "a:2", assets, NO_FONTS), EMPTY_ASSETS);
  assert.equal(payloadForState(baseState("a", 2), assets, NO_FONTS), EMPTY_ASSETS);
  assert.equal(payloadForPage(addObjects(s, "a:2", [{ id: "obj-9", obj: rect() }]), "a:2", assets, NO_FONTS), EMPTY_ASSETS, "도형만 있으면 짐이 없다");
});

test("payloadForState: 상태 전체의 그림·글꼴", () => {
  const { s, assets } = scene();
  const p = payloadForState(s, assets, ALL_FONTS);
  assert.deepEqual(Object.keys(p.images).sort(), ["img-1", "img-2"]);
  assert.deepEqual(Object.keys(p.fonts).sort(), ["sans-400", "serif-700"]);
});

test("창고에 없는 그림·아직 받지 않은 글꼴은 MissingAssetError", () => {
  const { s, assets } = scene();
  assert.throws(() => payloadForState(s, assets, NO_FONTS), MissingAssetError, "글꼴(NO_FONTS — 과제 15 전)");
  assets.release(new Set(["img-2"]));
  assert.throws(() => payloadForPage(s, "a:0", assets, ALL_FONTS), MissingAssetError);
  assert.equal(NO_FONTS.bytes("sans-400"), null);
});
