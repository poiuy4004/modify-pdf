import { test } from "node:test";
import assert from "node:assert/strict";
import type { MarkObject, MarkStyle } from "../core/objects.ts";
import { MARK_CANCEL_TEXT, listenMarkSelect, type MarkSelectEnv } from "./mark-select.ts";
import { down, move, toolHarness } from "./test-support/tool-harness.ts";

const glyph = { tagName: "SPAN", textContent: "가", closest: (s: string) => (s === ".textLayer" ? {} : null) };
const blank = { tagName: "DIV", textContent: "", closest: () => null };
const MARK = (style: MarkStyle, color: string): MarkObject => ({ kind: "mark", style, quads: [0, 10, 10, 10, 0, 0, 10, 0], color });

function setup(tool: string, opts: { blocked?: string; reject?: boolean; empty?: boolean } = {}) {
  const t = toolHarness(tool, opts);
  const log = { cleared: 0, collected: [] as [MarkStyle, string][] };
  const later: (() => void)[] = [];
  let selected = true;
  const env: MarkSelectEnv = {
    win: t.win as unknown as MarkSelectEnv["win"],
    range: () => (selected ? ({} as Range) : null),
    clear: () => void (log.cleared += 1),
    collect: (_r, style, color) => {
      log.collected.push([style, color]);
      return opts.empty === true ? [] : [{ page: "p", obj: MARK(style, color) }, { page: "q", obj: MARK(style, color) }];
    },
    later: (f) => void later.push(f),
  };
  const off = listenMarkSelect(t.host as unknown as HTMLElement, () => t.ctx, env);
  const run = () => later.splice(0).forEach((f) => f());
  return { ...t, env, log, off, run, setSelected: (v: boolean) => void (selected = v) };
}

test("글자 표시 도구로 글자를 끌어 고르고 놓으면: 브라우저 선택을 막지 않고, 놓은 뒤 선택으로 쪽마다 하나씩 addAcross 한 번, 선택을 지운다", () => {
  const t = setup("highlight");
  const e = down(100, 100, { target: glyph });
  t.host.fire("pointerdown", e);
  assert.equal(e.defaultPrevented, false, "글 선택은 브라우저가 한다");
  assert.ok(t.win.count() > 0, "끄는 동안만 창 듣기");
  t.win.fire("pointerup", move(200, 100));
  assert.equal(t.win.count(), 0);
  assert.equal(t.across.length, 0, "선택이 굳은 뒤(다음 차례)에 읽는다");
  t.run();
  assert.deepEqual(t.log.collected, [["highlight", "#ffeb3b"]]);
  assert.equal(t.across.length, 1);
  assert.equal(t.across[0]!.length, 2);
  assert.equal(t.log.cleared, 1);
  assert.deepEqual(t.selects.at(-1), [null, []], "도구는 켜진 채 — 넣은 표시는 고르지 않는다");
});

test("끄는 중 Esc·⌘Z 는 선택을 지우고 넣지 않는다(가로채기 단계 — 전역 단축키로 넘기지 않는다), 취소를 한 번 읽는다", () => {
  for (const key of [{ key: "Escape" }, { key: "z", metaKey: true }]) {
    const t = setup("underline");
    t.host.fire("pointerdown", down(100, 100, { target: glyph }));
    let stopped = false;
    t.win.fire("keydown", { type: "keydown", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...key, preventDefault() {}, stopPropagation() { stopped = true; } });
    assert.equal(stopped, true);
    assert.equal(t.log.cleared, 1);
    assert.deepEqual(t.said, [MARK_CANCEL_TEXT]);
    t.win.fire("pointerup", move(200, 100));
    t.run();
    assert.equal(t.across.length, 0);
    assert.equal(t.win.count(), 0);
  }
});

test("끄는 중 창 흐려짐·포커스가 문서 영역 밖·지금 상태 바뀜·도구 바뀜은 취소(읽지 않음)", () => {
  const a = setup("strike");
  a.host.fire("pointerdown", down(100, 100, { target: glyph }));
  a.win.fire("blur", {});
  a.win.fire("pointerup", move(1, 1));
  a.run();
  assert.equal(a.across.length, 0);
  assert.equal(a.log.cleared, 1);
  const b = setup("strike");
  b.host.fire("pointerdown", down(100, 100, { target: glyph }));
  const dialog = {};
  b.outside.add(dialog);
  b.win.fire("focusin", { target: dialog });
  b.win.fire("pointerup", move(1, 1));
  b.run();
  assert.equal(b.across.length, 0);
  const c = setup("strike");
  c.host.fire("pointerdown", down(100, 100, { target: glyph }));
  c.state.doc = { history: { present: {} } };
  c.notify();
  c.win.fire("pointerup", move(1, 1));
  c.run();
  assert.equal(c.across.length, 0);
  const d = setup("strike");
  d.host.fire("pointerdown", down(100, 100, { target: glyph }));
  d.state.tool = "select";
  d.notify();
  d.win.fire("pointerup", move(1, 1));
  d.run();
  assert.equal(d.across.length, 0);
  assert.equal(d.subs.size, 0);
  assert.deepEqual([a.said, b.said, c.said, d.said], [[], [], [], []]);
});

