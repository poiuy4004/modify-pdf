// 찾기 창 [찾은 곳 가리기 표시]의 보기(5단계 B3 과제 16 — GC7 표, 로딩 규칙). FindMarkButton 이 그린다.
//  - 덩어리 받는 중(loading-chunk): 단추 안 스피너(지연은 화면의 useDelayGate). 계산 중(running·found): 진행률 바 — 사용자가 시작했고 걸음 수를 안다.
//    총량 전에는 값 0·최대 1 에 단계 이름, 뒤에는 실제 n/N(redact-find-text findMarkStep). 같은 작업에 스피너와 바를 함께 두지 않는다.
//  - 단추는 누르는 즉시(상태가 busy) 막힌다. 막힌 까닭(보기 전용·넣는 중·찾은 곳 없음)은 제목·이름표에 붙인다.
//  - findMarkSlice: 단추가 쓰는 조각만 고른다 — 값이 같으면 앞 조각을 그대로 돌려 쪽 넘김·진행 같은 무관한 상태 변화에 다시 그리지 않는다(최종 고침 M-6).
//  - 끝 줄·실패 문구는 질의 글 없이 셈만(GC29). announce 는 앱의 공용 상태 알림에 넣을 글이다. 끝 문구를 다시 찾기의 lead 로 넘겼으면(spoken)
//    찾기 창의 결과 알림이 읽으므로 비운다(고침 1 I3 — 두 번 읽지도, 덮이지도 않게).
import { findMarkBusy, type FindMarkState } from "../app/redact-find-state.ts";
import { FIND_MARK_TEXT, findMarkFailedText, findMarkLines, findMarkStep } from "../app/redact-find-text.ts";
import type { AppState } from "../app/app-store.ts";
import { findMarkBlock } from "../app/redact-find-reduce.ts";
import { toolBlockReason } from "./tool-meta.ts";

export interface FindMarkView {
  readonly button: { readonly label: string; readonly title: string; readonly off: boolean; readonly busy: boolean; readonly spinner: boolean };
  readonly progress: { readonly label: string; readonly value: number; readonly max: number; readonly detail: string } | null;
  readonly cancel: boolean;
  readonly slow: string | null;
  readonly lines: readonly string[];
  readonly failed: string | null;
  readonly retry: boolean;
  readonly announce: string;
}

/** 막힌 까닭 글: 보기 전용·넣는 중이 먼저, 그다음 가리기 적용 확인 창(고침 1 I4) */
export function findMarkBlockedWhy(state: AppState): string | null {
  if (state.doc === null) return null;
  return toolBlockReason(state.doc.viewOnly !== null, state.editLock !== null) ?? (state.redactUi.apply.kind !== "idle" ? FIND_MARK_TEXT.dialogOpen : null);
}

/** 찾기 단추가 쓰는 상태 조각 */
export interface FindMarkSlice { readonly fm: FindMarkState; readonly block: ReturnType<typeof findMarkBlock>; readonly why: string | null }

/** 상태에서 조각을 고른다. 세 값이 앞 조각과 같으면 앞 조각 그대로(useSyncExternalStore 의 스냅숏 — 같으면 다시 그리지 않는다) */
export function findMarkSlice(state: AppState, prev: FindMarkSlice | null): FindMarkSlice {
  const next = { fm: state.findMark, block: findMarkBlock(state), why: findMarkBlockedWhy(state) };
  return prev !== null && prev.fm === next.fm && prev.block === next.block && prev.why === next.why ? prev : next;
}

export function findMarkView(s: FindMarkState, block: ReturnType<typeof findMarkBlock>, blockedWhy: string | null, slow: boolean): FindMarkView {
  const busy = findMarkBusy(s);
  const why = block === "blocked" ? blockedWhy : block === "none" ? FIND_MARK_TEXT.noneWhy : null; // 찾은 곳이 없어 막힌 단추도 까닭을(최종 고침 M-5)
  const label = FIND_MARK_TEXT.button;
  let progress: FindMarkView["progress"] = null;
  if (s.kind === "running") {
    const known = s.progress.phase !== "open" && s.progress.phase !== "survey" && s.progress.total >= 1;
    progress = { label, value: known ? Math.min(Math.max(s.progress.next, 0), s.progress.total) : 0, max: known ? s.progress.total : 1, detail: findMarkStep(s.progress) };
  } else if (s.kind === "found") progress = { label, value: 1, max: 1, detail: FIND_MARK_TEXT.findStep }; // 답을 받아 더하는 찰나(곧바로 done)
  const lines = s.kind === "done" ? findMarkLines(s.counts) : [];
  const failed = s.kind === "failed" ? findMarkFailedText(s.why) : null;
  return {
    button: { label, title: why === null ? label : `${label} — ${why}`, off: block !== null, busy, spinner: s.kind === "loading-chunk" },
    progress, cancel: busy, slow: busy && slow ? FIND_MARK_TEXT.slow : null, lines, failed, retry: failed !== null,
    announce: failed ?? (s.kind === "done" && s.spoken ? "" : lines.join(". ")),
  };
}
