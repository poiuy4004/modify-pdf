import { test } from "node:test";
import assert from "node:assert/strict";
import { assetsInHistory, assetsOf, pageAssets } from "./asset-usage.ts";
import { contentKey, objectPartOf } from "./content-key.ts";
import { DOC_STATE_KEYS, createDocState, isPristine, type DocState } from "./doc-state.ts";
import { commit, createHistory } from "./history.ts";
import {
  dropImageEdit, hasImageEdits, imageEditOf, imageEditsKept, imageEditsKey, imageEditsOn, isImageEdit, normalizeImageEdit, putImageEdit,
  sameImageEdit, toImageInput, type ImageEdit,
} from "./image-edits.ts";
import { putLineEdit, type LineEdit } from "./line-edits.ts";
import { addObject } from "./object-ops.ts";
import { deletePages, insertBlank, subsetState } from "./page-ops.ts";
import { pageSketchable } from "../ui/sketchable.ts";

const base = (): DocState => createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 3 });
const PRINT = "0123456789abcdef";
const moved = (draw: number, dx = 5): ImageEdit => ({ draw, print: PRINT, delta: [1, 0, 0, 1, dx, 0] });
const removed = (draw: number): ImageEdit => ({ draw, print: PRINT, removed: true });
const replaced = (draw: number, asset: string): ImageEdit => ({ draw, print: PRINT, replacement: { asset, width: 20, height: 10, fitRotation: 0 } });

test("정규화: removed 면 delta·replacement 를 뺀다", () => {
  const n = normalizeImageEdit({ draw: 0, print: PRINT, removed: true, delta: [1, 0, 0, 1, 3, 0], replacement: { asset: "x", width: 1, height: 1, fitRotation: 0 } });
  assert.deepEqual(n, { draw: 0, print: PRINT, removed: true });
});

test("정규화: 항등 delta 만 있으면 편집이 아니다(null), 항등 delta 는 갈기에서 빠진다", () => {
  assert.equal(normalizeImageEdit({ draw: 0, print: PRINT, delta: [1, 0, 0, 1, 0, 0] }), null);
  assert.equal(normalizeImageEdit({ draw: 0, print: PRINT }), null);
  const n = normalizeImageEdit({ draw: 2, print: PRINT, delta: [1, 0, 0, 1, 1e-12, 0], replacement: { asset: "x", width: 3, height: 4, fitRotation: 90 } });
  assert.deepEqual(n, { draw: 2, print: PRINT, replacement: { asset: "x", width: 3, height: 4, fitRotation: 90 } });
  assert.equal(isImageEdit(n), true);
});

test("꼴 검사: 맞는 편집은 받고, 모르는 키·음수 draw·16자 아닌 print·removed false·크기 0 이하·퇴화·무한 delta 는 거절", () => {
  assert.equal(isImageEdit(moved(0)), true);
  assert.equal(isImageEdit(removed(3)), true);
  assert.equal(isImageEdit(replaced(1, "a1")), true);
  assert.equal(isImageEdit({ ...moved(0), extra: 1 }), false);
  assert.equal(isImageEdit(moved(-1)), false);
  assert.equal(isImageEdit(moved(1.5)), false);
  assert.equal(isImageEdit({ ...moved(0), print: "abc" }), false);
  assert.equal(isImageEdit({ ...moved(0), print: "0123456789ABCDEF" }), false);
  assert.equal(isImageEdit({ draw: 0, print: PRINT, removed: false }), false);
  assert.equal(isImageEdit({ draw: 0, print: PRINT, replacement: { asset: "a", width: 0, height: 10, fitRotation: 0 } }), false);
  assert.equal(isImageEdit({ draw: 0, print: PRINT, replacement: { asset: "a", width: 10, height: -1, fitRotation: 0 } }), false);
  assert.equal(isImageEdit({ draw: 0, print: PRINT, replacement: { asset: "", width: 10, height: 10, fitRotation: 0 } }), false);
  assert.equal(isImageEdit({ draw: 0, print: PRINT, replacement: { asset: "a", width: 10, height: 10, fitRotation: 0, x: 1 } }), false);
  // 갈기 맞춤 회전(fitRotation — 갈 때의 보이는 회전)은 꼭 있고 0·90·180·270 가운데 하나
  for (const r of [90, 180, 270]) assert.equal(isImageEdit({ draw: 0, print: PRINT, replacement: { asset: "a", width: 10, height: 10, fitRotation: r } }), true);
  for (const bad of [undefined, 45, -90, 360, "90", null]) {
    const replacement = bad === undefined ? { asset: "a", width: 10, height: 10 } : { asset: "a", width: 10, height: 10, fitRotation: bad };
    assert.equal(isImageEdit({ draw: 0, print: PRINT, replacement }), false, String(bad));
  }
  assert.equal(isImageEdit({ draw: 0, print: PRINT, delta: [1, 0, 2, 0, 0, 0] }), false);
  assert.equal(isImageEdit({ draw: 0, print: PRINT, delta: [1, 0, 0, 1, Infinity, 0] }), false);
  assert.equal(isImageEdit({ draw: 0, print: PRINT, delta: [1, 0, 0, 1, 0] }), false);
  // 정규형이 아닌 것: 항등 delta, 빈 편집, removed 에 다른 필드
  assert.equal(isImageEdit({ draw: 0, print: PRINT, delta: [1, 0, 0, 1, 0, 0] }), false);
  assert.equal(isImageEdit({ draw: 0, print: PRINT }), false);
  assert.equal(isImageEdit({ ...removed(0), delta: [1, 0, 0, 1, 2, 0] }), false);
  assert.equal(isImageEdit(null), false);
});

