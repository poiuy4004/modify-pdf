// 바꾸기 줄의 상태와 흐름을 잇는 훅(4단계 B 과제 11). 상태 전이는 replace-state.ts(순수), 일은 replace-jobs.ts.
//  - 요약은 상태가 summarizing 이 될 때마다(차례·칸 값 — summary-runner.ts) AbortController 하나로 시작하고, summarizing 을 떠나거나(취소·닫기·
//    찾을 말/바꿀 말 바뀜) 언마운트(찾기 창 닫기 — FindBar 가 사라진다)하면 끊는다. 사건은 그 일의 차례를 실어 옛 일의 것은 상태기가 버린다.
//  - 단추 막기는 누르는 즉시(상태가 바로 바쁨), [바꾸기]의 단추 안 스피너는 useDelayGate(200ms 지연·최소 유지).
//  - 칸 "글꼴이 없는 곳은 다른 글꼴로 넣기"(4단계 C 과제 12 — D23, 기본 꺼짐): 바꾸면 상태기가 새 차례를 열어(요약이 있거나 도는 중일 때) 도는 요약을 끊고
//    그 값으로 다시 요약한다. 글꼴 흐름이 없으면(wiring.fonts 없음) 칸도 없다(fallback = null).
//  - 문서가 바뀌면 요약을 닫는다(5단계 A 과제 9 — D25): 요약이 열려 있거나 도는 동안만 창고를 구독하고(watchSummaryDocument) 닫히면 끊는다.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { FindAction, FindState } from "../app/app-store.ts";
import { scaleForZoom, type PageGeometry } from "../core/coords.ts";
import type { ObjectHost } from "./object-host.ts";
import type { ReplacePlan } from "../app/replace-flow.ts";
import { applySummary, domLocate, runOne, runSummary, summaryWatchGuard, watchSummaryDocument, type OneNote, type PageFrame, type ReplaceWiring, type SummaryWatchGuard } from "./replace-jobs.ts";
import { findReadiness, initialReplace, reduceReplace, replaceControls, type AllState, type ReplaceState } from "./replace-state.ts";
import { summaryJob, summaryRunner } from "./summary-runner.ts";
import { useDelayGate } from "./useDelayGate.ts";

export interface ReplaceUi {
  readonly state: ReplaceState;
  readonly controls: ReturnType<typeof replaceControls>;
  readonly oneSpin: boolean;
  readonly oneNote: OneNote | null;
  readonly pressAll: () => void;
  readonly pressOne: () => void;
  readonly cancel: () => void;
  readonly close: () => void;
  /** 대체 글꼴 칸(글꼴 흐름이 없으면 null) */
  readonly fallback: { readonly on: boolean; readonly toggle: (on: boolean) => void } | null;
  /** 요약 적용. 적용되면 true(요약 자리가 닫힌다) */
  readonly apply: () => boolean;
}

/**
 * 요약 일: summarizing 인 동안만 돈다. 차례·칸 값이 바뀌면 옛 일을 끊고 새 값으로(summaryRunner — 순수, 시험 summary-runner.test.ts).
 * 언마운트하면 끊는다
 */
function useSummaryJob(w: ReplaceWiring, state: ReplaceState, send: (e: Parameters<typeof reduceReplace>[1]) => void): void {
  const job = summaryJob(state);
  const token = job?.token ?? null, allowFallback = job?.allowFallback ?? null;
  // 연결이 다시 만들어져도(다시 그리기) 도는 요약을 끊지 않게 ref 로 읽는다
  const wRef = useRef(w);
  useEffect(() => {
    wRef.current = w;
  }, [w]);
  const [runner] = useState(() => summaryRunner((j, signal) => void runSummary(wRef.current, j, signal, send)));
  useEffect(() => runner.sync(token === null || allowFallback === null ? null : { token, allowFallback }), [runner, token, allowFallback]);
  useEffect(() => () => runner.stop(), [runner]);
}

/** 요약이 열려 있는(summary — 그 plan 의 expected) 또는 도는(summarizing — 구독을 시작할 때의 상태) 동안 문서가 바뀌면 document-changed */
function useCloseOnChange(store: ReplaceWiring["store"], all: AllState, send: (e: Parameters<typeof reduceReplace>[1]) => void, guard: SummaryWatchGuard): void {
  const plan: ReplacePlan | null = all.kind === "summary" ? all.plan : null;
  const running = all.kind === "summarizing";
  useEffect(() => {
    if (plan === null && !running) return;
    return watchSummaryDocument(store, plan === null ? store.getState().doc?.history.present : plan.expected, send, guard);
  }, [store, plan, running, send, guard]);
}

