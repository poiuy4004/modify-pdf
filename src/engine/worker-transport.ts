// 실제 Web Worker 위의 통로. Node 에서는 부르지 않는다.
import type { EngineTransport } from "./client.ts";
import type { EngineResponse } from "./protocol.ts";

export function createWorkerTransport(): EngineTransport {
  // Vite 가 워커를 별도 청크로 묶으려면 new URL 을 new Worker 안에 직접 적어야 한다
  const worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  return {
    post: (req, transfer) => worker.postMessage(req, transfer),
    onMessage: (cb) => {
      worker.onmessage = (e: MessageEvent<EngineResponse>) => cb(e.data);
    },
    onCrash: (cb) => {
      worker.onerror = (e) => cb(e.message || "worker error");
      worker.onmessageerror = () => cb("messageerror");
    },
    terminate: () => worker.terminate(),
  };
}
