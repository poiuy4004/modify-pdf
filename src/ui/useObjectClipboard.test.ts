import { test } from "node:test";
import assert from "node:assert/strict";
import { OBJECT_CLIPBOARD_TYPE, onObjectCopy, onObjectPaste } from "./useObjectClipboard.ts";
import { NOT_SELECTED_TEXT } from "./object-focus-rules.ts";
import type { ObjectHost } from "./object-host.ts";

// Node 에는 DOM 이 없다 — 문서 영역 안의 요소처럼 보이는 가짜(Element 를 잠깐 둔다)
class FakeElement {
  closest(sel: string) {
    return sel === "[data-doc-pane]" ? this : null;
  }
}

function paste(token: string, files = 0) {
  const g = globalThis as { Element?: unknown };
  const had = g.Element;
  g.Element = FakeElement;
  const pasted: string[] = [];
  let prevented = false;
  const host = {
    clipboardToken: "세션-1",
    store: { getState: () => ({ doc: { history: { present: { order: ["p0"] } } }, view: { currentPage: 0 } }) },
    objects: { canPaste: () => true, paste: (page: string) => void pasted.push(page) },
  } as unknown as Pick<ObjectHost, "store" | "objects" | "clipboardToken">;
  const e = {
    defaultPrevented: false,
    target: new FakeElement(),
    clipboardData: { files: { length: files }, getData: (t: string) => (t === OBJECT_CLIPBOARD_TYPE ? token : "") },
    preventDefault() { prevented = true; },
  } as unknown as ClipboardEvent;
  try {
    onObjectPaste(e, host);
  } finally {
    g.Element = had;
  }
  return { pasted, prevented };
}

test("붙여넣기: 이 세션의 토큰이면 지금 쪽에 붙이고 기본 동작을 막는다", () => {
  assert.deepEqual(paste("세션-1"), { pasted: ["p0"], prevented: true });
});

test("붙여넣기: 토큰이 다르면(다른 탭·지난 세션·다른 앱의 글) 붙이지 않고 기존 길로 넘긴다(검토 Minor 7)", () => {
  for (const token of ["세션-2", ""]) assert.deepEqual(paste(token), { pasted: [], prevented: false }, token);
});

test("붙여넣기: 파일이 실려 있으면 건드리지 않는다", () => {
  assert.deepEqual(paste("세션-1", 1), { pasted: [], prevented: false });
});

test("고르지 않고 포커스만 있는 개체에서 ⌘X·⌘C: 클립보드를 건드리지 않고 「고르지 않았다」고 읽는다(최종 검토 B.M4)", () => {
  const g = globalThis as { Element?: unknown; window?: unknown };
  const had = { Element: g.Element, window: g.window };
  class ObjEl {
    getAttribute(n: string) { return n === "data-object-id" ? "b" : n === "data-object-page" ? "p" : null; }
    closest(sel: string) { return sel.startsWith("input") ? null : this; }
  }
  g.Element = ObjEl;
  g.window = { getSelection: () => null };
  const said: string[] = [];
  let prevented = false;
  try {
    const host = {
      clipboardToken: "세션-1",
      store: { getState: () => ({ objectSel: { page: null, ids: [] } }) },
      objects: { copy: () => assert.fail("복사하면 안 된다") },
      status: (t: string) => void said.push(t),
    } as unknown as Pick<ObjectHost, "store" | "objects" | "clipboardToken" | "status">;
    const e = { defaultPrevented: false, target: new ObjEl(), clipboardData: { setData: () => assert.fail() }, preventDefault() { prevented = true; } } as unknown as ClipboardEvent;
    onObjectCopy(e, host, true);
  } finally {
    g.Element = had.Element;
    g.window = had.window;
  }
  assert.deepEqual(said, [NOT_SELECTED_TEXT]);
  assert.equal(prevented, false);
});
