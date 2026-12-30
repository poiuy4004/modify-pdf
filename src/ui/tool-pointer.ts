// 넣기 도구의 포인터 처리 틀(3단계 과제 13 — 과제 15·16 도 도구 처리기를 더해 쓴다). 선택 도구의 조작(useObjectPointer.ts)은 넣기 도구가
// 켜진 동안 손을 떼므로(onDown 의 tool !== "select"), 같은 쪽 요소에서 이 틀이 도구 처리기(ToolHandler)에 넘긴다.
//  - 누르기(마우스·펜, 왼쪽 단추만 — 터치는 받지 않는다): 쪽 요소의 기본 동작(글자 고르기·포커스 옮김)을 막고 포인터를 잡는다.
//    편집이 막혔으면(보기 전용·끼워 넣는 중) 아무 일 없이 지나가지 않고 그 까닭을 화면에 알린다(host.report).
//    문서 영역에 포커스가 없으면 문서 영역으로 옮긴다(넣은 개체로 포커스가 따라가게 — ObjectElements 의 useFollowSelection).
//  - 움직임: 펜·빠른 마우스가 합친 이동(getCoalescedEvents — 지원하면)의 점을 모두 쪽 공간으로 바꿔 쪽 안으로 죄고, 한 프레임
//    (requestAnimationFrame)에 한 번 처리기에 넘긴다. 죄기 전의 점(raw)도 같은 차례로 넘긴다 — Shift 맞춤(15°·정비율)은 죄기 전 점으로
//    방향을 정한 뒤 처리기가 쪽 안으로 줄인다(죈 점은 방향이 이미 바뀐 점이다 — 과제 13 검토 I1). 압력은 읽지 않는다.
//    문턱(DRAG_THRESHOLD_PX)을 한 번 넘으면 passed.
//  - 왼쪽 단추만, 마우스·펜만 받는다. Ctrl+클릭(macOS 의 보조 클릭 — 문맥 메뉴 뜻)은 받지 않는다.
//  - 끝 띠에서는 문서 영역을 저절로 스크롤하고(AutoScroll), 스크롤되면 마지막 포인터 자리를 다시 넘긴다.
//  - 끄는 중 Shift 를 누르거나 떼면 포인터가 멈춰 있어도 다시 계산한다.
//  - 놓기 = finish(넣기), 취소(Esc·실행 취소·다시 실행 — 가로채기 단계, 창 흐려짐, pointercancel, 포인터 잡힘을 잃음, 끄는 중 지금 상태나 도구가 바뀜) = cancel.
import { useEffect, type RefObject } from "react";
import type { ToolId } from "../app/app-store.ts";
import { pageSpaceSize, type Point } from "../core/coords.ts";
import type { DocState } from "../core/doc-state.ts";
import { passedThreshold } from "../core/object-drag.ts";
import { clampToPage } from "../core/shape-draw.ts";
import { AutoScroll } from "./drag-autoscroll.ts";
import { DRAW_CANCEL_TEXT, GESTURE_SKIP, cancelsGesture } from "./gesture-keys.ts";
import { clientToPage, type GestureCtx } from "./object-gesture.ts";

/** 처리기가 한 번의 누르기 동안 쥐는 것 */
export interface ToolSession {
  /**
   * 새 점들(쪽 공간, 쪽 안으로 죈 것, 오래된 것부터). shift: 지금 Shift. passed: 문턱을 넘었는가(한 번 넘으면 계속 true).
   * raw: 같은 점들을 죄기 전(쪽 밖일 수 있다) — 방향을 맞추는 처리기(Shift 15°·정비율)가 쓴다
   */
  move(points: readonly Point[], shift: boolean, passed: boolean, raw: readonly Point[]): void;
  /** 놓았다 — 넣는다 */
  finish(shift: boolean, passed: boolean): void;
  /** 취소 — 아무것도 넣지 않고 끄는 모습을 걷는다 */
  cancel(): void;
}

