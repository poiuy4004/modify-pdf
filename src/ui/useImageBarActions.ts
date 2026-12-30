// 고른 기존 그림 막대(ImageDrawBar — 5단계 A 과제 7)의 일: [지우기]·[갈아 끼우기]·[취소]·[다시 시도]와 그 단계(phase).
//  - 판정 하나는 판정 중 표시(drawn.busy — 끌기·키와 함께 쓴다)로 돌린다. quiet: 표시는 막대가 한다(단추 안 지연 스피너·진행률 바).
//  - 알림 길: 지우기는 Delete 키와 같은 함수(removeImageDraw — 낭독 say = host.status, 보이는 알림 notice = host.report).
//    갈기의 거절·실패·취소·완료 문구는 host.status 로 읽고, 막대가 남아 있으면 그 자리에 글로도 보인다(같은 그림이 다른 곳에 남는다는 알림은 지우기와 같은 host.report).
//  - 막대가 사라지면(고름이 바뀜·Esc·쪽이 화면 밖) 진행 중인 갈기를 취소한다(변환 워커를 끝낸다 — 보이지 않는 곳에서 이력을 바꾸지 않게).
import { useEffect, useRef, useState, type RefObject } from "react";
import { IMAGE_BAR_TEXT } from "../app/image-edit-text.ts";
import { failureToTell, type ImageFlowResult } from "../app/image-edit-flow.ts";
import type { PageId } from "../core/doc-state.ts";
import { replaceProgressStep, type ReplaceProgress } from "./image-draw-bar-state.ts";
import { removeImageDraw } from "./image-draw-remove.ts";
import type { ImageDrawWiring, ObjectHost } from "./object-host.ts";
import { chooseFiles } from "./useImageTool.ts";

export type BarPhase =
  | { readonly kind: "idle" }
  | { readonly kind: "removing" }
  | { readonly kind: "replacing"; readonly progress: ReplaceProgress }
  | { readonly kind: "failed"; readonly text: string; readonly retry: (() => void) | null };

export interface BarActions {
  readonly phase: BarPhase;
  readonly remove: () => void;
  /** 파일 창을 연다(누르기 처리기 안에서 불러야 한다) */
  readonly pick: () => void;
  readonly cancel: () => void;
}

const IDLE: BarPhase = Object.freeze({ kind: "idle" });

interface Ctx {
  readonly host: Pick<ObjectHost, "status" | "report">;
  readonly drawn: ImageDrawWiring;
  readonly page: PageId;
  readonly draw: number;
  readonly set: (next: BarPhase | ((p: BarPhase) => BarPhase)) => void;
}

/** 지우기: 키와 같은 길(image-draw-remove). 실패면 막대에 문구 + [다시 시도] */
function runRemove(c: Ctx, pane: HTMLElement | null): void {
  const job = removeImageDraw(c.drawn, { page: c.page, draw: c.draw }, pane, { say: c.host.status, notice: c.host.report }, true);
  if (job === null) return;
  c.set({ kind: "removing" });
  void job.then((r) => {
    if (r.ok) return;
    const text = failureToTell(r);
    c.set(text === null ? IDLE : { kind: "failed", text, retry: () => runRemove(c, pane) }); // 문서가 바뀌어 끝냈으면 알리지 않는다
  });
}

/** 갈기 결과: 완료(알림은 지우기와 같은 보이는 알림 host.report)·취소(다시 시도 없음)·실패(다시 시도 — 같은 파일로) */
function replaced(c: Ctx, r: ImageFlowResult, aborted: boolean, again: () => void): void {
  if (r.ok) {
    if (r.notice !== undefined) c.host.report(r.notice);
    else c.host.status(IMAGE_BAR_TEXT.replaced);
    return c.set(IDLE);
  }
  const text = failureToTell(r);
  if (text === null) return c.set(IDLE); // 문서가 바뀌어 끝냈다 — 알리지 않는다
  c.host.status(text);
  c.set(aborted ? IDLE : { kind: "failed", text, retry: again });
}

function runReplace(c: Ctx, file: File, abort: { current: AbortController | null }): void {
  const ctrl = new AbortController();
  const onStep = (done: 0 | 1 | 2) => c.set((p) => {
    if (p.kind !== "replacing") return p;
    const next = replaceProgressStep(p.progress, done);
    return next === null ? IDLE : next === p.progress ? p : { kind: "replacing", progress: next };
  });
  const job = c.drawn.busy.run({ page: c.page, draw: c.draw, delta: null, quiet: true }, () => c.drawn.flow.replace(c.page, c.draw, file, onStep, ctrl.signal));
  if (job === null) return;
  abort.current = ctrl;
  c.set({ kind: "replacing", progress: replaceProgressStep(null, 0)! });
  void job.then((r) => {
    if (abort.current === ctrl) abort.current = null;
    replaced(c, r, ctrl.signal.aborted, () => runReplace(c, file, abort));
  });
}

export function useImageBarActions(host: ObjectHost, drawn: ImageDrawWiring, page: PageId, draw: number, barRef: RefObject<HTMLElement | null>): BarActions {
  const [phase, set] = useState<BarPhase>(IDLE);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const c: Ctx = { host, drawn, page, draw, set };
  return {
    phase,
    remove: () => runRemove(c, barRef.current?.closest<HTMLElement>("[data-doc-pane]") ?? null),
    pick: () => chooseFiles((files) => void (files[0] !== undefined && runReplace(c, files[0], abort)), false),
    cancel: () => abort.current?.abort(),
  };
}
