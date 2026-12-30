// 4단계 C 과제 10: 사용자 글꼴 놓기(D21) — 이력 어디에서도(되돌리기 끝까지 포함) 가리키지 않게 된 열쇠만 놓고 엔진에 font-forget.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState, type DocState } from "../core/doc-state.ts";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import { commit, createHistory, undo, type History } from "../core/history.ts";
import type { LineEdit } from "../core/line-edits.ts";
import type { FaceInfo } from "../judge/font-inspect.ts";
import { resetGlyphFonts, watchGlyphFontRelease } from "./glyph-font-release.ts";
import { createGlyphFontStore } from "./glyph-font-store.ts";
import { createLineFontMemory } from "./line-font-memory.ts";

const K1 = `user:${"a".repeat(64)}:0` as GlyphFontKey;
const K2 = `user:${"b".repeat(64)}:0` as GlyphFontKey;
const FACE: FaceInfo = { index: 0, postscriptName: "A", fullName: "A", family: "A", subfamily: "", embed: "installable", variable: false, glyphs: 3 };
const S = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 1 });
const edit = (key: GlyphFontKey): LineEdit => ({
  line: 0, print: "p", text: "새", verdict: { tags: ["imported"], erased: 0, overflow: false, added: 1, fontName: "A" }, font: { key, tag: "imported", name: "A" },
});
const using = (key: GlyphFontKey): DocState => ({ ...S, lineEdits: { "a:0": [edit(key)] } });

function fakeStore(h: History<DocState>) {
  const listeners = new Set<() => void>();
  let doc: { history: History<DocState>; sourceId: string } | null = { history: h, sourceId: "a" };
  return {
    getState: () => ({ doc }) as never,
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    set(next: History<DocState> | null, sourceId = "a") {
      doc = next === null ? null : { history: next, sourceId };
      for (const l of [...listeners]) l();
    },
  };
}

function setup(h: History<DocState>) {
  const store = fakeStore(h);
  const fonts = createGlyphFontStore();
  const memory = createLineFontMemory();
  const forgotten: GlyphFontKey[][] = [];
  let pending: ReadonlySet<GlyphFontKey> = new Set();
  const pendingListeners = new Set<() => void>();
  const stop = watchGlyphFontRelease(store, fonts, {
    forget: async (keys) => void forgotten.push([...keys]),
    memory,
    extraKeep: () => pending,
    extraChanged: (l) => (pendingListeners.add(l), () => void pendingListeners.delete(l)),
  });
  const setPending = (keys: readonly GlyphFontKey[]) => {
    pending = new Set(keys);
    for (const l of [...pendingListeners]) l();
  };
  return { store, fonts, memory, forgotten, stop, setPending };
}

test("되돌리기 끝(future)까지 가리키지 않게 된 뒤에야 놓고 font-forget, 그 열쇠를 고른 기억만 지운다", () => {
  let h = commit(createHistory(S), using(K1));
  const { store, fonts, memory, forgotten } = setup(h);
  fonts.put(K1, new Uint8Array([1]), { face: FACE, name: "A" });
  memory.setChoice("a:3 0", { key: K1, tag: "imported", name: "A" });
  memory.setVerdict("a:3 0", K1, "accept");
  h = undo(h);
  store.set(h);
  assert.notEqual(fonts.bytes(K1), null, "future 에 있다");
  h = commit(h, using(K2)); // future 를 버린다 — K1 은 어디에도 없다
  store.set(h);
  assert.equal(fonts.bytes(K1), null);
  assert.deepEqual(forgotten, [[K1]]);
  assert.equal(memory.choice("a:3 0"), undefined);
  assert.equal(memory.verdict("a:3 0", K1), "accept");
});

test("아직 이력에 넣지 않은 고른 글꼴(extraKeep)은 놓지 않고, 풀리면 놓는다", () => {
  const { store, fonts, forgotten, setPending } = setup(createHistory(S));
  setPending([K2]);
  fonts.put(K2, new Uint8Array([2]), { face: FACE, name: "B" });
  store.set(commit(createHistory(S), S));
  assert.notEqual(fonts.bytes(K2), null);
  setPending([]);
  assert.equal(fonts.bytes(K2), null);
  assert.deepEqual(forgotten, [[K2]]);
});

test("문서가 바뀌면 resetGlyphFonts 가 창고·기억을 모두 비우고 엔진에 잊게 한다", async () => {
  const fonts = createGlyphFontStore();
  const memory = createLineFontMemory();
  fonts.put(K1, new Uint8Array([1]), { face: FACE, name: "A" });
  memory.setVerdict("a:3 0", K1, "accept");
  const forgotten: GlyphFontKey[][] = [];
  resetGlyphFonts(fonts, memory, async (keys) => void forgotten.push([...keys]));
  assert.equal(fonts.bytes(K1), null);
  assert.equal(memory.verdict("a:3 0", K1), undefined);
  assert.deepEqual(forgotten, [[K1]]);
  resetGlyphFonts(fonts, memory, async (keys) => void forgotten.push([...keys]));
  assert.equal(forgotten.length, 1, "놓을 것이 없으면 엔진에 묻지 않는다");
});
