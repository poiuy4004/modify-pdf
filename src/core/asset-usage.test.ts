import { test } from "node:test";
import assert from "node:assert/strict";
import { assetsInHistory, assetsOf, fontsOf, pageAssets, pageFonts } from "./asset-usage.ts";
import { createDocState } from "./doc-state.ts";
import type { DocState } from "./doc-state.ts";
import { commit, createHistory, HISTORY_LIMIT, markSaved, undo } from "./history.ts";
import { addObject, removeObjects } from "./object-ops.ts";
import { deletePages } from "./page-ops.ts";
import type { AssetId, FontKey, ImageObject, ShapeObject, TextObject } from "./objects.ts";
import { TEXT_DEFAULTS } from "./objects.ts";

const S2 = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 2 });
const FRAME = { cx: 50, cy: 50, w: 20, h: 10, angle: 0 };

function image(asset: AssetId): ImageObject {
  return { kind: "image", frame: FRAME, opacity: 1, asset };
}
function text(font: FontKey): TextObject {
  return { kind: "text", frame: FRAME, opacity: 1, ...TEXT_DEFAULTS, text: "글", font };
}
const shape: ShapeObject = { kind: "shape", shape: "rect", frame: FRAME, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null };

function sorted<T>(set: ReadonlySet<T>): T[] {
  return [...set].sort();
}

test("assetsOf: 이미지 개체가 가리키는 자산만, 같은 자산은 한 번", () => {
  let s: DocState = S2;
  assert.deepEqual(sorted(assetsOf(s)), []);
  s = addObject(s, "a:0", "o1", image("img-1"));
  s = addObject(s, "a:1", "o2", image("img-2"));
  s = addObject(s, "a:1", "o3", image("img-1"));
  s = addObject(s, "a:1", "o4", shape);
  s = addObject(s, "a:1", "o5", text("serif-400"));
  assert.deepEqual(sorted(assetsOf(s)), ["img-1", "img-2"]);
});

test("fontsOf: serif-700 텍스트 하나 → {serif-700, sans-400}, 텍스트 없음 → 빈 집합", () => {
  assert.deepEqual(sorted(fontsOf(S2)), []);
  const withShape = addObject(S2, "a:0", "o1", shape);
  assert.deepEqual(sorted(fontsOf(addObject(withShape, "a:0", "o2", image("img-1")))), []);
  const one = addObject(S2, "a:0", "t1", text("serif-700"));
  assert.deepEqual(sorted(fontsOf(one)), ["sans-400", "serif-700"]);
  const sansOnly = addObject(S2, "a:0", "t1", text("sans-400"));
  assert.deepEqual(sorted(fontsOf(sansOnly)), ["sans-400"]);
  const two = addObject(one, "a:1", "t2", text("pen-400"));
  assert.deepEqual(sorted(fontsOf(two)), ["pen-400", "sans-400", "serif-700"]);
});

test("pageAssets·pageFonts: 그 쪽 개체만 본다", () => {
  let s: DocState = S2;
  s = addObject(s, "a:0", "o1", image("img-1"));
  s = addObject(s, "a:0", "t1", text("serif-700"));
  s = addObject(s, "a:1", "o2", image("img-2"));
  assert.deepEqual(sorted(pageAssets(s, "a:0")), ["img-1"]);
  assert.deepEqual(sorted(pageAssets(s, "a:1")), ["img-2"]);
  assert.deepEqual(sorted(pageFonts(s, "a:0")), ["sans-400", "serif-700"]);
  assert.deepEqual(sorted(pageFonts(s, "a:1")), []);
  assert.deepEqual(sorted(pageAssets(s, "없는 쪽")), []);
  assert.deepEqual(sorted(pageFonts(s, "없는 쪽")), []);
});

test("assetsInHistory: 넣고 지운 그림의 자산은 past 에 있으면 들어 있다", () => {
  const added = addObject(S2, "a:0", "o1", image("img-1"));
  const removed = removeObjects(added, ["o1"]);
  let h = commit(commit(createHistory(S2), added), removed);
  assert.deepEqual(sorted(assetsOf(h.present)), []);
  assert.deepEqual(sorted(assetsInHistory(h)), ["img-1"]);
  // 실행 취소해서 future 에만 있어도 들어 있다
  h = undo(undo(h));
  assert.equal(h.present, S2);
  assert.deepEqual(sorted(assetsInHistory(h)), ["img-1"]);
});

test("assetsInHistory: 이력 한계로 past 에서 밀려난 상태의 자산은 빠진다", () => {
  const added = addObject(S2, "a:0", "o1", image("img-1"));
  const removed = removeObjects(added, ["o1"]);
  let h = commit(commit(createHistory(S2), added), removed); // 2번 commit: past = [S2, added]
  // added 가 past[0] 에 오게 채운다: 커밋을 c 번 하면 past 는 마지막 HISTORY_LIMIT 개
  let state = removed;
  for (let i = 0; i < HISTORY_LIMIT - 1; i++) {
    state = { ...state }; // 새 상태 객체(내용은 같음)
    h = commit(h, state);
  }
  assert.equal(h.past.length, HISTORY_LIMIT);
  assert.equal(h.past[0], added);
  assert.deepEqual(sorted(assetsInHistory(h)), ["img-1"]);
  h = commit(h, { ...state }); // added 를 가리키는 칸이 밀려난다
  assert.notEqual(h.past[0], added);
  assert.deepEqual(sorted(assetsInHistory(h)), []);
});

