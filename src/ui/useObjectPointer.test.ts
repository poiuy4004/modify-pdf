import { test } from "node:test";
import assert from "node:assert/strict";
import type { GestureCtx, Gesture } from "./object-gesture.ts";
import { listen, watchGesture, type PointerWindow, type Run } from "./useObjectPointer.ts";

/** 건 듣기를 세는 가짜 대상 */
function fakeTarget() {
  const on = new Map<string, Set<EventListener>>();
  return {
    on,
    count: () => [...on.values()].reduce((n, s) => n + s.size, 0),
    addEventListener(t: string, f: EventListener) {
      if (!on.has(t)) on.set(t, new Set());
      on.get(t)!.add(f);
    },
    removeEventListener(t: string, f: EventListener) {
      on.get(t)?.delete(f);
    },
    fire(t: string, e: unknown) {
      for (const f of [...(on.get(t) ?? [])]) f(e as Event);
    },
  };
}

function setup() {
  const win = fakeTarget();
  const pane = Object.assign(fakeTarget(), { inside: new Set<unknown>(), contains(n: unknown) { return this.inside.has(n); } });
  const flags = { inert: false };
  const host = Object.assign(fakeTarget(), {
    closest: (sel: string) => (sel === "[inert]" ? (flags.inert ? {} : null) : pane),
    hasPointerCapture: () => false,
    releasePointerCapture: () => {},
  });
  const subs = new Set<() => void>();
  const state = { doc: { history: { present: {} } } };
  const said: string[] = [];
  const block = { reason: null as string | null };
  const ctx = {
    page: "p",
    host: {
      store: { subscribe: (f: () => void) => (subs.add(f), () => subs.delete(f)), getState: () => state },
      interim: { set: () => {} },
      status: (t: string) => void said.push(t),
      objects: { blockReason: () => block.reason },
    },
  } as unknown as GestureCtx;
  const run: Run = { ctx: () => ctx, gesture: null, frame: null, auto: null, setView: () => {}, onFocus: () => {}, win: win as unknown as PointerWindow, unwatch: null };
  return { win, pane, host, subs, run, state, said, block, flags };
}

test("쪽 층은 창·문서 영역·상태에 늘 듣기를 걸지 않는다 — 쪽 수천 개 문서에서 쌓이지 않게(쪽 요소의 포인터 듣기만)", () => {
  const { win, pane, host, subs, run } = setup();
  const off = listen(run, host as unknown as HTMLElement);
  assert.equal(win.count(), 0);
  assert.equal(pane.count(), 0);
  assert.equal(subs.size, 0);
  assert.ok(host.count() > 0);
  off();
  assert.equal(host.count(), 0);
});

test("조작 중에만: Esc(가로채기)·창 흐려짐·문서 영역 스크롤·상태 구독을 걸고, 끝나면 모두 뗀다", () => {
  const { win, pane, subs, host, run } = setup();
  const unwatch = watchGesture(run, host as unknown as HTMLElement);
  assert.deepEqual([...win.on.keys()].sort(), ["blur", "focusin", "keydown"]);
  assert.equal(win.count(), 3);
  assert.equal(pane.count(), 1);
  assert.equal(subs.size, 1);
  unwatch();
  assert.equal(win.count(), 0);
  assert.equal(pane.count(), 0);
  assert.equal(subs.size, 0);
});

test("끄는 중 Esc 는 조작을 취소하고 조작 중 듣기를 모두 뗀다", () => {
  const { win, pane, subs, host, run } = setup();
  run.gesture = { pointerId: 1, started: false, drag: null } as unknown as Gesture;
  run.unwatch = watchGesture(run, host as unknown as HTMLElement);
  let stopped = false;
  win.fire("keydown", { key: "Escape", preventDefault() {}, stopPropagation() { stopped = true; } });
  assert.equal(run.gesture, null);
  assert.equal(stopped, true);
  assert.equal(win.count() + pane.count() + subs.size, 0);
});

test("끄는 중 지금 상태가 바뀌면(실행 취소 단축키 등) 취소하고 듣기를 뗀다", () => {
  const { win, subs, host, run, state } = setup();
  run.gesture = { pointerId: 1, started: false, drag: null, base: state.doc.history.present } as unknown as Gesture;
  run.unwatch = watchGesture(run, host as unknown as HTMLElement);
  state.doc.history.present = { changed: true };
  for (const f of [...subs]) f();
  assert.equal(run.gesture, null);
  assert.equal(win.count() + subs.size, 0);
});

