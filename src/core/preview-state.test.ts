import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "./doc-state.ts";
import { addObject, checkObjectInvariants } from "./object-ops.ts";
import { insertBlank, insertSource, rotatePages } from "./page-ops.ts";
import type { ShapeObject } from "./objects.ts";
import { previewState } from "./preview-state.ts";

const S3 = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 3 });
const RECT: ShapeObject = { kind: "shape", shape: "rect", frame: { cx: 50, cy: 50, w: 20, h: 10, angle: 0 }, opacity: 1, stroke: null, strokeWidth: 1, fill: "#ff0000" };

test("previewState: 3쪽 상태에서 회전 90 인 2쪽 → order [2쪽], 더한 회전 90 그대로(덧붙임 A6), 그 쪽 개체만, 다른 원본 없음", () => {
  let s = insertSource(S3, { id: "b", name: "b.pdf", byteLength: 5, pageCount: 1 }, 0);
  s = rotatePages(s, ["a:1"], 90);
  s = addObject(s, "a:1", "obj-1", RECT);
  s = addObject(s, "a:0", "obj-2", RECT);
  s = addObject(s, "b:0", "obj-3", RECT);
  const p = previewState(s, "a:1");
  assert.deepEqual(p.order, ["a:1"]);
  assert.deepEqual(p.pages, { "a:1": { kind: "source", id: "a:1", source: "a", sourceIndex: 1, rotation: 90 } });
  assert.deepEqual(Object.keys(p.objects), ["obj-1"]);
  assert.deepEqual(p.layers, { "a:1": ["obj-1"] });
  assert.deepEqual(Object.keys(p.sources), ["a"]);
  assert.equal(p.base, "a");
  assert.equal(checkObjectInvariants(p), null);
  assert.equal(s.pages["a:1"]?.rotation, 90, "입력은 그대로");
});

test("previewState: 끼워 넣은 원본의 쪽 → 바탕과 그 원본만 남는다", () => {
  const s = insertSource(S3, { id: "b", name: "b.pdf", byteLength: 5, pageCount: 2 }, 1);
  const p = previewState(rotatePages(s, ["b:1"], -90), "b:1");
  assert.deepEqual(p.order, ["b:1"]);
  assert.deepEqual(Object.keys(p.sources).sort(), ["a", "b"]);
  assert.equal(p.pages["b:1"]?.rotation, 270);
});

test("previewState: 빈 쪽 → 바탕만 남고 크기·더한 회전은 그대로", () => {
  const s = rotatePages(insertBlank(S3, "a:2", { width: 300, height: 400 }, "blank-1"), ["blank-1"], 90);
  const p = previewState(s, "blank-1");
  assert.deepEqual(p.pages, { "blank-1": { kind: "blank", id: "blank-1", width: 300, height: 400, rotation: 90 } });
  assert.deepEqual(Object.keys(p.sources), ["a"]);
});

test("previewState: 한 쪽짜리 문서·회전 없는 쪽도 order 한 쪽, 회전 0", () => {
  const one = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 1 });
  const p = previewState(one, "a:0");
  assert.deepEqual(p.order, ["a:0"]);
  assert.equal(p.pages["a:0"]?.rotation, 0);
});

test("previewState: 없는 쪽이면 RangeError", () => {
  assert.throws(() => previewState(S3, "x:9"), RangeError);
});

test("screenPreviewState: 화면용 미리보기는 그 쪽의 메모를 뺀다(덧붙임 A7 — 화면의 메모 아이콘은 덧그리기 층이 똑바로 그린다), 글자 표시는 둔다", async () => {
  const { screenPreviewState } = await import("./preview-state.ts");
  const note = { kind: "note", at: { x: 10, y: 50 }, text: "가", color: "#ffd54f" } as const;
  const mark = { kind: "mark", style: "highlight", quads: [0, 10, 10, 10, 0, 0, 10, 0], color: "#ffeb3b" } as const;
  let s = addObject(S3, "a:1", "obj-1", RECT);
  s = addObject(s, "a:1", "obj-2", note);
  s = addObject(s, "a:1", "obj-3", mark);
  s = addObject(s, "a:0", "obj-4", note);
  const p = screenPreviewState(s, "a:1");
  assert.deepEqual(p.order, ["a:1"]);
  assert.deepEqual(p.layers, { "a:1": ["obj-1", "obj-3"] });
  assert.deepEqual(Object.keys(p.objects).sort(), ["obj-1", "obj-3"]);
  assert.equal(checkObjectInvariants(p), null);
  const only = screenPreviewState(addObject(S3, "a:2", "obj-9", note), "a:2");
  assert.deepEqual(only.layers, {}, "메모만 있던 쪽은 개체가 없는 쪽(원본 그대로)");
  assert.equal(screenPreviewState(addObject(S3, "a:2", "obj-1", RECT), "a:2").layers["a:2"]?.length, 1, "메모가 없으면 previewState 그대로");
});

test("미리보기 상태(4단계 A): 그 쪽의 글 편집만 따라가고, 메모를 빼도 글 편집은 남는다", async () => {
  const { screenPreviewState } = await import("./preview-state.ts");
  const { lineEditsOn, putLineEdit } = await import("./line-edits.ts");
  const edit = (line: number) =>
    ({ line, print: line.toString(16).padStart(16, "0"), text: "x", verdict: { tags: [], erased: 0, overflow: false } }) as const;
  const note = { kind: "note", at: { x: 10, y: 50 }, text: "가", color: "#ffd54f" } as const;
  let s = putLineEdit(S3, "a:1", edit(3));
  s = putLineEdit(s, "a:0", edit(1));
  s = addObject(s, "a:1", "obj-2", note);
  const p = previewState(s, "a:1");
  assert.deepEqual(Object.keys(p.lineEdits), ["a:1"]);
  assert.equal(p.lineEdits["a:1"], s.lineEdits["a:1"]);
  const screen = screenPreviewState(s, "a:1");
  assert.deepEqual(screen.layers, {});
  assert.deepEqual(lineEditsOn(screen, "a:1").map((e) => e.line), [3]);
});

test("미리보기 상태(5단계 D): 한 쪽짜리 미리보기 상태가 그 쪽의 문단 편집을 지닌다", async () => {
  const { putParagraphEdit } = await import("./paragraph-edit-ops.ts");
  const P = "0123456789abcdef";
  const para = (l: number[]) => ({ lines: l, prints: l.map(() => P), text: "가 나", verdict: { lines: 2, grown: 0, overlap: false } });
  let s = putParagraphEdit(S3, "a:1", para([0, 1]));
  s = putParagraphEdit(s, "a:0", para([2, 3]));
  const p = previewState(s, "a:1");
  assert.deepEqual(Object.keys(p.paragraphEdits), ["a:1"]);
  assert.equal(p.paragraphEdits["a:1"], s.paragraphEdits["a:1"]);
});
