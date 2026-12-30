// 실행 취소 구조. S 는 변하지 않는 값이며, 모든 함수는 입력을 바꾸지 않고 새 이력을 돌려준다.

export interface History<S> {
  readonly past: readonly S[];
  readonly present: S;
  readonly future: readonly S[];
  readonly base: S;
  /**
   * 저장 지점: 마지막으로 내려받은 상태(문서를 연 직후는 처음 상태). isDirty 는 present !== saved 다.
   * 위치 번호 대신 상태 객체로 기억한다 — 한도로 past 가 잘리거나 future 가 버려져도 번호를 고칠 필요가 없고,
   * 그 객체가 이력에서 사라지면 present 가 다시 같아질 수 없으므로 "되돌아갈 수 없는 저장 지점 = 다시 저장하기 전까지 dirty"가 된다.
   */
  readonly saved: S;
}

export const HISTORY_LIMIT = 200;

export function createHistory<S>(initial: S): History<S> {
  return { past: [], present: initial, future: [], base: initial, saved: initial };
}

export function commit<S>(h: History<S>, next: S): History<S> {
  if (next === h.present) return h;
  const past = [...h.past, h.present];
  if (past.length > HISTORY_LIMIT) past.splice(0, past.length - HISTORY_LIMIT);
  return { past, present: next, future: [], base: h.base, saved: h.saved };
}

export function undo<S>(h: History<S>): History<S> {
  if (h.past.length === 0) return h;
  const previous = h.past[h.past.length - 1] as S; // S 가 undefined 를 포함해도 길이로 판정한다
  return {
    past: h.past.slice(0, -1),
    present: previous,
    future: [h.present, ...h.future],
    base: h.base,
    saved: h.saved,
  };
}

export function redo<S>(h: History<S>): History<S> {
  if (h.future.length === 0) return h;
  const next = h.future[0] as S;
  return {
    past: [...h.past, h.present],
    present: next,
    future: h.future.slice(1),
    base: h.base,
    saved: h.saved,
  };
}

export function canUndo<S>(h: History<S>): boolean {
  return h.past.length > 0;
}

export function canRedo<S>(h: History<S>): boolean {
  return h.future.length > 0;
}

// 저장하지 않은 변경이 있는가: 지금 상태가 저장 지점(마지막으로 내려받은 상태, 처음에는 연 상태)과 다르다.
// 저장 지점보다 앞으로 실행 취소해도(원본으로 돌아가도) 저장한 파일과 다르므로 변경 있음이다.
export function isDirty<S>(h: History<S>): boolean {
  return h.present !== h.saved;
}

/** 내려받기(저장)를 시작했을 때의 상태를 저장 지점으로 기억한다 */
export function markSaved<S>(h: History<S>, state: S): History<S> {
  return h.saved === state ? h : { ...h, saved: state };
}

/** 이력이 비어 있고 처음 상태 그대로(편집이 한 번도 없었다): 원본 파일을 그대로 줄 수 있다 */
export function isUntouched<S>(h: History<S>): boolean {
  return h.past.length === 0 && h.future.length === 0 && h.present === h.base;
}

// ── 이력 합치기·롤백(3단계 스펙 3.2, 계획 설계 결정 18·20) ─────────────────

/**
 * 합칠 수 있는 commit 의 표: 같은 key 를 이어서 짧은 간격으로 commit 하면 한 칸으로 합친다.
 * hold: 끄는 동안 이어지는 한 조작(색 고르기 창 — 과제 13 검토 Minor 1). 앞뒤 표가 모두 hold 이고 key 가 같으면 시간 창 없이 합친다
 * (부르는 쪽이 조작마다 다른 key 를 쓴다)
 */
export interface MergeTag { readonly key: string; readonly at: number; readonly hold?: boolean }

/** 앞 commit 의 태그(last)와 key 가 같고 at - last.at ≤ MERGE_WINDOW_MS, h.present 가 그 commit 의 결과, h.present !== h.saved 이면 present 만 바꾼다 */
export const MERGE_WINDOW_MS = 1000;

/**
 * 합칠 수 있으면 지금 칸(present)만 next 로 바꾸고, 아니면 commit(h, next) 와 같다. next === h.present 면 h 그대로.
 * last 는 바로 앞에 (합쳐서든 아니든) commit 한 태그와 그 결과 상태다 — 창은 그 at 기준으로 민다.
 * merge 없는 commit·실행 취소로 present 가 그 결과가 아니게 되거나, present 가 저장 지점이 되면 이어 붙이지 않는다.
 * 단 이 함수 혼자서는 실행 취소 뒤 다시 실행으로 같은 상태 객체가 돌아오면 합칠 수 있다 — 실행 취소·다시 실행 뒤
 * 이어 붙이기를 끊는 것(설계 결정 18)은 부르는 쪽의 일이다(과제 10 이 마지막 merge 표시를 지우고 last 를 null 로 넘긴다).
 */
export function commitMerged<S>(h: History<S>, next: S, tag: MergeTag, last: { tag: MergeTag; state: S } | null): History<S> {
  if (next === h.present) return h;
  if (!canMerge(h, tag, last)) return commit(h, next);
  return { past: h.past, present: next, future: [], base: h.base, saved: h.saved };
}

function canMerge<S>(h: History<S>, tag: MergeTag, last: { tag: MergeTag; state: S } | null): boolean {
  if (last === null || last.tag.key !== tag.key) return false;
  const gap = tag.at - last.tag.at;
  // 시각이 거꾸로 가면(gap < 0) 합치지 않는다 — 단조 시계를 쓰므로 정상 흐름에서는 생기지 않는다
  const held = tag.hold === true && last.tag.hold === true;
  if (!(gap >= 0 && (held || gap <= MERGE_WINDOW_MS))) return false;
  // 합칠 칸이 그 commit 이 만든 칸이어야 한다: 앞 칸(past)이 있고 앞으로 갈 칸이 없으며 저장 지점이 아니다
  return h.present === last.state && h.past.length > 0 && h.future.length === 0 && h.present !== h.saved;
}

/**
 * 실패한 낙관적 반영 되돌리기: h.present === expected 이고 past 가 있으면 undo 하고 future 를 비운다. 아니면 h 그대로.
 * 칸 단위로 되돌리므로 commitMerged 로 합쳐진 칸이면 합쳐진 조작 전체를 되돌린다(의도한 동작).
 */
export function rollback<S>(h: History<S>, expected: S): History<S> {
  if (h.present !== expected || h.past.length === 0) return h;
  return { ...undo(h), future: [] };
}