/** 도구 하나(또는 여럿)의 처리기 */
export interface ToolHandler {
  readonly tools: ReadonlySet<ToolId>;
  /** at: 누른 곳(쪽 공간, 쪽 안으로 죈 것) */
  begin(ctx: GestureCtx, tool: ToolId, at: Point, shift: boolean): ToolSession;
  /**
   * 이 누르기를 틀이 받지 않고 넘기는가(과제 16 — 글자 표시 도구의 글자 위 누르기는 브라우저 글 선택이 맡는다, mark-select.ts).
   * true 면 기본 동작을 막지 않고 세션도 열지 않는다. 그 길의 취소 규칙은 넘겨받은 쪽이 지킨다(덧붙임 A12)
   */
  yields?(target: Element): boolean;
}

/** 창·프레임·포커스(시험에서는 가짜) */
export interface ToolEnv {
  readonly win: Pick<Window, "addEventListener" | "removeEventListener">;
  readonly raf: (f: (now: number) => void) => number;
  readonly caf: (id: number) => void;
  readonly activeElement: () => Element | null;
  readonly clearSelection: () => void;
}

const browserEnv = (): ToolEnv => ({
  win: window,
  raf: (f) => requestAnimationFrame(f),
  caf: (id) => cancelAnimationFrame(id),
  activeElement: () => document.activeElement,
  clearSelection: () => window.getSelection()?.removeAllRanges(),
});

interface Run {
  readonly env: ToolEnv;
  readonly ctx: () => GestureCtx | null;
  readonly handlers: readonly ToolHandler[];
  session: ToolSession | null;
  pointerId: number;
  tool: ToolId;
  base: DocState | null;
  startClient: Point;
  lastClient: Point;
  shift: boolean;
  passed: boolean;
  /** 아직 넘기지 않은 점(죈 것·죄기 전) */
  pending: Sample[];
  frame: number | null;
  auto: AutoScroll | null;
  unwatch: (() => void) | null;
  /** 처리기를 부르는 중(처리기가 move 안에서 스스로 넣은 commit 을 취소로 읽지 않는다 — 지금은 쓰는 도구가 없고 틀의 약속으로 둔다) */
  calling: boolean;
}

interface Sample { readonly at: Point; readonly raw: Point }


/** 화면 좌표 → 쪽 공간(at: 쪽 안으로 죈 것, raw: 죄기 전) */
function sample(ctx: GestureCtx, client: Point): Sample {
  const raw = clientToPage(ctx, client);
  return { at: clampToPage(raw, pageSpaceSize(ctx.geometry)), raw };
}

/** 모인 점을 처리기에 넘긴다 */
function flushTo(run: Run, s: ToolSession): void {
  const got = run.pending.splice(0);
  s.move(got.map((p) => p.at), run.shift, run.passed, got.map((p) => p.raw));
}

/** 처리기를 부른다. 그 사이 처리기가 넣은 commit 은 이 조작의 새 기준 상태가 된다 */
function call(run: Run, f: () => void): void {
  run.calling = true;
  try {
    f();
  } finally {
    run.calling = false;
    run.base = run.ctx()?.host.store.getState().doc?.history.present ?? run.base;
  }
}

/** 한 프레임: 모인 점을 넘기고, 끝 띠면 저절로 스크롤한 뒤 다음 프레임 */
function step(run: Run, now: number): void {
  run.frame = null;
  const s = run.session;
  if (s === null) return;
  if (run.pending.length > 0) call(run, () => flushTo(run, s));
  if (run.auto?.step(now, run.lastClient.x, run.lastClient.y)) {
    const ctx = run.ctx();
    if (ctx !== null) run.pending.push(sample(ctx, run.lastClient));
    schedule(run);
  }
}

function schedule(run: Run): void {
  if (run.frame === null) run.frame = run.env.raf((t) => step(run, t));
}

