// 실패해도 화면 흐름을 멈추면 안 되는 정리 호출(쪽 자원 정리 등)을 감싼다. 동기 예외와 거절된 약속을 모두 삼키고,
// 개발 모드에서만 console.warn 으로 남긴다(빌드에서는 조용히). Node 시험에서는 import.meta.env 가 없다.
export function safely(what: string, fn: () => unknown): void {
  try {
    const result = fn();
    if (result instanceof Promise) result.catch((e: unknown) => devWarn(what, e));
  } catch (e) {
    devWarn(what, e);
  }
}

function devWarn(what: string, e: unknown): void {
  if (import.meta.env?.DEV) console.warn(`[무시한 오류] ${what}:`, e);
}
