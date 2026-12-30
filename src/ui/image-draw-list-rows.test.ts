import { test } from "node:test";
import assert from "node:assert/strict";
import type { ImageDrawEntry } from "../app/image-draw-store.ts";
import { IMAGE_BAR_TEXT, IMAGE_BLOCK_TEXT, IMAGE_LIST_BLOCK_TEXT, IMAGE_TEXT } from "../app/image-edit-text.ts";
import type { ImageDrawInfo } from "../core/image-draw-info.ts";
import type { ImageEdit } from "../core/image-edits.ts";
import { revertNotice, imageListEmptyText, imageListRows, imageRowStatus, listSkeletonCount, LIST_SKELETON_DEFAULT, LIST_SKELETON_MAX } from "./image-draw-list-rows.ts";

const info = (draw: number, ctm: ImageDrawInfo["ctm"] = [100, 0, 0, 50, 0, 0]): ImageDrawInfo => ({
  draw, name: `Im${draw}`, print: `p${draw}`, ctm, clip: { kind: "none" }, abilities: { transform: "free", remove: true, replace: true },
  width: 640, height: 480, ref: null, mask: "none", filter: null,
});
const ready = (draws: ImageDrawInfo[], block?: "unreadable" | "duplicate-page" | "too-many"): ImageDrawEntry =>
  ({ state: "ready", list: block === undefined ? { draws } : { draws, block } });

test("imageListRows: 로딩·쉼은 loading, 오류는 error", () => {
  assert.equal(imageListRows({ state: "loading" }, []), "loading");
  assert.equal(imageListRows({ state: "idle" }, []), "loading", "아직 묻지 않은 쪽 — 팝오버가 곧 읽는다");
  assert.equal(imageListRows({ state: "error", retry: () => {} }, []), "error");
});

test("imageListRows: 그림 0 개이거나 고를 수 없는 쪽(block)이면 empty", () => {
  assert.equal(imageListRows(ready([]), []), "empty");
  assert.equal(imageListRows(ready([info(0)], "too-many"), []), "empty");
});

test("imageListRows: 정상 — 라벨 「그림 n · 가로×세로 px」(목록 차례 1 부터), 상태, 지운 행은 고를 수 없음", () => {
  const edits: ImageEdit[] = [
    { draw: 1, print: "p1", removed: true },
    { draw: 2, print: "p2", delta: [1, 0, 0, 1, 5, 0] },
    { draw: 3, print: "p3", delta: [1, 0, 0, 1, 5, 0], replacement: { asset: "a", width: 10, height: 10, fitRotation: 0 } },
  ];
  const rows = imageListRows(ready([info(0), info(1), info(2), info(3)]), edits);
  assert.ok(Array.isArray(rows));
  assert.deepEqual(rows.map((r) => [r.draw, r.label, r.status, r.selectable]), [
    [0, "그림 1 · 640×480 px", "그대로", true],
    [1, "그림 2 · 640×480 px", "지움", false],
    [2, "그림 3 · 640×480 px", "옮김", true],
    [3, "그림 4 · 640×480 px", "갈아 끼움", true],
  ]);
});

test("imageListRows: 넓이 없는 그림(CTM 모름)도 목록에 들고 고를 수 있다 — 쪽에서는 고를 수 없으니 여기서 지우기·되돌리기", () => {
  const rows = imageListRows(ready([info(0, [0, 0, 0, 0, 0, 0])]), []);
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.selectable, true);
});

test("imageRowStatus: 편집 없음 그대로, 지움, 갈기(옮김과 함께여도 갈아 끼움), 옮김", () => {
  assert.equal(imageRowStatus(undefined), "그대로");
  assert.equal(imageRowStatus({ draw: 0, print: "p", removed: true }), "지움");
  assert.equal(imageRowStatus({ draw: 0, print: "p", replacement: { asset: "a", width: 1, height: 1, fitRotation: 0 } }), "갈아 끼움");
  assert.equal(imageRowStatus({ draw: 0, print: "p", delta: [2, 0, 0, 2, 0, 0] }), "옮김");
});

test("imageListEmptyText: 고를 수 없는 쪽은 그 까닭, 그림이 없으면 빈 결과 문구", () => {
  assert.equal(imageListEmptyText(ready([], "duplicate-page")), IMAGE_LIST_BLOCK_TEXT["duplicate-page"]);
  assert.equal(imageListEmptyText(ready([])), IMAGE_TEXT.listEmpty);
  assert.equal(imageListEmptyText({ state: "loading" }), IMAGE_TEXT.listEmpty);
});

test("listSkeletonCount: 그 쪽 그림 수를 알면 그 수(한 화면 분량까지), 모르면 3", () => {
  assert.equal(LIST_SKELETON_DEFAULT, 3);
  assert.equal(listSkeletonCount(undefined), 3);
  assert.equal(listSkeletonCount(0), 3, "0 개였던 쪽 — 다시 읽는 동안은 기본 수");
  assert.equal(listSkeletonCount(2), 2);
  assert.equal(listSkeletonCount(500), LIST_SKELETON_MAX);
});

test("imageListRows: 가린 그림(5단계 B1 D28)은 redacted 가 참 — 지운 행의 [되돌리기]를 막는 데 쓴다", () => {
  const hidden: ImageDrawInfo = { ...info(1), abilities: { transform: "none", remove: false, replace: false, why: "redacted" } };
  const rows = imageListRows(ready([info(0), hidden]), [{ draw: 1, print: "p1", removed: true }]);
  assert.ok(Array.isArray(rows));
  assert.deepEqual(rows.map((r) => [r.draw, r.status, r.redacted]), [[0, "그대로", false], [1, "지움", true]]);
});

test("revertNotice: 되돌렸으면 '되돌렸습니다', 거절이면 그 까닭(가린 그림 — 과제 8 수정 1)", () => {
  assert.equal(revertNotice({ ok: true }), IMAGE_BAR_TEXT.reverted);
  assert.equal(revertNotice({ ok: false, text: IMAGE_BLOCK_TEXT.redacted }), IMAGE_BLOCK_TEXT.redacted);
});
