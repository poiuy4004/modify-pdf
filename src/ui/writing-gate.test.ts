// 과제 15 수정 1회차 I1: 텍스트 상자를 쓰는 중의 머리 단추·키(writing-gate.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { afterWriting, installWritingGate, writingEditStatus, WRITING_HISTORY_REASON } from "./writing-gate.ts";
import type { EditStatus } from "./edit-actions.ts";

type Listener = (e: never) => void;

function fakeWindow() {
  const on = new Map<string, Listener>();
  return {
    on,
    addEventListener: (t: string, l: Listener) => void on.set(t, l),
    removeEventListener: (t: string) => void on.delete(t),
  };
}

/** closest 만 흉내 낸 요소: sel 에 맞는 조상 이름표 목록(가장 가까운 것부터) */
function el(tags: Record<string, boolean>, onClick?: () => void) {
  const node = {
    isConnected: true,
    clicks: 0,
    closest: (sel: string) => (sel.split(",").some((s) => tags[s.trim()] === true) ? node : null),
    click() {
      node.clicks++;
      onClick?.();
    },
  };
  return node;
}

function fakeEvent(target: unknown, extra: Record<string, unknown> = {}) {
  const e = { target, prevented: false, stopped: false, preventDefault() { e.prevented = true; }, stopPropagation() { e.stopped = true; }, ...extra };
  return e;
}

function fakeSession() {
  let cur: { status: { kind: string } } | null = null;
  const ls = new Set<() => void>();
  return {
    get: () => cur,
    set(next: { status: { kind: string } } | null) {
      cur = next;
      for (const l of [...ls]) l();
    },
    subscribe(l: () => void) {
      ls.add(l);
      return () => void ls.delete(l);
    },
    listeners: () => ls.size,
  };
}

test("I1: 쓰는 중에 누른 머리 단추는 끝내기만 하고, 끝난(commit 된) 뒤에 그 단추를 다시 누른다 — 순서가 뒤집히지 않는다", () => {
  const win = fakeWindow(), session = fakeSession();
  const off = installWritingGate(win as never, session);
  session.set({ status: { kind: "editing" } });
  const rotate = el({ button: true });
  win.on.get("pointerdown")!(fakeEvent(rotate) as never);
  session.set({ status: { kind: "waiting" } }); // 바깥 누르기가 끝내기를 시작
  const click = fakeEvent(rotate);
  win.on.get("click")!(click as never);
  assert.equal(click.stopped, true, "끝내기 전에는 동작하지 않는다");
  assert.equal(rotate.clicks, 0);
  session.set(null); // commit 끝
  assert.equal(rotate.clicks, 1, "끝난 뒤 한 번 다시 누른다");
  assert.equal(session.listeners(), 0);
  off();
  assert.equal(win.on.size, 0);
});

test("I1: 실행 취소·다시 실행(막는 단추)은 다시 누르지 않는다. 파일 창 단추(통과)는 그대로 둔다. 쓰지 않을 때는 손대지 않는다", () => {
  const win = fakeWindow(), session = fakeSession();
  installWritingGate(win as never, session);
  session.set({ status: { kind: "editing" } });
  const undo = el({ button: true, "[data-writing-block]": true });
  const c1 = fakeEvent(undo);
  win.on.get("click")!(c1 as never);
  session.set(null);
  assert.deepEqual([c1.stopped, undo.clicks], [true, 0]);
  session.set({ status: { kind: "editing" } });
  const open = el({ button: true, "[data-writing-pass]": true });
  const c2 = fakeEvent(open);
  win.on.get("click")!(c2 as never);
  assert.equal(c2.stopped, false);
  session.set(null);
  const any = el({ button: true });
  const c3 = fakeEvent(any);
  win.on.get("click")!(c3 as never);
  assert.equal(c3.stopped, false, "쓰지 않으면 그대로");
});

test("I1: 입력 칸·속성 패널 안 단추는 손대지 않는다. 끝내기가 실패하면(글꼴) 다시 누르지 않는다", () => {
  const win = fakeWindow(), session = fakeSession();
  installWritingGate(win as never, session);
  session.set({ status: { kind: "editing" } });
  const panelBtn = el({ button: true, ".editor__props": true });
  const c1 = fakeEvent(panelBtn);
  win.on.get("click")!(c1 as never);
  assert.equal(c1.stopped, false);
  const del = el({ button: true });
  win.on.get("click")!(fakeEvent(del) as never);
  session.set({ status: { kind: "failed" } });
  session.set(null);
  assert.equal(del.clicks, 0, "실패로 끝난 끝내기 뒤에는 누르지 않는다");
});

