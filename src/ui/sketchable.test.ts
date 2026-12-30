import { test } from "node:test";
import assert from "node:assert/strict";
import { canSketch, pageSketchable } from "./sketchable.ts";
import type { DocState } from "../core/doc-state.ts";
import { NO_FIELD_VALUES } from "../core/form-values.ts";
import { mergeScrubs, NO_SCRUB_CHOICE, NO_SCRUBS } from "../core/scrubs.ts";
import type { PageObject } from "../core/objects.ts";

const assets = (withBitmap: boolean) => ({ get: () => ({ bitmap: withBitmap ? ({} as ImageBitmap) : null }) }) as never;
const shape = { kind: "shape", shape: "rect", frame: { cx: 1, cy: 1, w: 1, h: 1, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1, fill: null } as PageObject;
const text = { kind: "text" } as PageObject;
const image = { kind: "image", asset: "img-1" } as PageObject;

test("덧그릴 수 있음: 글 개체는 과제 15 부터 그린다(sketch-text.tsx — 등록한 보유 글꼴)", () => {
  assert.equal(canSketch(text, assets(true)), true);
  assert.equal(canSketch(shape, assets(false)), true);
});

test("덧그릴 수 있음: 그림은 비트맵이 있을 때만(검토 Minor 1)", () => {
  assert.equal(canSketch(image, assets(true)), true);
  assert.equal(canSketch(image, assets(false)), false);
});

test("쪽: 개체를 모두 덧그릴 수 있어야 참, 개체 없는 쪽은 참", () => {
  const state = { layers: { p: ["a", "i"], q: ["a", "t"] }, objects: { a: shape, t: text, i: image }, lineEdits: {}, paragraphEdits: {}, imageEdits: {}, redactions: {}, scrubs: NO_SCRUBS, fieldValues: NO_FIELD_VALUES } as unknown as DocState;
  assert.equal(pageSketchable(state, "p", assets(false)), false);
  assert.equal(pageSketchable(state, "q", assets(false)), true);
  assert.equal(pageSketchable(state, "r", assets(true)), true);
});

test("쪽(4단계 A): 글 편집이 있으면 덧그릴 수 없다 — 원래 쪽으로 바꾸면 고치기 전 글이 보인다", () => {
  const edit = { line: 0, print: "0000000000000000", text: "x", verdict: { tags: [], erased: 0, overflow: false } };
  const state = { layers: { q: ["a"] }, objects: { a: shape }, lineEdits: { q: [edit], r: [edit] }, paragraphEdits: {}, imageEdits: {}, redactions: {}, scrubs: NO_SCRUBS, fieldValues: NO_FIELD_VALUES } as unknown as DocState;
  assert.equal(pageSketchable(state, "q", assets(true)), false, "개체도 있는 쪽");
  assert.equal(pageSketchable(state, "r", assets(true)), false, "글 편집만 있는 쪽");
  assert.equal(pageSketchable(state, "s", assets(true)), true, "편집 없는 쪽은 그대로");
});

test("쪽(5단계 B1): 적용된 가리기 영역이 있으면 덧그릴 수 없다 — 원래 쪽으로 바꾸면 가린 내용이 보인다. 적용 전 영역은 상관없다", () => {
  const pending = { id: 1, rect: [0, 0, 10, 10], applied: false, origin: "drawn" };
  const applied = { id: 2, rect: [20, 20, 30, 30], applied: true, origin: "drawn" };
  const state = { layers: { q: ["a"] }, objects: { a: shape }, lineEdits: {}, paragraphEdits: {}, imageEdits: {}, redactions: { q: [pending, applied], r: [applied], s: [pending] }, scrubs: NO_SCRUBS, fieldValues: NO_FIELD_VALUES } as unknown as DocState;
  assert.equal(pageSketchable(state, "q", assets(true)), false, "개체도 있는 쪽");
  assert.equal(pageSketchable(state, "r", assets(true)), false, "적용된 영역만 있는 쪽");
  assert.equal(pageSketchable(state, "s", assets(true)), true, "적용 전 영역만 있는 쪽은 그대로");
  assert.equal(pageSketchable(state, "t", assets(true)), true, "영역 없는 쪽");
});

test("쪽(5단계 B3 D25): 지우기가 건드리는 쪽은 덧그릴 수 없다 — 원래 쪽으로 바꾸면 지울 주석·위젯이 보인다", () => {
  const applied = { id: 1, rect: [0, 0, 10, 10], applied: true, origin: "drawn" };
  const base = { layers: {}, objects: {}, lineEdits: {}, paragraphEdits: {}, imageEdits: {}, redactions: { p: [applied] }, order: ["p", "q", "r"], fieldValues: NO_FIELD_VALUES };
  const scrubs = mergeScrubs(NO_SCRUBS, { ...NO_SCRUB_CHOICE, found: true }, ["kim"], { found: ["q"], attachments: [] }, base.order);
  const state = { ...base, scrubs } as unknown as DocState;
  assert.equal(pageSketchable(state, "q", assets(true)), false, "건드리는 쪽");
  assert.equal(pageSketchable(state, "r", assets(true)), true, "건드리지 않는 쪽");
  const noApplied = { ...base, redactions: {}, scrubs } as unknown as DocState;
  assert.equal(pageSketchable(noApplied, "q", assets(true)), false, "효력 = anyScrub — 적용 영역이 있던 쪽을 지운 문서도 건드린다(최종 고침 판정 1)");
  assert.equal(pageSketchable({ ...noApplied, scrubs: NO_SCRUBS, fieldValues: NO_FIELD_VALUES } as unknown as DocState, "q", assets(true)), true, "켜진 것이 없으면 그대로");
});

test("쪽(5단계 C 개정 1 I9): 위젯이 있는 채운 칸이 있는 쪽은 덧그릴 수 없다 — 원래 쪽으로 바꾸면 채운 값이 사라진다", () => {
  const pages = { q: { kind: "source", id: "q", source: "a", sourceIndex: 0, rotation: 0 }, r: { kind: "source", id: "r", source: "a", sourceIndex: 1, rotation: 0 } };
  const fieldValues = { x: { value: { kind: "text", text: "홍" }, pages: [0], sans: true } };
  const state = { base: "a", pages, layers: { q: ["a"], r: ["a"] }, objects: { a: shape }, lineEdits: {}, paragraphEdits: {}, imageEdits: {}, redactions: {}, scrubs: NO_SCRUBS, fieldValues } as unknown as DocState;
  assert.equal(pageSketchable(state, "q", assets(true)), false, "위젯이 있는 쪽");
  assert.equal(pageSketchable(state, "r", assets(true)), true, "위젯 없는 쪽은 그대로");
});

test("쪽(5단계 D): 문단 편집이 있으면 덧그릴 수 없다 — 줄 편집과 같은 까닭", () => {
  const para = { lines: [0, 1], prints: ["0000000000000000", "0000000000000000"], text: "가", verdict: { lines: 1, grown: 0, overlap: false } };
  const state = { layers: {}, objects: {}, lineEdits: {}, paragraphEdits: { q: [para] }, imageEdits: {}, redactions: {}, scrubs: NO_SCRUBS, fieldValues: NO_FIELD_VALUES } as unknown as DocState;
  assert.equal(pageSketchable(state, "q", assets(true)), false);
  assert.equal(pageSketchable(state, "r", assets(true)), true);
});