/** [바꾸기] 한 곳: 누르는 즉시 바쁨, 결과 글, 언마운트 때 끊는다 */
function useOne(w: ReplaceWiring, frame: PageFrame, onFind: (a: FindAction) => void, send: (e: Parameters<typeof reduceReplace>[1]) => void) {
  const [note, setNote] = useState<OneNote | null>(null);
  const acRef = useRef<AbortController | null>(null);
  useEffect(() => () => acRef.current?.abort(), []);
  const press = useCallback(() => {
    const ac = new AbortController();
    acRef.current = ac;
    send({ type: "one", busy: true });
    setNote(null);
    const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    void runOne(w, { locate: domLocate(frame), sleep }, onFind, ac.signal).then((n) => {
      if (ac.signal.aborted) return;
      send({ type: "one", busy: false });
      setNote(n);
    });
  }, [w, frame, onFind, send]);
  return { note, press, clear: useCallback(() => setNote(null), []) };
}

/**
 * typed = 찾을 말 칸에 친 말(디바운스 전). 요약을 버리는 열쇠와 준비 판단을 이 말로 한다 — 칸에 보이는 말과 다른 옛 말을 바꾸는 길이 없게(수정 1 Minor 3)
 */
export function useReplace(find: FindState, typed: string, w: ReplaceWiring, frame: PageFrame, onFind: (a: FindAction) => void): ReplaceUi {
  const [state, send] = useReducer(reduceReplace, initialReplace);
  const ready = findReadiness(find, typed);
  const key = `${typed}\u0000${find.replacement}`;
  const one = useOne(w, frame, onFind, send);
  const clearNote = one.clear;
  useEffect(() => {
    send({ type: "inputs", key });
    clearNote();
  }, [key, clearNote]);
  useEffect(() => send({ type: "find", ready }), [ready]);
  useSummaryJob(w, state, send);
  const [guard] = useState(summaryWatchGuard); // 우리 적용 동안 지켜보기를 멈춘다(과제 9 수정 1)
  useCloseOnChange(w.store, state.all, send, guard);
  const oneSpin = useDelayGate(state.one);
  const controls = replaceControls(find, state, typed);
  const all = state.all;
  return {
    state, controls, oneSpin, oneNote: one.note,
    pressAll: () => !controls.all.disabled && send({ type: "press-all", ready }),
    pressOne: () => !controls.one.disabled && one.press(),
    cancel: () => send({ type: "cancel" }),
    close: () => send({ type: "close" }),
    fallback: w.fonts === undefined ? null : { on: state.allowFallback, toggle: (on) => send({ type: "fallback", on, ready }) },
    apply: () => all.kind === "summary" && applySummary(w.replace, all.plan, guard, send),
  };
}

/**
 * 찾기 창에 넘길 바꾸기 연결(문서 영역 — DocumentWorkspace 가 부른다): 흐름·글자 집합 준비·상태 창고, 그리고 보기 쪽 i 의 쪽 요소와 기하·배율(D18 — 줄 층은
 * 쪽 요소를 inset 0 으로 덮고 lineMatrix(geometry, scale) 를 쓴다. 문서 영역의 쪽만 — 썸네일은 data-doc-pane 밖). 바꾸기 흐름이 없으면 null
 */
export function useReplaceWiring(host: ObjectHost | null, geometries: readonly PageGeometry[], zoom: number): { wiring: ReplaceWiring; frame: PageFrame } | null {
  const lines = host?.lines;
  const replace = lines?.replace;
  const store = host?.store;
  return useMemo(() => {
    if (replace === undefined || lines === undefined || store === undefined) return null;
    const frame: PageFrame = (index) => {
      const element = document.querySelector<HTMLElement>(`[data-doc-pane] .page[data-page-index="${index}"]`);
      const geometry = geometries[index];
      return element === null || geometry === undefined ? null : { element, geometry, scale: scaleForZoom(zoom) };
    };
    const fonts = lines.glyphFonts?.flow;
    return { wiring: { replace, lines: lines.flow, store, ...(fonts === undefined ? {} : { fonts }) }, frame };
  }, [replace, lines, store, geometries, zoom]);
}
