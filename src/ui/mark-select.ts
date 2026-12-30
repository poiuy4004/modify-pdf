// 글자 표시 도구로 글자를 골라 칠하기(3단계 과제 16 — 덧붙임 A12 의 "도구 틀을 벗어나는 길"). 형광펜·밑줄·취소선 도구가 켜진 채 글자(span)
// 위를 누르면 도구 틀(tool-pointer.ts)은 받지 않고(markTool.yields) 브라우저가 글을 고른다. 이 듣기는 그 누르기부터 놓기까지를 지켜보다가
// 놓은 뒤(선택이 굳은 다음 차례) 선택으로 쪽마다 글자 표시 하나씩 넣는다(addAcross 한 번 — 이력 한 칸). 넣은 뒤 선택을 지운다.
// 도구 틀과 같은 취소 규칙을 이 길에도 건다(gesture-keys.ts):
//  - Esc·실행 취소·다시 실행(가로채기 단계 — 전역 단축키로 넘기지 않는다): 선택을 지우고 넣지 않는다. 취소를 한 번 읽는다.
//  - 창 흐려짐·포커스가 문서 영역 밖으로 감·pointercancel·끄는 중 지금 상태나 도구가 바뀜·쪽이 대화 상자 아래(inert): 선택을 지우고 넣지 않는다.
//  - 편집이 막혔으면(보기 전용·끼워 넣는 중) 글 선택을 시작하지 않고(기본 동작을 막는다) 까닭을 알린다.
// 3px(DRAG_THRESHOLD_PX) 안에서 놓으면 넣지 않는다(영역 끌기와 같은 문턱). 왼쪽 단추·마우스와 펜만 받는다(Ctrl+클릭·터치는 받지 않는다 — 도구 틀과 같다). 글자가 아닌 곳의 누르기는 도구 틀(markTool)이 영역 칠하기로 받는다.
import { useEffect, type RefObject } from "react";
import type { ToolId } from "../app/app-store.ts";
import type { DocState } from "../core/doc-state.ts";
import type { MarkObject, MarkStyle } from "../core/objects.ts";
import { passedThreshold } from "../core/object-drag.ts";
import { GESTURE_SKIP, cancelsGesture } from "./gesture-keys.ts";
import { onGlyph, type GestureCtx } from "./object-gesture.ts";
import { MARK_TOOL_STYLE, insertMarks, markColor } from "./mark-tool.ts";

/** 글을 고르는 중 Esc·실행 취소로 취소했을 때 읽는 글 */
export const MARK_CANCEL_TEXT = "글자 표시를 취소했습니다";

/** 창·선택(시험에서는 가짜) */
export interface MarkSelectEnv {
  readonly win: Pick<Window, "addEventListener" | "removeEventListener">;
  /** 지금 선택의 범위(접혔거나 없으면 null) */
  readonly range: () => Range | null;
  /** 선택을 지운다 */
  readonly clear: () => void;
  /** 범위에서 쪽마다 글자 표시 하나(mark-collect.ts) */
  readonly collect: (range: Range, style: MarkStyle, color: string) => { page: string; obj: MarkObject }[];
  /** 다음 차례에(브라우저가 놓기로 선택을 굳힌 뒤) */
  readonly later: (f: () => void) => void;
}

interface Session {
  readonly tool: ToolId;
  readonly base: DocState;
  readonly pointerId: number;
  /** 누른 곳(화면 px) — 문턱(3px)을 넘지 않은 놓기는 넣지 않는다 */
  readonly start: { readonly x: number; readonly y: number };
  readonly stop: () => void;
}

/** 쪽 하나의 듣기 상태(listenMarkSelect 가 만든다 — 아래 함수들이 함께 쓴다) */
interface Listening {
  readonly host: HTMLElement;
  readonly ctxOf: () => GestureCtx | null;
  readonly env: MarkSelectEnv;
  session: Session | null;
}

function cancel(l: Listening, said: boolean): void {
  const s = l.session;
  if (s === null) return;
  l.session = null;
  s.stop();
  l.env.clear();
  if (said) l.ctxOf()?.host.status(MARK_CANCEL_TEXT);
}

/** 놓은 뒤: 그 사이 상태·도구가 바뀌지 않았으면 선택으로 넣는다 */
function finalize(l: Listening, tool: ToolId, base: DocState): void {
  const ctx = l.ctxOf();
  if (ctx === null) return;
  const st = ctx.host.store.getState();
  if (st.tool !== tool || st.doc?.history.present !== base) return;
  const range = l.env.range();
  if (range === null) return;
  const style = MARK_TOOL_STYLE[tool] ?? "highlight";
  const items = l.env.collect(range, style, markColor(style));
  l.env.clear();
  if (insertMarks(ctx.host, items).length > 0) ctx.host.objects.select(null, []);
}

