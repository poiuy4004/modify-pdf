import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry, Point } from "../core/coords.ts";
import { layerToPage } from "../core/object-layer-geometry.ts";
import type { InkObject, PageObject, ShapeObject } from "../core/objects.ts";
import { createDraftStore } from "./draft-store.ts";
import type { GestureCtx } from "./object-gesture.ts";
import { resetToolDefaults } from "./tool-defaults.ts";
import { listenTools, type ToolEnv, type ToolHandler } from "./tool-pointer.ts";
import { inkTool } from "./ink-tool.ts";
import { shapeTool } from "./shape-tool.ts";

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

const GEO: PageGeometry = { box: [0, 0, 600, 800], rotation: 0, userUnit: 1 };

function setup(tool: string, opts: { blocked?: string } = {}) {
  resetToolDefaults();
  const win = fakeTarget();
  const outside = new Set<unknown>(), flags = { inert: false };
  const pane = Object.assign(fakeTarget(), {
    contains: (n: unknown) => !outside.has(n), focus: () => {}, scrollTop: 0, getBoundingClientRect: () => ({ left: -1e6, right: 1e6, top: -1e6, bottom: 1e6 }),
  });
  let captured = false;
  const host = Object.assign(fakeTarget(), {
    closest: (sel: string) => (sel === "[inert]" ? (flags.inert ? {} : null) : pane),
    setPointerCapture: () => void (captured = true),
    hasPointerCapture: () => captured,
    releasePointerCapture: () => void (captured = false),
  });
  const subs = new Set<() => void>();
  const state = { tool, doc: { history: { present: {} as object } } };
  const added: { page: string; obj: PageObject }[] = [];
  const selects: unknown[] = [];
  const reports: string[] = [];
  const said: string[] = [];
  const draft = createDraftStore();
  const notify = () => subs.forEach((f) => f());
  const objects = {
    blockReason: () => opts.blocked ?? null,
    add: (page: string, obj: PageObject) => {
      added.push({ page, obj });
      state.doc = { history: { present: {} } }; // commit = 새 상태
      notify();
      return `obj-${added.length}`;
    },
    select: (page: unknown, ids: unknown) => void selects.push([page, ids]),
  };
  const ctx = {
    page: "p", geometry: GEO, scale: 1, items: [], selected: [],
    layer: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    host: { store: { subscribe: (f: () => void) => (subs.add(f), () => subs.delete(f)), getState: () => state }, objects, draft, report: (t: string) => void reports.push(t), status: (t: string) => void said.push(t) },
  } as unknown as GestureCtx;
  const frames: ((now: number) => void)[] = [];
  const env: ToolEnv = {
    win: win as unknown as ToolEnv["win"],
    raf: (f) => frames.push(f),
    caf: (id) => void (frames[id - 1] = () => {}),
    activeElement: () => null,
    clearSelection: () => {},
  };
  const flush = () => {
    while (frames.length > 0) frames.shift()!(0);
  };
  return { win, pane, host, subs, state, added, selects, reports, said, draft, ctx, env, flush, notify, outside, flags };
}

const target = { closest: () => null };
const down = (x: number, y: number, extra: object = {}) => ({ button: 0, pointerType: "mouse", pointerId: 1, clientX: x, clientY: y, shiftKey: false, target, preventDefault() {}, ...extra });
const move = (x: number, y: number, extra: object = {}) => ({ pointerId: 1, clientX: x, clientY: y, shiftKey: false, ...extra });
const page = (x: number, y: number): Point => layerToPage(GEO, 1, { x, y });

const HANDLERS: readonly ToolHandler[] = [shapeTool, inkTool];

test("사각형: 끄는 동안 덧그리기에 보이고, 놓으면 add 한 번 — 그 개체는 마지막 덧그리기와 같다", () => {
  const t = setup("rect");
  const off = listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointermove", move(200, 160));
  t.flush();
  const shown = t.draft.get("p") as ShapeObject;
  assert.equal(shown.kind, "shape");
  t.host.fire("pointerup", move(200, 160));
  assert.equal(t.added.length, 1);
  assert.deepEqual(t.added[0]!.obj, shown, "그리는 중 = 놓은 뒤");
  assert.equal(t.draft.get("p"), null);
  const a = page(100, 100), b = page(200, 160);
  assert.ok(Math.abs(shown.frame.w - Math.abs(b.x - a.x)) < 1e-9);
  assert.equal(t.win.count(), 0, "조작이 끝나면 창 듣기를 뗀다");
  off();
});

test("문턱보다 작게 끌면(클릭) 누른 곳을 가운데로 100×60pt", () => {
  const t = setup("ellipse");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointermove", move(101, 101));
  t.flush();
  assert.equal(t.draft.get("p"), null, "문턱 전에는 덧그리지 않는다");
  t.host.fire("pointerup", move(101, 101));
  const o = t.added[0]!.obj as ShapeObject;
  assert.deepEqual([o.shape, o.frame.w, o.frame.h], ["ellipse", 100, 60]);
  const at = page(100, 100);
  assert.deepEqual([o.frame.cx, o.frame.cy], [at.x, at.y]);
});