test("putImageEdit: draw 오름차순으로 끼우고 같은 draw 는 바꾸며, 원본 쪽이 아니면 RangeError", () => {
  let s = putImageEdit(base(), "a:0", moved(7));
  s = putImageEdit(s, "a:0", removed(2));
  const again = moved(7, 9);
  s = putImageEdit(s, "a:0", again);
  assert.deepEqual(imageEditsOn(s, "a:0").map((e) => e.draw), [2, 7]);
  assert.equal(imageEditOf(s, "a:0", 7), again);
  assert.equal(imageEditOf(s, "a:0", 3), undefined);
  assert.equal(hasImageEdits(s), true);
  const withBlank = insertBlank(base(), "a:0", { width: 100, height: 100 }, "b1");
  assert.throws(() => putImageEdit(withBlank, "b1", moved(0)), RangeError);
  assert.throws(() => putImageEdit(base(), "없는 쪽", moved(0)), RangeError);
  assert.throws(() => putImageEdit(base(), "a:0", { draw: 0, print: PRINT }), RangeError);
});

test("dropImageEdit: 없는 것을 지우면 같은 상태 객체, 마지막 것을 지우면 그 쪽 키가 빠진다", () => {
  const s = putImageEdit(base(), "a:1", moved(4));
  assert.equal(dropImageEdit(s, "a:1", 5), s);
  assert.equal(dropImageEdit(s, "a:2", 4), s);
  const t = dropImageEdit(s, "a:1", 4);
  assert.deepEqual(t.imageEdits, {});
  assert.equal(hasImageEdits(t), false);
  assert.equal(imageEditsOn(t, "a:1").length, 0);
});

test("imageEditsKey: 같은 객체면 같은 글, 새 객체면 다른 글, 글자는 [0-9a-z.] 뿐", () => {
  const a = moved(0), b = removed(1);
  assert.equal(imageEditsKey([a, b]), imageEditsKey([a, b]));
  assert.notEqual(imageEditsKey([a, b]), imageEditsKey([moved(0), b]));
  assert.match(imageEditsKey([a, b]), /^[0-9a-z.]+$/);
  assert.equal(imageEditsKey([]), "");
});

