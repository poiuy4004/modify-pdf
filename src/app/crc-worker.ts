// 나누기(과제 15)의 CRC-32 를 메인 스레드 밖에서 센다(50MB 면 메인 스레드가 약 90ms 멈춘다 — addenda 과제 15).
// 받는 것: { id, bytes(transfer 된 ArrayBuffer) }, 주는 것: { id, crc }. 버퍼는 세고 나면 버린다.
import { crc32 } from "../core/zip-store.ts";

interface CrcRequest {
  id: number;
  bytes: ArrayBuffer;
}

const ctx = self as unknown as DedicatedWorkerGlobalScope;

ctx.onmessage = (event: MessageEvent<CrcRequest>) => {
  const { id, bytes } = event.data;
  ctx.postMessage({ id, crc: crc32(new Uint8Array(bytes)) });
};
