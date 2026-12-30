// 신호와 경주하기·고르기 기다리기(4단계 C 과제 10 수정 1 I1·m3): 약속이 끝나기 전에 신호가 끊기면 AbortError 로 거절한다. 밑의 일(공유 받기 등)은 끊지 않는다 —
// 다른 소비자가 같은 받기를 기다릴 수 있다. 리스너는 어느 쪽으로든 끝나면 뗀다.

export const abortError = (): DOMException => new DOMException("글꼴 확인을 멈췄습니다", "AbortError");

export function untilAborted<T>(p: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener("abort", onAbort, { once: true });
    p.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/** 사용자가 고를 때까지 기다린다(끊기면 null). ask 에 넘긴 resolve 를 부르면 고른 것. 어느 쪽으로든 끝나면 리스너를 뗀다 */
export function untilPicked<T>(signal: AbortSignal, ask: (resolve: (v: T | null) => void) => void): Promise<T | null> {
  return new Promise((resolve) => {
    const done = (v: T | null) => {
      signal.removeEventListener("abort", onAbort);
      resolve(v);
    };
    const onAbort = () => done(null);
    signal.addEventListener("abort", onAbort, { once: true });
    ask(done);
  });
}
