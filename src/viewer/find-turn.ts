// 찾기 검색의 차례 기다리기(find-search 의 waitTurn). 두 가지를 한다:
//  1. 화면 스레드에 양보: 캐시에 담긴 쪽은 기다림 없이 이어져 마이크로태스크만으로 수천 쪽을 돌 수 있다. 일한 지
//     sliceMs 가 지나면 메시지 채널로 한 번 쉬어 입력·스크롤·그리기가 끼어들게 한다(setTimeout 0 은 중첩되면 4ms 로
//     늘어나 쪽마다 쉬면 3,000쪽에 12초가 더 든다).
//  2. 문서 영역 그리기 먼저: PDF.js 워커는 하나다. 보이는 쪽 그리기가 진행 중이거나 시작을 기다리면(page-renderer 의
//     idle() 이 거짓) 조용해질 때까지(구독) 미룬다. 계속 스크롤해 조용해지지 않아도 maxWaitMs 뒤에는 한 쪽 읽는다(굶지 않게).

/** page-renderer 의 PageRenderer 가운데 쓰는 것만 */
export interface RenderGate {
  idle(): boolean;
  subscribe(cb: () => void): () => void;
}

export interface TurnOptions {
  sliceMs?: number;
  maxWaitMs?: number;
  now?: () => number;
  /** 한 번 쉬기(기본: 메시지 채널) */
  yieldOnce?: () => Promise<void>;
}

function messageYield(): Promise<void> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => {
      ch.port1.close();
      resolve();
    };
    ch.port2.postMessage(null);
  });
}

function waitIdle(gate: RenderGate, maxWaitMs: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      unsubscribe();
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, maxWaitMs);
    const unsubscribe = gate.subscribe(() => {
      if (gate.idle()) done();
    });
    signal.addEventListener("abort", done, { once: true });
  });
}

export function createWaitTurn(getGate: () => RenderGate | null, options: TurnOptions = {}): (signal: AbortSignal) => Promise<void> {
  const { sliceMs = 8, maxWaitMs = 300, now = () => performance.now(), yieldOnce = messageYield } = options;
  let sliceStart = now();
  return async (signal) => {
    if (signal.aborted) return;
    if (now() - sliceStart >= sliceMs) {
      await yieldOnce();
      sliceStart = now();
    }
    const gate = getGate();
    if (gate !== null && !gate.idle() && !signal.aborted) {
      await waitIdle(gate, maxWaitMs, signal);
      sliceStart = now();
    }
  };
}
