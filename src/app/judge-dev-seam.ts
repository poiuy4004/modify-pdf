// 개발 빌드 전용 이음매(4단계 C 과제 13 — 네 상태의 오류 확인): 주소에 ?judge-fail=N 이 있으면 판정 워커 띄우기를 처음 N 번 실패시킨다.
// 실패 워커는 첫 일을 받자마자 error 사건을 낸다(스크립트를 싣지 못한 워커와 같은 꼴 — 클라이언트는 "워커가 멈췄습니다"로 받는다).
// browserJudgeWorker(judge-client.ts)가 import.meta.env.DEV 일 때만 부른다 — 빌드에서는 DEV 가 false 로 바뀌어 이 모듈째 빠진다(빌드 결과로 확인).

/** 주소 검색 글에서 실패시킬 횟수(양의 정수가 아니면 0) */
export function devJudgeFailures(search: string): number {
  const v = new URLSearchParams(search).get("judge-fail");
  const n = v === null || !/^\d+$/.test(v) ? 0 : Number(v);
  return Number.isSafeInteger(n) ? n : 0;
}

/** 띄우자마자(첫 일을 받으면) 오류를 내는 워커. terminate 뒤에는 내지 않는다 */
function failingWorker(): Worker {
  let dead = false;
  const w = {
    onmessage: null, onmessageerror: null,
    onerror: null as ((e: Event) => void) | null,
    terminate: () => void (dead = true),
    postMessage: () => void setTimeout(() => void (!dead && w.onerror?.(new Event("error"))), 0),
  };
  return w as unknown as Worker;
}

/** 처음 failures 번은 실패 워커, 그 뒤는 real() */
export function devJudgeSpawn(failures: number, real: () => Worker): () => Worker {
  let left = failures;
  return () => (left-- > 0 ? failingWorker() : real());
}