test("sameImageEdit·toImageInput: 내용 비교, 선택 필드는 있을 때만 싣는다", () => {
  assert.equal(sameImageEdit(moved(0), moved(0)), true);
  assert.equal(sameImageEdit(moved(0), moved(0, 6)), false);
  assert.equal(sameImageEdit(removed(0), moved(0)), false);
  assert.equal(sameImageEdit(replaced(0, "a"), replaced(0, "a")), true);
  assert.equal(sameImageEdit(replaced(0, "a"), replaced(0, "b")), false);
  const turned: ImageEdit = { draw: 0, print: PRINT, replacement: { asset: "a", width: 20, height: 10, fitRotation: 90 } };
  assert.equal(sameImageEdit(replaced(0, "a"), turned), false);
  assert.deepEqual(Object.keys(toImageInput(removed(1))).sort(), ["draw", "print", "removed"]);
  assert.deepEqual(Object.keys(toImageInput(moved(1))).sort(), ["delta", "draw", "print"]);
  assert.deepEqual(toImageInput(replaced(1, "a")), replaced(1, "a"));
});

test("isPristine: 새 상태는 참, 그림 편집 하나를 넣으면 거짓", () => {
  assert.equal(DOC_STATE_KEYS.imageEdits, true);
  assert.deepEqual(base().imageEdits, {});
  assert.equal(isPristine(base()), true);
  assert.equal(isPristine(putImageEdit(base(), "a:2", removed(0))), false);
});

test("contentKey: 그림 편집이 있는 쪽은 비지 않고, 개체·글·그림 세 부분이 구분된다", () => {
  const edit: LineEdit = { line: 0, print: PRINT, text: "x", verdict: { tags: [], erased: 0, overflow: false } };
  const img = moved(0);
  const onlyImage = putImageEdit(base(), "a:0", img);
  const key1 = contentKey(onlyImage, "a:0");
  assert.equal(key1, `__i${imageEditsKey([img])}`);
  assert.equal(objectPartOf(key1), "");
  const rect = { kind: "shape", shape: "rect", frame: { cx: 1, cy: 1, w: 1, h: 1, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1, fill: null } as const;
  const all = putLineEdit(addObject(onlyImage, "a:0", "o1", rect), "a:0", edit);
  const key3 = contentKey(all, "a:0");
  const parts = key3.split("_");
  assert.equal(parts.length, 3);
  assert.equal(parts[2], `i${imageEditsKey([img])}`);
  assert.notEqual(parts[0], "");
  assert.notEqual(parts[1], "");
  assert.equal(objectPartOf(key3), parts[0]);
  assert.match(key3, /^[0-9a-z._]+$/);
  // 그림 편집이 없는 쪽은 예전 꼴 그대로
  assert.equal(contentKey(all, "a:1"), "");
  assert.equal(contentKey(putLineEdit(base(), "a:0", edit), "a:0").split("_").length, 2);
});

test("deletePages·subsetState: 지운 쪽의 그림 편집은 빠지고, 추린 쪽은 싣는다", () => {
  let s = putImageEdit(base(), "a:0", moved(0));
  s = putImageEdit(s, "a:2", removed(1));
  const d = deletePages(s, ["a:0"]);
  assert.deepEqual(Object.keys(d.imageEdits), ["a:2"]);
  const sub = subsetState(s, ["a:2"]);
  assert.deepEqual(Object.keys(sub.imageEdits), ["a:2"]);
  assert.equal(sub.imageEdits["a:2"], s.imageEdits["a:2"]);
  // 빠지는 쪽이 없으면 같은 참조
  assert.equal(imageEditsKept(s, () => true), s.imageEdits);
});

test("자산 세기: assetsOf·assetsInHistory·pageAssets 가 갈기 자산을 센다", () => {
  const s = putImageEdit(base(), "a:1", replaced(0, "img-r"));
  assert.deepEqual([...assetsOf(s)], ["img-r"]);
  assert.deepEqual([...pageAssets(s, "a:1")], ["img-r"]);
  assert.deepEqual([...pageAssets(s, "a:0")], []);
  let h = createHistory(base());
  h = commit(h, s);
  h = commit(h, dropImageEdit(s, "a:1", 0));
  assert.deepEqual([...assetsInHistory(h)], ["img-r"]);
});

test("덧그리기: 그림 편집이 있는 쪽은 덧그릴 수 없다(쪽 내용이 바뀐다)", () => {
  const assets = { get: () => undefined };
  const s = putImageEdit(base(), "a:1", moved(0));
  assert.equal(pageSketchable(s, "a:1", assets), false);
  assert.equal(pageSketchable(s, "a:0", assets), true);
});
