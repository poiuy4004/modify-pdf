// 4단계 C 최종 수정 1(관찰 b): 글 실행 취소를 가진 자리(ownsTextUndo) — 실행 취소·다시 실행 판단에만 쓴다(isTextEntry 는 그대로).
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTextEntry, ownsTextUndo } from "./text-entry.ts";

// Node 에는 DOM 이 없다 — 판정이 보는 Element 를 잠깐 둔다. closest 는 쉼표로 나뉜 선택자 가운데 태그 이름·contenteditable 만 맞춘다
class FakeElement {
  readonly tagName: string;
  readonly type: string;
  readonly editable: boolean;
  constructor(tag: string, type = "", editable = false) {
    this.tagName = tag.toUpperCase();
    this.type = type;
    this.editable = editable;
  }
  closest(sel: string): FakeElement | null {
    const parts = sel.split(",").map((s) => s.trim());
    const hit = parts.some((p) => (p.startsWith("[contenteditable]") ? this.editable : p.toUpperCase() === this.tagName));
    return hit ? this : null;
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
const el = (tag: string, type?: string, editable = false) => new FakeElement(tag, type, editable) as unknown as EventTarget;

test("ownsTextUndo: 글을 받는 input 형·textarea·편집 가능한 곳은 참", () => {
  withElement(() => {
    // HTMLInputElement.type 은 type 이 없거나 모르는 값이면 "text" 를 준다
    for (const t of ["text", "search", "email", "url", "tel", "password", "number"]) assert.equal(ownsTextUndo(el("input", t)), true, t);
    assert.equal(ownsTextUndo(el("textarea")), true);
    assert.equal(ownsTextUndo(el("div", "", true)), true);
  });
});

test("ownsTextUndo: 체크박스·라디오·단추·범위·색·파일 input 과 select 는 거짓(isTextEntry 는 그대로 참)", () => {
  withElement(() => {
    for (const t of ["checkbox", "radio", "button", "submit", "reset", "range", "color", "file"]) {
      assert.equal(ownsTextUndo(el("input", t)), false, t);
      assert.equal(isTextEntry(el("input", t)), true, `isTextEntry 는 바꾸지 않는다: ${t}`);
    }
    assert.equal(ownsTextUndo(el("select")), false);
    assert.equal(isTextEntry(el("select")), true);
    assert.equal(ownsTextUndo(el("button")), false);
  });
});

test("ownsTextUndo: Element 가 아니면 거짓", () => {
  withElement(() => {
    assert.equal(ownsTextUndo(null), false);
    assert.equal(ownsTextUndo({} as EventTarget), false);
  });
});