test("I1: 끝내기를 기다리는 동안 입력 칸 밖의 키(쪽 썸네일 Delete 등)는 먹는다. 입력란·Tab 은 그대로", () => {
  const win = fakeWindow(), session = fakeSession();
  installWritingGate(win as never, session);
  session.set({ status: { kind: "waiting" } });
  const thumb = el({});
  const k1 = fakeEvent(thumb, { key: "Delete" });
  win.on.get("keydown")!(k1 as never);
  assert.equal(k1.stopped, true);
  const k2 = fakeEvent(thumb, { key: "Tab" });
  win.on.get("keydown")!(k2 as never);
  assert.equal(k2.stopped, false);
  const input = el({ textarea: true });
  const k3 = fakeEvent(input, { key: "z" });
  win.on.get("keydown")!(k3 as never);
  assert.equal(k3.stopped, false);
  session.set({ status: { kind: "editing" } });
  const k4 = fakeEvent(thumb, { key: "Delete" });
  win.on.get("keydown")!(k4 as never);
  assert.equal(k4.stopped, false, "쓰는 중(editing)의 바깥 키는 포커스 이탈로 이미 끝내기가 시작된 뒤에만 막는다");
});

test("I1: 쓰는 중이면 실행 취소·다시 실행이 막힌 이유를 단다(이미 다른 이유가 있으면 그것)", () => {
  const status: EditStatus = { canUndo: true, canRedo: true, locked: null, download: { busy: false } as never, extract: { busy: false } as never, exporting: null, downloadBlocked: null };
  assert.equal(writingEditStatus(status, true)!.locked, WRITING_HISTORY_REASON);
  assert.equal(writingEditStatus(status, false), status);
  assert.equal(writingEditStatus({ ...status, locked: "끼워 넣는 중" }, true)!.locked, "끼워 넣는 중");
  assert.equal(writingEditStatus(null, true), null);
});

test("I1: afterWriting — 쓰지 않으면 바로, 쓰는 중이면 끝내기를 시작하고 끝난 뒤 한 번(⌘S 처럼 입력란 안에서도 도는 단축키)", () => {
  const session = fakeSession();
  let ran = 0, finished = 0;
  afterWriting(session, () => void finished++, () => void ran++);
  assert.deepEqual([ran, finished], [1, 0]);
  session.set({ status: { kind: "editing" } });
  afterWriting(session, () => void (finished++, session.set({ status: { kind: "waiting" } })), () => void ran++);
  assert.deepEqual([ran, finished], [1, 1]);
  session.set(null);
  assert.equal(ran, 2);
  session.set({ status: { kind: "editing" } });
  afterWriting(session, () => session.set({ status: { kind: "failed" } }), () => void ran++);
  session.set(null);
  assert.equal(ran, 2, "끝내기가 실패하면 하지 않는다");
});

test("I1: 마우스로 누른 단추(detail 1)는 detail 을 살린 click 사건으로 다시 누른다 — 넣기 도구가 키보드로 넣기(detail 0)로 읽지 않게", () => {
  const g = globalThis as { MouseEvent?: unknown };
  const saved = g.MouseEvent;
  class FakeMouse {
    readonly type: string;
    readonly init: { detail: number };
    constructor(type: string, init: { detail: number }) {
      this.type = type;
      this.init = init;
    }
  }
  g.MouseEvent = FakeMouse;
  try {
    const win = fakeWindow(), session = fakeSession();
    installWritingGate(win as never, session);
    session.set({ status: { kind: "editing" } });
    const sent: FakeMouse[] = [];
    const rect = Object.assign(el({ button: true }), { dispatchEvent: (e: FakeMouse) => sent.push(e) > 0 });
    win.on.get("pointerdown")!(fakeEvent(rect) as never);
    win.on.get("click")!(fakeEvent(rect, { detail: 1 }) as never);
    session.set(null);
    assert.equal(rect.clicks, 0);
    assert.deepEqual(sent.map((e) => [e.type, e.init.detail]), [["click", 1]]);
    // 키보드로 누른 것(detail 0)은 click() 그대로
    session.set({ status: { kind: "editing" } });
    win.on.get("click")!(fakeEvent(rect, { detail: 0 }) as never);
    session.set(null);
    assert.equal(rect.clicks, 1);
  } finally {
    if (saved === undefined) delete g.MouseEvent;
    else g.MouseEvent = saved;
  }
});

test("M1: 받기 실패 상태에서 누른 머리 단추는 먹기만 하고, 나중에 쓰기를 그만둬도 다시 누르지 않는다", () => {
  const win = fakeWindow(), session = fakeSession();
  installWritingGate(win as never, session);
  session.set({ status: { kind: "failed" } });
  const rotate = el({ button: true });
  const click = fakeEvent(rotate, { detail: 0 });
  win.on.get("click")!(click as never);
  assert.equal(click.stopped, true);
  session.set(null); // 쓰기 그만두기
  assert.equal(rotate.clicks, 0);
});

test("과제 15 재검토 새 지적 1: 받기 실패로 미뤄 둔 동작(파일 열기·내려받기)을 버리면 까닭을 한 번 알린다. 이미 실패 상태면 다시 받지 않고 바로 알린다", () => {
  const session = fakeSession();
  const dropped: string[] = [];
  let ran = 0, finished = 0;
  session.set({ status: { kind: "editing" } });
  afterWriting(session, () => void (finished++, session.set({ status: { kind: "failed" } })), () => void ran++, () => void dropped.push("열기"));
  assert.deepEqual([ran, finished, dropped], [0, 1, ["열기"]]);
  session.set({ status: { kind: "failed" } });
  afterWriting(session, () => void finished++, () => void ran++, () => void dropped.push("내려받기"));
  assert.deepEqual([ran, finished, dropped], [0, 1, ["열기", "내려받기"]], "실패 상태에서는 끝내기(다시 받기)를 시작하지 않는다");
  session.set(null);
  assert.equal(ran, 0, "버린 것은 나중에도 돌지 않는다");
});