test("Esc 는 아무것도 넣지 않고 덧그리기를 걷는다(가로채기 단계에서 막는다)", () => {
  const t = setup("line");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointermove", move(200, 100));
  t.flush();
  assert.notEqual(t.draft.get("p"), null);
  let stopped = false;
  t.win.fire("keydown", { type: "keydown", key: "Escape", preventDefault() {}, stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  assert.equal(t.draft.get("p"), null);
  t.host.fire("pointerup", move(200, 100));
  assert.equal(t.added.length, 0);
});

test("그리는 중 포커스가 문서 영역 밖으로 가면(대화 상자) 취소, 놓을 때 쪽이 inert 면 넣지 않는다(과제 12 수정 1회차 — 검토 6번)", () => {
  const t = setup("rect");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointermove", move(200, 160));
  t.flush();
  const dialogButton = {};
  t.outside.add(dialogButton);
  t.win.fire("focusin", { target: {} });
  assert.notEqual(t.draft.get("p"), null, "문서 영역 안의 포커스는 그대로");
  t.win.fire("focusin", { target: dialogButton });
  assert.equal(t.draft.get("p"), null);
  t.host.fire("pointerup", move(200, 160));
  assert.equal(t.added.length, 0);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointermove", move(200, 160));
  t.flush();
  t.flags.inert = true;
  t.host.fire("pointerup", move(200, 160));
  assert.equal(t.added.length, 0);
  assert.equal(t.draft.get("p"), null);
});

test("끄는 중 지금 상태가 바뀌면(실행 취소 등) 취소, 도구가 바뀌어도 취소", () => {
  const t = setup("rect");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.state.doc = { history: { present: {} } };
  t.notify();
  t.host.fire("pointerup", move(200, 160));
  assert.equal(t.added.length, 0);
  t.host.fire("pointerdown", down(100, 100));
  t.state.tool = "select";
  t.notify();
  t.host.fire("pointerup", move(200, 160));
  assert.equal(t.added.length, 0);
  assert.equal(t.subs.size, 0);
});

test("편집이 막혔으면 조용히 지나가지 않고 까닭을 알린다", () => {
  const t = setup("rect", { blocked: "보기 전용 문서라 내용을 넣거나 고칠 수 없습니다" });
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointerup", move(200, 160));
  assert.deepEqual(t.reports, ["보기 전용 문서라 내용을 넣거나 고칠 수 없습니다"]);
  assert.equal(t.added.length, 0);
});

test("선택 도구·터치·오른쪽 단추·입력 요소 위 누르기는 받지 않는다", () => {
  const t = setup("select");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointerup", move(200, 160));
  t.state.tool = "rect";
  t.host.fire("pointerdown", down(100, 100, { pointerType: "touch" }));
  t.host.fire("pointerdown", down(100, 100, { button: 2 }));
  t.host.fire("pointerdown", down(100, 100, { target: { closest: () => ({}) } }));
  t.host.fire("pointerup", move(200, 160));
  assert.equal(t.added.length, 0);
});

test("그리기: 합친 이동(getCoalescedEvents)의 점을 모두 쓰고, 놓으면 한 획 = 개체 하나, 넣은 획은 고르지 않는다", () => {
  const t = setup("draw");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  t.host.fire("pointerdown", down(100, 100));
  assert.equal((t.draft.get("p") as InkObject).kind, "ink", "누르자마자 점이 보인다");
  const coalesced = [{ clientX: 120, clientY: 140 }, { clientX: 160, clientY: 100 }, { clientX: 200, clientY: 140 }];
  t.host.fire("pointermove", move(200, 140, { getCoalescedEvents: () => coalesced }));
  t.flush();
  const shown = t.draft.get("p") as InkObject;
  assert.equal(shown.strokes[0]!.length, 8, "꺾인 점 넷(누른 곳 + 합친 셋)");
  t.host.fire("pointerup", move(200, 140));
  assert.equal(t.added.length, 1);
  assert.deepEqual(t.added[0]!.obj, shown);
  assert.deepEqual(t.selects, [[null, []]]);
  assert.equal(t.draft.get("p"), null);
});

test("그리기: 누르고 바로 떼면 둥근 점 하나", () => {
  const t = setup("draw");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  t.host.fire("pointerdown", down(50, 50));
  t.host.fire("pointerup", move(50, 50));
  const o = t.added[0]!.obj as InkObject;
  assert.equal(o.strokes.length, 1);
  assert.ok(o.strokes[0]!.length >= 2);
});

test("처리기가 move 안에서 스스로 넣은 commit 은 취소로 읽지 않는다(긴 획 나누기)", () => {
  const t = setup("draw");
  let finished = 0, cancelled = 0;
  const committing: ToolHandler = {
    tools: new Set(["draw"]),
    begin: (ctx) => ({
      move: () => void ctx.host.objects.add("p", { kind: "note", at: { x: 1, y: 1 }, text: "", color: "#000000" }),
      finish: () => void finished++,
      cancel: () => void cancelled++,
    }),
  };
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, [committing], t.env);
  t.host.fire("pointerdown", down(10, 10));
  t.host.fire("pointermove", move(40, 40));
  t.flush();
  t.host.fire("pointerup", move(40, 40));
  assert.deepEqual([finished, cancelled], [1, 0]);
});

test("쪽 밖으로 끌어 나가면 쪽 안으로 죈다", () => {
  const t = setup("line");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointerup", move(-500, -500));
  const o = t.added[0]!.obj as { to: Point };
  assert.deepEqual(o.to, { x: 0, y: 800 }, "왼쪽 위 모서리");
});

test("그리는 중 ⌘Z 는 그리기만 취소(넣지 않음·앞 편집 그대로 — 전역 단축키로 넘기지 않음), 한 번 읽는다(검토 I1·Minor 2)", () => {
  const t = setup("rect");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointermove", move(200, 160));
  t.flush();
  let stopped = false;
  t.win.fire("keydown", { type: "keydown", key: "z", code: "KeyZ", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, preventDefault() {}, stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  assert.equal(t.draft.get("p"), null);
  assert.deepEqual(t.said, ["그리기를 취소했습니다"]);
  t.host.fire("pointerup", move(200, 160));
  assert.equal(t.added.length, 0);
});

test("Shift 선: 쪽 밖으로 끌어도 죄지 않은 포인터로 15° 를 맞춘 뒤 그 방향 그대로 쪽 안으로 줄인다(과제 13 검토 I1)", () => {
  const t = setup("line");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  // 오른쪽 가장자리 10pt 안에서 눌러 화면 오른쪽 바깥으로 약 4° 위로 끈다 — 죈 점으로 맞추면 45° 에 붙었다
  t.host.fire("pointerdown", down(590, 400, { shiftKey: true }));
  t.host.fire("pointermove", move(690, 393, { shiftKey: true }));
  t.flush();
  t.host.fire("pointerup", move(690, 393, { shiftKey: true }));
  const o = t.added[0]!.obj as { from: Point; to: Point };
  assert.ok(Math.abs(o.to.y - o.from.y) < 1e-9, `수평이어야 한다: ${JSON.stringify(o)}`);
  assert.ok(Math.abs(o.to.x - 600) < 1e-9, "끝은 쪽 경계");
});

test("Shift 정사각형: 쪽 가장자리에서 쪽 밖으로 끌어도 끈 방향을 지킨다(죈 점으로 방향을 읽지 않는다 — 검토 I1)", () => {
  const t = setup("rect");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  // 왼쪽 가장자리(x=0)에서 눌러 왼쪽 아래 바깥으로 — 죈 점은 x 변화가 0 이라 오른쪽으로 30pt 정사각형이 생겼다
  t.host.fire("pointerdown", down(0, 100, { shiftKey: true }));
  t.host.fire("pointermove", move(-50, 130, { shiftKey: true }));
  t.flush();
  t.host.fire("pointerup", move(-50, 130, { shiftKey: true }));
  const o = t.added[0]!.obj as ShapeObject;
  assert.ok(o.frame.w <= 4 + 1e-9, `왼쪽엔 자리가 없으니 최소 크기: ${JSON.stringify(o.frame)}`);
});

test("ToolSession.move 는 죈 점과 함께 죄지 않은 점(raw)을 같은 차례로 받는다", () => {
  const t = setup("draw");
  const seen: { pts: Point[]; raw: Point[] }[] = [];
  const spy: ToolHandler = {
    tools: new Set(["draw"]),
    begin: () => ({ move: (pts, _s, _p, raw) => void seen.push({ pts: [...pts], raw: [...raw] }), finish: () => {}, cancel: () => {} }),
  };
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, [spy], t.env);
  t.host.fire("pointerdown", down(10, 10));
  t.host.fire("pointermove", move(-30, 40));
  t.flush();
  assert.deepEqual(seen[0]!.raw, [page(-30, 40)]);
  assert.deepEqual(seen[0]!.pts, [{ x: 0, y: page(-30, 40).y }]);
});

test("Ctrl+클릭(macOS 보조 클릭)·가운데·오른쪽 단추는 도구가 시작으로 받지 않는다(검토 Minor 2)", () => {
  const t = setup("rect");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, HANDLERS, t.env);
  for (const extra of [{ ctrlKey: true }, { button: 1 }, { button: 2 }]) {
    t.host.fire("pointerdown", down(100, 100, extra));
    t.host.fire("pointerup", move(100, 100));
  }
  assert.equal(t.added.length, 0);
  t.host.fire("pointerdown", down(100, 100, { metaKey: true }));
  t.host.fire("pointerup", move(100, 100));
  assert.equal(t.added.length, 1, "⌘ 는 막지 않는다");
});