test("끄는 중 편집이 막히면(끼워 넣기 시작 등) 취소한다 — 지금 상태가 그대로여도(검토 6번)", () => {
  const { win, subs, host, run, state, block } = setup();
  run.gesture = { pointerId: 1, started: false, drag: null, base: state.doc.history.present } as unknown as Gesture;
  run.unwatch = watchGesture(run, host as unknown as HTMLElement);
  for (const f of [...subs]) f();
  assert.notEqual(run.gesture, null, "막히지 않았으면 그대로");
  block.reason = "PDF 를 끼워 넣는 동안에는 내용을 넣거나 고칠 수 없습니다";
  for (const f of [...subs]) f();
  assert.equal(run.gesture, null);
  assert.equal(win.count() + subs.size, 0);
});

test("끄는 중 포커스가 문서 영역 밖으로 가면(다른 파일 열기 확인 창 등) 취소한다, 안에서 옮기면 그대로(검토 6번)", () => {
  const { win, pane, host, run, state } = setup();
  const inside = {}, dialogButton = {};
  pane.inside.add(inside);
  run.gesture = { pointerId: 1, started: false, drag: null, base: state.doc.history.present } as unknown as Gesture;
  run.unwatch = watchGesture(run, host as unknown as HTMLElement);
  win.fire("focusin", { target: inside });
  assert.notEqual(run.gesture, null);
  win.fire("focusin", { target: dialogButton });
  assert.equal(run.gesture, null);
});

test("놓을 때 쪽이 inert(대화 상자 아래)면 넣지 않고 취소한다(검토 6번)", () => {
  const { host, run, state, flags } = setup();
  const g = globalThis as { requestAnimationFrame?: unknown; cancelAnimationFrame?: unknown };
  const saved = [g.requestAnimationFrame, g.cancelAnimationFrame];
  g.requestAnimationFrame = () => 1;
  g.cancelAnimationFrame = () => {};
  let changed = false;
  const h = (run.ctx() as unknown as { host: Record<string, unknown> }).host;
  h.objects = { blockReason: () => null, change: () => ((changed = true), true) };
  const off = listen(run, host as unknown as HTMLElement);
  run.gesture = { pointerId: 1, started: true, drag: { kind: "move", ids: [] }, base: state.doc.history.present, lastClient: { x: 0, y: 0 } } as unknown as Gesture;
  flags.inert = true;
  try {
    host.fire("pointerup", { pointerId: 1, clientX: 0, clientY: 0, shiftKey: false });
    assert.equal(run.gesture, null);
    assert.equal(changed, false);
  } finally {
    off();
    [g.requestAnimationFrame, g.cancelAnimationFrame] = saved;
  }
});

const keyEvent = (key: string, mods: object = {}) => {
  const e = { key, code: "", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, prevented: false, stopped: false, ...mods,
    preventDefault() { e.prevented = true; }, stopPropagation() { e.stopped = true; } };
  return e;
};

test("끄는 중 ⌘Z·⇧⌘Z·Ctrl+Y 는 끌기만 취소하고 전역 단축키로 넘기지 않는다 — 앞 편집을 되돌리지 않는다(검토 I1)", () => {
  for (const mods of [{ key: "z", metaKey: true }, { key: "Z", metaKey: true, shiftKey: true }, { key: "y", ctrlKey: true }]) {
    const { win, host, run } = setup();
    run.gesture = { pointerId: 1, started: false, drag: null } as unknown as Gesture;
    run.unwatch = watchGesture(run, host as unknown as HTMLElement);
    const e = keyEvent(mods.key, mods);
    win.fire("keydown", e);
    assert.equal(run.gesture, null);
    assert.deepEqual([e.prevented, e.stopped], [true, true]);
  }
});

test("끄는 중 다른 단축키(⌘+ 확대)는 그대로 넘긴다", () => {
  const { win, host, run } = setup();
  run.gesture = { pointerId: 1, started: false, drag: null } as unknown as Gesture;
  run.unwatch = watchGesture(run, host as unknown as HTMLElement);
  const e = keyEvent("=", { metaKey: true });
  win.fire("keydown", e);
  assert.notEqual(run.gesture, null);
  assert.equal(e.stopped, false);
});

test("끈 뒤 Esc 로 취소하면 동작 종류에 맞게 한 번 읽는다(검토 Minor 2), 창 흐려짐은 읽지 않는다", () => {
  const a = setup();
  a.run.gesture = { pointerId: 1, started: true, drag: { kind: "resize", id: "x", handle: "e" }, base: {} } as unknown as Gesture;
  a.run.unwatch = watchGesture(a.run, a.host as unknown as HTMLElement);
  a.win.fire("keydown", keyEvent("Escape"));
  assert.deepEqual(a.said, ["크기 바꾸기를 취소했습니다"]);
  const b = setup();
  b.run.gesture = { pointerId: 1, started: true, drag: { kind: "move", ids: ["x"] }, base: {} } as unknown as Gesture;
  b.run.unwatch = watchGesture(b.run, b.host as unknown as HTMLElement);
  b.win.fire("blur", {});
  assert.equal(b.run.gesture, null);
  assert.deepEqual(b.said, []);
});