test("창에 놓은·붙여넣은 파일 열기(afterWritingOpen): 편집 화면이 건 문이 있으면 그 문으로(쓰는 중이면 끝낸 뒤), 없으면 바로", async () => {
  const { afterWritingOpen, registerOpenGate } = await import("./writing-gate.ts");
  const log: string[] = [];
  afterWritingOpen(() => void log.push("바로"));
  const session = fakeSession();
  session.set({ status: { kind: "editing" } });
  const off = registerOpenGate((run) => afterWriting(session, () => void (log.push("끝내기"), session.set(null)), run));
  afterWritingOpen(() => void log.push("열기"));
  assert.deepEqual(log, ["바로", "끝내기", "열기"]);
  off();
  session.set({ status: { kind: "editing" } });
  afterWritingOpen(() => void log.push("뗀 뒤 바로"));
  assert.deepEqual(log.at(-1), "뗀 뒤 바로");
});

test("4단계 A 과제 13: 줄 입력 칸(.line-editor) 안의 누르기·단추는 문이 건너뛴다", () => {
  const win = fakeWindow(), session = fakeSession();
  installWritingGate(win as never, session);
  session.set({ status: { kind: "failed" } });
  const retry = el({ button: true, ".line-editor": true });
  win.on.get("pointerdown")!(fakeEvent(retry) as never);
  const c = fakeEvent(retry);
  win.on.get("click")!(c as never);
  assert.equal(c.stopped, false, "[다시 시도]·[원래대로]는 그대로 돈다");
  session.set({ status: { kind: "waiting" } });
  const k = fakeEvent(el({ ".line-editor": true }), { key: "a" });
  win.on.get("keydown")!(k as never);
  assert.equal(k.stopped, false, "칸 안의 키는 칸이 다룬다");
});

test("과제 13 수정 1 I1: 세션이 끝났지만 끝내기가 아니었으면(endedOk 거짓 — 줄의 Esc·원래대로) 미뤄 둔 단추·동작은 돌지 않고 afterWriting 은 까닭을 알린다", () => {
  const win = fakeWindow(), base = fakeSession();
  let ok = false;
  const session = { ...base, endedOk: () => ok };
  installWritingGate(win as never, session);
  base.set({ status: { kind: "waiting" } });
  const rotate = el({ button: true });
  win.on.get("pointerdown")!(fakeEvent(rotate) as never);
  win.on.get("click")!(fakeEvent(rotate) as never);
  const dropped: string[] = [];
  let ran = 0;
  afterWriting(session, () => {}, () => void ran++, () => void dropped.push("내려받기"));
  base.set(null);
  assert.deepEqual([rotate.clicks, ran, dropped], [0, 0, ["내려받기"]]);
  ok = true;
  base.set({ status: { kind: "waiting" } });
  win.on.get("pointerdown")!(fakeEvent(rotate) as never);
  win.on.get("click")!(fakeEvent(rotate) as never);
  afterWriting(session, () => {}, () => void ran++, () => void dropped.push("x"));
  base.set(null);
  assert.deepEqual([rotate.clicks, ran, dropped.length], [1, 1, 1], "끝내기로 닫히면 그대로 돈다");
});

// 5단계 D 최종 검토 I1: 기다리던 쓰는 중이 끝나 held(문단 세션만 남음)로 넘어가면 끝난 것으로 친다
test("최종 검토 I1: 쓰는 중 → held 로 넘어가면 미뤄 둔 단추를 한 번 다시 누르고(뒤에 세션이 닫혀도 더 누르지 않는다), afterWriting 은 바로 버림을 알린다", () => {
  const win = fakeWindow(), session = fakeSession();
  installWritingGate(win as never, session);
  session.set({ status: { kind: "editing" } });
  const zoom = el({ button: true });
  win.on.get("pointerdown")!(fakeEvent(zoom) as never);
  session.set({ status: { kind: "waiting" } });
  win.on.get("click")!(fakeEvent(zoom) as never);
  assert.equal(zoom.clicks, 0);
  session.set({ status: { kind: "held" } });
  assert.equal(zoom.clicks, 1);
  session.set(null);
  assert.equal(zoom.clicks, 1);
  assert.equal(session.listeners(), 0, "기다림이 풀렸다");

  const log: string[] = [];
  session.set({ status: { kind: "editing" } });
  afterWriting(session, () => session.set({ status: { kind: "waiting" } }), () => void log.push("run"), () => void log.push("dropped"));
  session.set({ status: { kind: "held" } });
  assert.deepEqual(log, ["dropped"], "held 에서 시작한 afterWriting 과 같은 결과");
  session.set(null);
  assert.deepEqual(log, ["dropped"]);
  assert.equal(session.listeners(), 0);
});