/** 놓기: 3px 안의 누르기는 칠하지 않는다(영역 끌기와 같은 문턱 — 브라우저가 글자 하나를 골랐어도). 그 선택은 걷는다 */
function release(l: Listening, e: PointerEvent): void {
  const s = l.session;
  if (s === null || e.pointerId !== s.pointerId) return;
  if (l.host.closest("[inert]") !== null) return cancel(l, false);
  l.session = null;
  s.stop();
  if (!passedThreshold(s.start, { x: e.clientX, y: e.clientY })) return l.env.later(() => l.env.clear());
  l.env.later(() => finalize(l, s.tool, s.base));
}

/** 고르는 동안만 거는 듣기(창 놓기·취소 키·흐려짐·포커스 이탈, 상태 구독). 돌려준 함수로 뗀다 */
function watch(l: Listening, ctx: GestureCtx): () => void {
  const pane = l.host.closest<HTMLElement>("[data-doc-pane]");
  const up = (e: PointerEvent) => release(l, e);
  const pcancel = (e: PointerEvent) => void (l.session !== null && e.pointerId === l.session.pointerId && cancel(l, false));
  const key = (e: KeyboardEvent) => {
    if (l.session === null || e.type !== "keydown" || !cancelsGesture(e)) return;
    e.preventDefault();
    e.stopPropagation();
    cancel(l, true);
  };
  const blur = () => cancel(l, false);
  const focusin = (e: FocusEvent) => void (pane !== null && !pane.contains(e.target as Node) && cancel(l, false));
  const pairs: readonly (readonly [string, EventListener, boolean])[] = [
    ["pointerup", up as EventListener, true], ["pointercancel", pcancel as EventListener, true], ["keydown", key as EventListener, true],
    ["blur", blur, false], ["focusin", focusin as EventListener, false],
  ];
  for (const [t, f, c] of pairs) l.env.win.addEventListener(t, f, c);
  const unsub = ctx.host.store.subscribe(() => {
    const st = ctx.host.store.getState(), s = l.session;
    if (s !== null && (st.doc?.history.present !== s.base || st.tool !== s.tool)) cancel(l, false);
  });
  return () => {
    unsub();
    for (const [t, f, c] of pairs) l.env.win.removeEventListener(t, f, c);
  };
}

/** 누르기: 글자 표시 도구 + 글자(span) 위 + 왼쪽 단추(마우스·펜)면 지켜보기 시작. 편집이 막혔으면 글 선택을 막고 까닭을 알린다 */
function press(l: Listening, e: PointerEvent): void {
  const ctx = l.ctxOf();
  if (ctx === null || l.session !== null || e.button !== 0 || e.ctrlKey || e.pointerType === "touch") return;
  const state = ctx.host.store.getState();
  const target = e.target as Element | null;
  if (MARK_TOOL_STYLE[state.tool] === undefined || typeof target?.closest !== "function" || target.closest(GESTURE_SKIP) !== null || !onGlyph(target)) return;
  const why = ctx.host.objects.blockReason();
  if (why !== null) {
    e.preventDefault(); // 넣을 수 없는 글 선택을 시작하지 않는다
    return ctx.host.report(why);
  }
  const base = state.doc?.history.present;
  if (base === undefined) return;
  l.session = { tool: state.tool, base, pointerId: e.pointerId, start: { x: e.clientX, y: e.clientY }, stop: watch(l, ctx) };
}

/** 쪽 요소에 글 골라 칠하기 듣기를 건다. 돌려준 함수로 뗀다(고르는 중이면 취소) */
export function listenMarkSelect(host: HTMLElement, ctxOf: () => GestureCtx | null, env: MarkSelectEnv): () => void {
  const l: Listening = { host, ctxOf, env, session: null };
  const down = (e: PointerEvent) => press(l, e);
  host.addEventListener("pointerdown", down as EventListener);
  return () => {
    cancel(l, false);
    host.removeEventListener("pointerdown", down as EventListener);
  };
}

/** hostRef: 쪽 요소. ctxRef: 지금 값(개체 층이 그리기마다 갱신) */
export function useMarkSelect(hostRef: RefObject<HTMLElement | null>, ctxRef: RefObject<GestureCtx | null>, env: () => MarkSelectEnv): void {
  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    return listenMarkSelect(host, () => ctxRef.current, env());
  }, [hostRef, ctxRef, env]);
}