/** 조작을 끝낸다(넣기 또는 취소). 처리기를 먼저 떼고 포인터를 놓는다(놓을 때의 lostpointercapture 가 취소로 읽히지 않게) */
function end(run: Run, how: "finish" | "cancel", host: Element): void {
  const s = run.session;
  run.session = null;
  run.unwatch?.();
  run.unwatch = null;
  if (run.frame !== null) run.env.caf(run.frame);
  run.frame = null;
  run.auto?.reset();
  if (s === null) return;
  if (host.hasPointerCapture(run.pointerId)) host.releasePointerCapture(run.pointerId);
  if (how === "cancel") return s.cancel();
  if (run.pending.length > 0) flushTo(run, s);
  s.finish(run.shift, run.passed);
}

/** 끄는 중 Shift 를 누르거나 떼면 포인터가 멈춰 있어도 모습을 다시 계산한다(정사각형·15° 물림이 바로 보이게) */
function shiftChanged(run: Run, shift: boolean): void {
  const ctx = run.ctx();
  if (ctx === null || run.shift === shift) return;
  run.shift = shift;
  run.pending.push(sample(ctx, run.lastClient));
  schedule(run);
}

/**
 * 조작 중에만 거는 듣기: Esc·실행 취소·다시 실행(가로채기 단계 — 그리기만 취소하고 도구 끄기 Esc·전역 단축키로 넘기지 않는다,
 * gesture-keys.ts — 과제 12 수정 1회차), 창 흐려짐, 포커스가 문서 영역 밖으로 감, 문서 영역 스크롤, 상태·도구가 바뀜. 문턱을 넘긴 뒤 키로 취소하면 한 번 읽는다
 */
