// CRC 워커(crc-worker.ts)에 버퍼를 넘기고(transfer — 사본 없음) 값을 받는다. 워커는 처음 쓸 때 뜨고 계속 쓴다.
// 워커가 죽으면(error) 기다리던 요청을 모두 거절하고 다음 요청 때 새로 띄운다.

/** 워커 꼴(시험에서 가짜로 바꾼다) */
export interface CrcWorker {
  postMessage(message: { id: number; bytes: ArrayBuffer }, transfer: Transferable[]): void;
  onmessage: ((event: MessageEvent<{ id: number; crc: number }>) => void) | null;
  onerror: ((event: Event) => void) | null;
  terminate(): void;
}

export function createCrcClient(makeWorker: () => CrcWorker): (bytes: ArrayBuffer) => Promise<number> {
  let worker: CrcWorker | null = null;
  let nextId = 1;
  const waiting = new Map<number, { resolve: (crc: number) => void; reject: (e: unknown) => void }>();
  const start = (): CrcWorker => {
    const w = makeWorker();
    w.onmessage = (event) => {
      const { id, crc } = event.data;
      waiting.get(id)?.resolve(crc);
      waiting.delete(id);
    };
    w.onerror = () => {
      for (const p of waiting.values()) p.reject(new Error("CRC 워커가 멈췄습니다"));
      waiting.clear();
      w.terminate();
      if (worker === w) worker = null;
    };
    return w;
  };
  return (bytes) =>
    new Promise<number>((resolve, reject) => {
      worker ??= start();
      const id = nextId++;
      waiting.set(id, { resolve, reject });
      worker.postMessage({ id, bytes }, [bytes]);
    });
}

/** 브라우저의 CRC 워커. Vite 가 별도 청크로 묶도록 new URL 을 new Worker 안에 직접 적는다(engine/worker-transport.ts 와 같다) */
export function browserCrcWorker(): CrcWorker {
  return new Worker(new URL("./crc-worker.ts", import.meta.url), { type: "module" }) as unknown as CrcWorker;
}
