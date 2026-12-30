// 양식 모드 창고(5단계 C 과제 14 — 계획 D17·D18·D30). 양식 모드는 도구(ToolId)가 아니라 이 창고의 켬·끔이다.
// useSyncExternalStore 용 작은 외부 창고: 같은 값이면 알리지 않고, 문서를 놓을 때 App 이 reset() 한다.
import type { PageId } from "../core/doc-state.ts";

export type FormMode = "off" | "loading" | "on" | "failed";
export interface FormUiState {
  readonly mode: FormMode; readonly focused: string | null; readonly flattenOnDownload: boolean;
  /** 대체 글꼴을 기다리거나 받지 못해 아직 넣지 못한 칸 값의 수(FormBar 가 알린다 — 글꼴 받기를 취소해도 남는다) */ readonly unsent: number;
  /** 쪽 → 엔진 미리보기가 채우지 못한 칸 이름(D30 — 과제 16 이 채운다) */ readonly unfilled: Readonly<Record<PageId, readonly string[]>>;
}
/** 칸 하나의 commit: 보냈으면 true, 글꼴을 기다리면 그 결과 약속, 못 보냈으면 false */
export type DraftCommit = () => boolean | Promise<boolean>;

export interface FormStore {
  getState(): FormUiState; subscribe(fn: () => void): () => void;
  setMode(m: FormMode): void; focus(name: string | null): void; setFlatten(on: boolean): void; reset(): void;
  /** 덩어리 받기의 끝. mode 가 loading 일 때만 받는다(불러오는 중 문서가 바뀌어 reset 됐으면 늦은 응답을 버린다) */
  settleLoad(result: "on" | "failed"): void;
  setUnfilled(page: PageId, names: readonly string[]): void;
  /** 아직 넣지 못한 값 하나를 센다. 돌려준 함수로 뗀다(넣었거나 버렸을 때) */
  holdUnsent(): () => void;
  /**
   * 입력 중이거나 글꼴을 기다리는 칸이 자기 commit 을 걸어 둔다(돌려준 함수로 뗀다 — 글 칸·고르기 여럿이 함께 걸 수 있다). commit 은 보냈으면 true,
   * 대체 글꼴을 기다리는 중이면 그 결과를 약속으로, 못 보냈으면 false. 내려받기·추출·나누기가 시작 때 flushDraft 로 모두 부르고 기다린다
   * (개정 1 M14 — 입력 중인 글을 잃지 않는다). 하나라도 false 면 false
   */
  addDraft(commit: DraftCommit): () => void; flushDraft(): Promise<boolean>;
}

const INITIAL: FormUiState = Object.freeze({ mode: "off", focused: null, flattenOnDownload: false, unfilled: Object.freeze({}), unsent: 0 });

const sameNames = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((n, i) => n === b[i]);

export function createFormStore(): FormStore {
  let state: FormUiState = INITIAL;
  const drafts = new Set<DraftCommit>();
  const unsent = new Set<object>();
  const listeners = new Set<() => void>();
  const set = (next: FormUiState) => {
    state = next;
    for (const fn of [...listeners]) fn();
  };
  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    // 켬이 아니면 양식 층이 없어 포커스 요청을 받을 곳이 없다 — 비운다(최종 고침 A7, 다시 켰을 때 엉뚱하게 포커스가 튀지 않게)
    setMode: (mode) => void (state.mode !== mode && set({ ...state, mode, focused: mode === "on" ? state.focused : null })),
    focus: (focused) => void (state.focused !== focused && set({ ...state, focused })),
    setFlatten: (on) => void (state.flattenOnDownload !== on && set({ ...state, flattenOnDownload: on })),
    settleLoad: (result) => void (state.mode === "loading" && set({ ...state, mode: result })),
    reset() {
      drafts.clear();
      unsent.clear();
      if (state !== INITIAL) set(INITIAL);
    },
    setUnfilled(page, names) {
      const had = Object.hasOwn(state.unfilled, page) ? state.unfilled[page]! : [];
      if (sameNames(had, names)) return;
      const { [page]: _drop, ...rest } = state.unfilled;
      set({ ...state, unfilled: names.length === 0 ? rest : { ...rest, [page]: names } });
    },
    holdUnsent() {
      const key = {};
      unsent.add(key);
      set({ ...state, unsent: unsent.size });
      return () => void (unsent.delete(key) && set({ ...state, unsent: unsent.size }));
    },
    addDraft(commit) {
      drafts.add(commit);
      return () => void drafts.delete(commit);
    },
    async flushDraft() {
      const results = await Promise.all([...drafts].map(async (commit) => { try { return await commit(); } catch { return false; } })); // 부르는 동안 떼는 것이 있어 복사본으로 돈다
      return results.every(Boolean);
    },
  };
}