test("칠한 글자 위 누르기(조정자 판정): 글자 표시 + 글자(span) + Shift 없음일 때만 — 3px 안에서 놓으면 그 표시를 고르고 접힌 선택을 걷는다", async () => {
  const { pressesMarkText } = await import("./object-gesture.ts");
  const { settleMarkPress } = await import("./useObjectPointer.ts");
  assert.equal(pressesMarkText("mark", true, false), true);
  assert.equal(pressesMarkText("mark", false, false), false, "글자가 아닌 곳(영역 칠하기)은 개체 누르기 그대로");
  assert.equal(pressesMarkText("mark", true, true), false, "Shift 는 고름 더하기·빼기 그대로");
  assert.equal(pressesMarkText("shape", true, false), false);
  const s = setup();
  const picks: unknown[] = [], focus: unknown[] = [];
  let cleared = 0;
  (s.run.ctx() as unknown as { selected: string[] }).selected = [];
  Object.assign((s.run.ctx() as unknown as { host: { objects: object } }).host.objects, { select: (p: unknown, ids: unknown) => void picks.push([p, ids]) });
  s.run.onFocus = (id) => void focus.push(id);
  s.run.clearSelection = () => void cleared++;
  s.run.markPress = { id: "m1", pointerId: 1, start: { x: 10, y: 10 } };
  settleMarkPress(s.run, { pointerId: 1, clientX: 12, clientY: 11 });
  assert.deepEqual(picks, [["p", ["m1"]]]);
  assert.deepEqual(focus, ["m1"]);
  assert.equal(cleared, 1);
  assert.equal(s.run.markPress, null);
});

test("칠한 글자 위에서 3px 를 넘겨 끌면 브라우저 글 선택에 맡긴다 — 표시를 고르지 않고 선택도 걷지 않는다(고른 개체는 푼다)", async () => {
  const { settleMarkPress } = await import("./useObjectPointer.ts");
  const s = setup();
  const picks: unknown[] = [];
  let cleared = 0;
  (s.run.ctx() as unknown as { selected: string[] }).selected = ["other"];
  Object.assign((s.run.ctx() as unknown as { host: { objects: object } }).host.objects, { select: (p: unknown, ids: unknown) => void picks.push([p, ids]) });
  s.run.clearSelection = () => void cleared++;
  s.run.markPress = { id: "m1", pointerId: 1, start: { x: 10, y: 10 } };
  settleMarkPress(s.run, { pointerId: 2, clientX: 10, clientY: 10 });
  assert.equal(picks.length, 0, "다른 포인터는 무시");
  settleMarkPress(s.run, { pointerId: 1, clientX: 40, clientY: 10 });
  assert.deepEqual(picks, [[null, []]]);
  assert.equal(cleared, 0);
});

test("칠한 글자 누르기는 쪽 요소의 pointerup 에서 정하고, inert(대화 상자 아래)·pointercancel 이면 고르지 않는다", () => {
  const s = setup();
  const picks: unknown[] = [];
  (s.run.ctx() as unknown as { selected: string[] }).selected = [];
  Object.assign((s.run.ctx() as unknown as { host: { objects: object } }).host.objects, { select: (p: unknown, ids: unknown) => void picks.push([p, ids]) });
  s.run.clearSelection = () => {};
  listen(s.run, s.host as unknown as HTMLElement);
  s.run.markPress = { id: "m1", pointerId: 1, start: { x: 0, y: 0 } };
  s.host.fire("pointercancel", { pointerId: 1 });
  s.host.fire("pointerup", { pointerId: 1, clientX: 0, clientY: 0 });
  assert.equal(picks.length, 0);
  s.flags.inert = true;
  s.run.markPress = { id: "m1", pointerId: 1, start: { x: 0, y: 0 } };
  s.host.fire("pointerup", { pointerId: 1, clientX: 0, clientY: 0 });
  assert.equal(picks.length, 0);
  s.flags.inert = false;
  s.run.markPress = { id: "m1", pointerId: 1, start: { x: 0, y: 0 } };
  s.host.fire("pointerup", { pointerId: 1, clientX: 1, clientY: 1 });
  assert.deepEqual(picks, [["p", ["m1"]]]);
});