test("assetsInHistory: 저장 지점(saved)이 가리키는 자산은 남는다", () => {
  const added = addObject(S2, "a:0", "o1", image("img-1"));
  let h = markSaved(commit(createHistory(S2), added), added);
  let state = removeObjects(added, ["o1"]);
  h = commit(h, state);
  for (let i = 0; i < HISTORY_LIMIT + 3; i++) {
    state = { ...state };
    h = commit(h, state);
  }
  assert.ok(!h.past.includes(added));
  assert.equal(h.saved, added);
  assert.deepEqual(sorted(assetsInHistory(h)), ["img-1"]);
});

// ---- 4단계 C 과제 10: 줄 편집이 가리키는 글꼴 열쇠(사용자 글꼴 놓기 — D21) ----
import { glyphFontsInHistory, glyphFontsInState } from "./asset-usage.ts";
import type { ParagraphEdit } from "./paragraph-edits.ts";
import type { LineEdit } from "./line-edits.ts";
import type { GlyphFontKey } from "./glyph-font-key.ts";

const U1 = `user:${"a".repeat(64)}:0` as GlyphFontKey;
const U2 = `user:${"b".repeat(64)}:1` as GlyphFontKey;
const lineWith = (line: number, key?: GlyphFontKey): LineEdit => ({
  line, print: `p${line}`, text: "새 글",
  verdict: key === undefined ? { tags: [], erased: 0, overflow: false } : { tags: ["imported"], erased: 0, overflow: false, added: 1, fontName: "글꼴" },
  ...(key === undefined ? {} : { font: { key, tag: "imported" as const, name: "글꼴" } }),
});
const withLines = (s: DocState, edits: readonly LineEdit[]): DocState => ({ ...s, lineEdits: { "a:0": edits } });

test("glyphFontsInHistory: past·present·future·saved·base 의 줄 편집 글꼴 열쇠, 글꼴 없는 편집은 셈에 없다", () => {
  let h = createHistory(S2);
  assert.deepEqual(sorted(glyphFontsInHistory(h)), []);
  h = commit(h, withLines(S2, [lineWith(0, U1)]));
  h = commit(h, withLines(S2, [lineWith(0, U2), lineWith(1)]));
  assert.deepEqual(sorted(glyphFontsInHistory(h)), [U1, U2].sort());
  h = undo(h);
  assert.deepEqual(sorted(glyphFontsInHistory(h)), [U1, U2].sort(), "되돌린 칸(future)도 가리킨다");
  h = commit(h, S2); // future 를 버린다
  assert.deepEqual(sorted(glyphFontsInHistory(h)), [U1], "past 에만 남은 열쇠");
});

test("fontsOf·pageFonts: sans 칸 값이 있으면 sans-400(쪽 1 에만 있으면 쪽 1 에만)", () => {
  const s: DocState = { ...S2, fieldValues: { f: { value: { kind: "text", text: "홍" }, pages: [1], sans: true } } };
  assert.ok(fontsOf(s).has("sans-400"));
  assert.equal(pageFonts(s, "a:0").has("sans-400"), false);
  assert.ok(pageFonts(s, "a:1").has("sans-400"));
  const plain: DocState = { ...S2, fieldValues: { f: { value: { kind: "text", text: "a" }, pages: [1], sans: false } } };
  assert.equal(fontsOf(plain).has("sans-400"), false);
  assert.equal(fontsOf(S2).has("sans-400"), false);
});

test("fontsOf: 쪽을 지워 남은 쪽에 위젯이 없으면 sans-400 을 싣지 않는다(M1)", () => {
  const s: DocState = { ...S2, fieldValues: { f: { value: { kind: "text", text: "홍" }, pages: [1], sans: true } } };
  assert.ok(fontsOf(s).has("sans-400"));
  assert.equal(fontsOf(deletePages(s, ["a:1"])).has("sans-400"), false);
  assert.ok(fontsOf(deletePages(s, ["a:0"])).has("sans-400"));
});

test("pageFonts: sans:false 항목은 쪽에 있어도 sans-400 을 끌어오지 않는다(M2)", () => {
  const s: DocState = { ...S2, fieldValues: { f: { value: { kind: "text", text: "a" }, pages: [1], sans: false } } };
  assert.equal(pageFonts(s, "a:1").has("sans-400"), false);
});

test("pageFonts: 끼워 넣은 다른 원본의 같은 sourceIndex 쪽은 sans-400 을 끌어오지 않는다(M2)", () => {
  const foreign: DocState = {
    ...S2, order: [...S2.order, "b:1"],
    pages: { ...S2.pages, "b:1": { kind: "source", id: "b:1", source: "b", sourceIndex: 1, rotation: 0 } },
    fieldValues: { f: { value: { kind: "text", text: "홍" }, pages: [1], sans: true } },
  };
  assert.equal(pageFonts(foreign, "b:1").has("sans-400"), false);
  assert.ok(pageFonts(foreign, "a:1").has("sans-400"));
});

test("glyphFontsInState·glyphFontsInHistory: 문단 편집에만 쓰인 글꼴도 센다(5단계 D 검토 I2)", () => {
  const para: ParagraphEdit = {
    lines: [0, 1], prints: ["0000000000000000", "0000000000000000"], text: "새 글",
    verdict: { lines: 1, grown: 0, overlap: false, added: 1, fontName: "글꼴" },
    font: { key: U1, tag: "imported", name: "글꼴" },
  };
  const s: DocState = { ...S2, paragraphEdits: { "a:0": [para] } };
  assert.deepEqual([...glyphFontsInState(s)], [U1]);
  assert.deepEqual([...glyphFontsInHistory(commit(createHistory(S2), s))], [U1]);
  assert.deepEqual([...glyphFontsInState(S2)], []);
});