function watch(run: Run, host: HTMLElement): () => void {
  const pane = host.closest<HTMLElement>("[data-doc-pane]");
  const key = (e: KeyboardEvent) => {
    if (run.session === null) return;
    if (e.key === "Shift") return shiftChanged(run, e.shiftKey);
    if (e.type !== "keydown" || !cancelsGesture(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const said = run.passed ? run.ctx()?.host : undefined;
    end(run, "cancel", host);
    said?.status(DRAW_CANCEL_TEXT);
  };
  const blur = () => void (run.session !== null && end(run, "cancel", host));
  // 포커스가 문서 영역 밖으로 갔다(대화 상자가 포커스를 가져감 — useObjectPointer 와 같은 규칙, 과제 12 수정 1회차)
  const focusin = (e: FocusEvent) => void (run.session !== null && pane !== null && !pane.contains(e.target as Node) && end(run, "cancel", host));
  const scrolled = () => {
    const ctx = run.ctx();
    if (run.session === null || ctx === null) return;
    run.pending.push(sample(ctx, run.lastClient));
    schedule(run);
  };
  const { win } = run.env;
  win.addEventListener("keydown", key as EventListener, true);
  win.addEventListener("keyup", key as EventListener, true);
  win.addEventListener("blur", blur);
  win.addEventListener("focusin", focusin as EventListener);
  pane?.addEventListener("scroll", scrolled, { passive: true });
  const unsub = run.ctx()?.host.store.subscribe(() => {
    const st = run.ctx()?.host.store.getState();
    if (run.session !== null && !run.calling && (st?.doc?.history.present !== run.base || st?.tool !== run.tool)) end(run, "cancel", host);
  });
  return () => {
    unsub?.();
    win.removeEventListener("keydown", key as EventListener, true);
    win.removeEventListener("keyup", key as EventListener, true);
    win.removeEventListener("blur", blur);
    win.removeEventListener("focusin", focusin as EventListener);
    pane?.removeEventListener("scroll", scrolled);
  };
}

/** 합친 이동의 화면 좌표(지원하지 않거나 비면 그 이벤트 하나) */
function clientPoints(e: PointerEvent): Point[] {
  const list = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : [];
  const src = list.length > 0 ? list : [e];
  return src.map((c) => ({ x: c.clientX, y: c.clientY }));
}

function onDown(run: Run, host: HTMLElement, e: PointerEvent): void {
  const ctx = run.ctx();
  if (ctx === null || run.session !== null || e.button !== 0 || e.ctrlKey || e.pointerType === "touch") return;
  const state = ctx.host.store.getState();
  const handler = run.handlers.find((h) => h.tools.has(state.tool));
  const target = e.target as Element | null;
  if (handler === undefined || typeof target?.closest !== "function" || target.closest(GESTURE_SKIP) !== null) return;
  if (handler.yields?.(target) === true) return;
  e.preventDefault(); // 글자 고르기·포커스 옮김(뒤따르는 mousedown)을 막는다
  const why = ctx.host.objects.blockReason();
  if (why !== null) return ctx.host.report(why);
  const base = state.doc?.history.present ?? null;
  if (base === null) return;
  const pane = host.closest<HTMLElement>("[data-doc-pane]");
  if (pane !== null && !pane.contains(run.env.activeElement())) pane.focus({ preventScroll: true });
  run.env.clearSelection();
  const client = { x: e.clientX, y: e.clientY };
  Object.assign(run, { pointerId: e.pointerId, tool: state.tool, base, startClient: client, lastClient: client, shift: e.shiftKey, passed: false, pending: [] });
  run.session = handler.begin(ctx, state.tool, sample(ctx, client).at, e.shiftKey);
  run.auto = new AutoScroll(pane ?? host);
  run.unwatch = watch(run, host);
  host.setPointerCapture(e.pointerId);
}

function onMove(run: Run, e: PointerEvent): void {
  const ctx = run.ctx();
  if (run.session === null || ctx === null || e.pointerId !== run.pointerId) return;
  for (const c of clientPoints(e)) run.pending.push(sample(ctx, c));
  run.lastClient = { x: e.clientX, y: e.clientY };
  run.shift = e.shiftKey;
  if (!run.passed && passedThreshold(run.startClient, run.lastClient)) run.passed = true;
  schedule(run);
}

/** 쪽 요소에 도구 포인터 듣기를 건다. 돌려준 함수로 뗀다(조작 중이면 취소) */
export function listenTools(host: HTMLElement, ctx: () => GestureCtx | null, handlers: readonly ToolHandler[], env: ToolEnv = browserEnv()): () => void {
  const origin = { x: 0, y: 0 };
  const run: Run = {
    env, ctx, handlers, session: null, pointerId: -1, tool: "select", base: null, startClient: origin, lastClient: origin, shift: false, passed: false,
    pending: [], frame: null, auto: null, unwatch: null, calling: false,
  };
  const down = (e: PointerEvent) => onDown(run, host, e);
  const move = (e: PointerEvent) => onMove(run, e);
  // 쪽이 대화 상자 아래(inert)면 넣지 않는다
  const up = (e: PointerEvent) =>
    void (run.session !== null && e.pointerId === run.pointerId && (onMove(run, e), end(run, host.closest("[inert]") === null ? "finish" : "cancel", host)));
  const cancel = (e: PointerEvent) => void (run.session !== null && e.pointerId === run.pointerId && end(run, "cancel", host));
  const blockMouse = (e: Event) => void (run.session !== null && e.preventDefault());
  const pairs: readonly (readonly [string, EventListener])[] = [
    ["pointerdown", down as EventListener], ["pointermove", move as EventListener], ["pointerup", up as EventListener],
    ["pointercancel", cancel as EventListener], ["lostpointercapture", cancel as EventListener],
    ["mousedown", blockMouse], ["selectstart", blockMouse],
  ];
  for (const [t, f] of pairs) host.addEventListener(t, f);
  return () => {
    end(run, "cancel", host);
    for (const [t, f] of pairs) host.removeEventListener(t, f);
  };
}

/** hostRef: 포인터를 받을 쪽 요소. ctxRef: 지금 값(개체 층이 그리기마다 갱신). handlers 는 모듈 상수(바뀌지 않는다) */
export function useToolPointer(hostRef: RefObject<HTMLElement | null>, ctxRef: RefObject<GestureCtx | null>, handlers: readonly ToolHandler[]): void {
  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    return listenTools(host, () => ctxRef.current, handlers);
  }, [hostRef, ctxRef, handlers]);
}
