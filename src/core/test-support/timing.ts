// 시험 전용: 시간 한도 시험이 부하(다른 시험·빌드가 같은 기계에서 돎)에 흔들리지 않게 여러 번 재어 가장 빠른 값을 쓴다(과제 6 검토 M3).
// 가장 빠른 값은 부하로 늘어난 몫이 가장 적은 값이다. 제곱 시간 같은 회귀는 모든 회차가 느리므로 여전히 한도를 넘는다.

/** fn 을 runs 번 돌려 가장 빠른 회차의 밀리초와 그 회차의 결과 */
export function fastest<T>(fn: () => T, runs = 5): { ms: number; out: T } {
  let best = Infinity;
  let out: T | undefined;
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    const r = fn();
    const ms = performance.now() - t0;
    if (ms < best) {
      best = ms;
      out = r;
    }
  }
  return { ms: best, out: out as T };
}
