// 시작 때 입력 중인 칸 값 비우기(5단계 C 과제 15 고침 2 — N2). 내려받기·추출·나누기가 함께 쓴다.
// 대체 글꼴을 기다리는 칸이 있으면 flushDraft 가 약속을 돌려준다 — 그 약속이 풀리기 전에는 계획·build 를 시작하지 않는다.
export type FlushDraft = () => void | boolean | Promise<boolean | void>;

/** 보내지 못했으면 false(false 를 돌려준 것만 실패 — 반환이 없는 걸이는 성공) */
export const flushedOk = (r: void | boolean): boolean => r !== false;

/** 걸이를 부르고, 동기로 끝났으면 boolean, 기다려야 하면 약속(동기 경로는 지금처럼 한 번의 끼어듦 없이 이어진다) */
export function runFlush(flush: FlushDraft | undefined): boolean | Promise<boolean> {
  const r = flush?.();
  return r instanceof Promise ? r.then(flushedOk, () => false) : flushedOk(r);
}
