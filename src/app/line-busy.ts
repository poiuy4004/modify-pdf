// 엔진을 기다리는 줄 일의 바쁨(4단계 B 과제 8 — 줄 층의 서식 바꾸기·[원래대로] 되돌리기 연쇄). 같은 줄의 두 번째 실행을 흐름에서 막고,
// 화면(과제 10)이 컨트롤을 즉시 aria-disabled 로 보이게 바쁨을 알린다(스피너의 지연·유지는 화면의 useDelayGate 가 맡는다).
import type { PageId } from "../core/doc-state.ts";

export interface LineBusy {
  /** 그 줄의 일이 진행 중인가 */
  has(page: PageId, line: number): boolean;
  /** 바쁨이 바뀔 때(시작·끝) 알린다 */
  subscribe(listener: () => void): () => void;
  /**
   * 그 줄이 한가하면 바쁨으로 적고(부르는 즉시 — 알림도 즉시) work 를 돌려 끝나면(성공·실패 모두) 푼다. 바쁘면 work 를 부르지 않고
   * whenBusy(진행 중인 일)를 돌려준다
   */
  run<T>(page: PageId, line: number, work: () => Promise<T>, whenBusy: (inflight: Promise<unknown>) => Promise<T>): Promise<T>;
}

export function createLineBusy(): LineBusy {
  const inflight = new Map<string, Promise<unknown>>();
  const listeners = new Set<() => void>();
  const keyOf = (page: PageId, line: number) => `${page}\u0000${line}`;
  const notify = () => {
    for (const cb of [...listeners]) cb();
  };
  return {
    has: (page, line) => inflight.has(keyOf(page, line)),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    run(page, line, work, whenBusy) {
      const key = keyOf(page, line);
      const now = inflight.get(key);
      if (now !== undefined) return whenBusy(now);
      let done!: () => void;
      const gate = new Promise<void>((r) => { done = r; });
      inflight.set(key, gate);
      notify();
      const finish = () => {
        inflight.delete(key);
        done();
        notify();
      };
      const p = (async () => work())();
      p.then(finish, finish);
      return p;
    },
  };
}
