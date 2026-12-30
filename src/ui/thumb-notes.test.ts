import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocState } from "../core/doc-state.ts";
import type { NoteObject, PageObject } from "../core/objects.ts";
import { notesSource, pageNoteIcons, pageNotesKey } from "./thumb-notes.ts";

const note = (x: number, color = "#ffd54f"): NoteObject => ({ kind: "note", at: { x, y: 700 }, text: "글", color });
const rect: PageObject = { kind: "shape", shape: "rect", frame: { cx: 5, cy: 5, w: 10, h: 10, angle: 0 }, stroke: "#000000", strokeWidth: 1, fill: null, opacity: 1 } as unknown as PageObject;

function stateWith(objects: Record<string, PageObject>, layer: string[]): DocState {
  return { order: ["p"], pages: { p: {} }, objects, layers: { p: layer } } as unknown as DocState;
}

test("pageNoteIcons: 지금 상태의 그 쪽 메모 아이콘(그리는 순서) — 그림의 판과 무관(메모는 판에 들지 않는다)", () => {
  const s = stateWith({ a: note(10), r: rect, b: note(20, "#43a047") }, ["a", "r", "b"]);
  assert.deepEqual(pageNoteIcons(s, "p"), [
    { key: "a", at: { x: 10, y: 700 }, color: "#ffd54f" },
    { key: "b", at: { x: 20, y: 700 }, color: "#43a047" },
  ]);
  assert.deepEqual(pageNoteIcons(undefined, "p"), []);
  assert.deepEqual(pageNoteIcons(stateWith({ r: rect }, ["r"]), "p"), []);
});

test("pageNotesKey: 메모가 바뀌면(글·자리·색·순서) 바뀌고, 메모가 아닌 개체만 바뀌면 그대로 — 썸네일 아이콘만 다시 그린다", () => {
  const a = note(10);
  const s = stateWith({ a, r: rect }, ["a", "r"]);
  const k = pageNotesKey(s, "p");
  assert.notEqual(k, "");
  assert.equal(pageNotesKey(stateWith({ a, r: { ...rect } as PageObject }, ["a", "r"]), "p"), k, "도형만 바뀜");
  assert.notEqual(pageNotesKey(stateWith({ a: { ...a, at: { x: 11, y: 700 } }, r: rect }, ["a", "r"]), "p"), k, "메모 옮김");
  assert.equal(pageNotesKey(stateWith({ r: rect }, ["r"]), "p"), "");
  assert.equal(pageNotesKey(undefined, "p"), "");
});

test("notesSource: 상태를 구독하고 지금 상태로 답한다", () => {
  let state = stateWith({ a: note(10) }, ["a"]);
  const ls = new Set<() => void>();
  const src = notesSource({ subscribe: (l) => (ls.add(l), () => void ls.delete(l)), getState: () => ({ doc: { history: { present: state } } }) });
  let n = 0;
  const off = src.subscribe(() => void n++);
  assert.equal(src.icons("p").length, 1);
  state = stateWith({ a: note(10), b: note(30) }, ["a", "b"]);
  ls.forEach((l) => l());
  assert.equal(n, 1);
  assert.equal(src.icons("p").length, 2);
  off();
  assert.equal(ls.size, 0);
});
