// 나누기(과제 15)의 상태 전이. 문서가 없으면 받지 않는다(문서를 놓거나 새로 열면 initialEditView 가 처음 값으로 돌린다).
// 진행(done)은 같은 실행(total) 안에서 뒤로 가지 않는다 — 진행률 바는 실제 수치로만, 단조 증가로 채운다.
import { initialSplit, type AppState, type SplitAction, type SplitState } from "./app-store.ts";

// SplitAction 에 종류가 늘면 satisfies 가 여기 빠진 것을 타입 오류로 알린다
const SPLIT_TYPES = {
  "split-open": true, "split-choice": true, "split-close": true, "split-reset": true, "split-progress": true, "split-notices": true, "split-failed": true,
} as const satisfies Record<SplitAction["type"], true>;

export function isSplitAction(action: { type: string }): action is SplitAction {
  return Object.hasOwn(SPLIT_TYPES, action.type);
}

function nextSplit(split: SplitState, action: SplitAction): SplitState {
  switch (action.type) {
    case "split-open":
      return split.open ? split : { ...initialSplit, open: true };
    case "split-choice": {
      // 만드는 중·답을 기다리는 중에는 바꾸지 않는다(보이는 방식 = 만드는 방식 — 과제 15 검토 B-1). 바꾸면 지난 실패는 걷는다 —
      // 다른 방식은 새 시도다(4GB 초과는 [닫기]만 보이다가 다시 [나누기]가 보인다 — 최종 검토 Minor 9)
      const same = split.choice.kind === action.choice.kind && split.choice.nText === action.choice.nText;
      if (same || split.progress !== null || split.notices !== null) return split;
      return { ...split, choice: action.choice, error: null };
    }
    case "split-close":
      return initialSplit;
    case "split-reset":
      return { ...initialSplit, open: split.open, choice: split.choice };
    case "split-progress": {
      const { done, total } = action;
      if (!Number.isSafeInteger(done) || !Number.isSafeInteger(total) || total <= 0 || done < 0 || done > total) return split;
      const prev = split.progress;
      if (prev !== null && prev.total === total && done <= prev.done) return split;
      return { ...split, progress: { done, total }, error: null, notices: null };
    }
    case "split-notices":
      return { ...split, progress: null, notices: action.lines };
    case "split-failed":
      return { ...split, progress: null, notices: null, error: action.error };
  }
}

export function reduceSplit(state: AppState, action: SplitAction): AppState {
  if (state.doc === null) return state;
  const split = nextSplit(state.split, action);
  return split === state.split ? state : { ...state, split };
}