test("편집이 막혔으면 글 선택을 시작하지 않고(기본 동작을 막는다) 까닭을 알린다", () => {
  const t = setup("highlight", { blocked: "보기 전용 문서라 내용을 넣거나 고칠 수 없습니다" });
  const e = down(100, 100, { target: glyph });
  t.host.fire("pointerdown", e);
  assert.equal(e.defaultPrevented, true);
  assert.deepEqual(t.reports, ["보기 전용 문서라 내용을 넣거나 고칠 수 없습니다"]);
  assert.equal(t.win.count(), 0);
});

test("글자가 아닌 곳·선택 도구·다른 넣기 도구·오른쪽 단추·터치는 받지 않는다", () => {
  const t = setup("highlight");
  t.host.fire("pointerdown", down(100, 100, { target: blank }));
  t.host.fire("pointerdown", down(100, 100, { target: glyph, button: 2 }));
  t.host.fire("pointerdown", down(100, 100, { target: glyph, pointerType: "touch" }));
  t.host.fire("pointerdown", down(100, 100, { target: glyph, ctrlKey: true }));
  assert.equal(t.win.count(), 0);
  for (const tool of ["select", "rect", "note"]) {
    const s = setup(tool);
    s.host.fire("pointerdown", down(100, 100, { target: glyph }));
    assert.equal(s.win.count(), 0, tool);
  }
});

test("놓았을 때 선택이 접혔거나(누르기만) 표시할 글자가 없으면 넣지 않는다. 거절되면 까닭을 알린다", () => {
  const t = setup("highlight");
  t.setSelected(false);
  t.host.fire("pointerdown", down(100, 100, { target: glyph }));
  t.win.fire("pointerup", move(100, 100));
  t.run();
  assert.equal(t.across.length, 0);
  assert.deepEqual(t.log.collected, []);
  const e = setup("highlight", { empty: true });
  e.host.fire("pointerdown", down(100, 100, { target: glyph }));
  e.win.fire("pointerup", move(200, 100));
  e.run();
  assert.equal(e.across.length, 0);
  assert.equal(e.log.cleared, 1, "공백만 고른 선택도 지운다");
  const r = setup("highlight", { reject: true });
  r.host.fire("pointerdown", down(100, 100, { target: glyph }));
  r.win.fire("pointerup", move(200, 100));
  r.run();
  assert.deepEqual(r.reports, ["넣지 못했습니다: 형광펜. 이 쪽에 넣을 수 없는 값입니다"]);
});

test("뗀 뒤에는 아무 듣기도 남지 않는다", () => {
  const t = setup("highlight");
  t.host.fire("pointerdown", down(100, 100, { target: glyph }));
  t.off();
  assert.equal(t.win.count(), 0);
  assert.equal(t.host.count(), 0);
  assert.equal(t.log.cleared, 1, "끄는 중 떼면 취소");
});

test("글자 위에서 3px 미만으로 끌면(브라우저가 글자 하나를 골랐어도) 넣지 않고 그 선택을 지운다 — 영역 끌기와 같은 문턱", () => {
  const t = setup("highlight");
  t.host.fire("pointerdown", down(100, 100, { target: glyph }));
  t.win.fire("pointerup", move(102, 101));
  t.run();
  assert.deepEqual(t.log.collected, []);
  assert.equal(t.across.length, 0);
  assert.equal(t.log.cleared, 1);
});

test("놓은 뒤 선택이 굳기 전(다음 차례)에 지금 상태나 도구가 바뀌면 넣지 않는다(검토 Minor 8 — 변이 M10)", () => {
  for (const change of ["state", "tool"] as const) {
    const t = setup("strike");
    t.host.fire("pointerdown", down(100, 100, { target: glyph }));
    t.win.fire("pointerup", move(200, 100));
    if (change === "tool") t.state.tool = "select";
    else t.state.doc = { history: { present: { objects: {}, order: ["p"] } } };
    t.run();
    assert.equal(t.across.length, 0, change);
    assert.deepEqual(t.log.collected, [], change);
  }
});
