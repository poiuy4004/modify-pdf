// 과제 15: CRC 워커 손잡이(crc-client.ts) — 가짜 워커
import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32 } from "../core/zip-store.ts";
import { createCrcClient, type CrcWorker } from "./crc-client.ts";

function fakeWorkers() {
  const made: Array<CrcWorker & { posted: Array<{ id: number; bytes: ArrayBuffer; transfer: Transferable[] }>; terminated: number }> = [];
  const make = () => {
    const w = {
      posted: [] as Array<{ id: number; bytes: ArrayBuffer; transfer: Transferable[] }>, terminated: 0,
      onmessage: null as CrcWorker["onmessage"], onerror: null as CrcWorker["onerror"],
      postMessage(m: { id: number; bytes: ArrayBuffer }, transfer: Transferable[]) { this.posted.push({ ...m, transfer }); },
      terminate() { this.terminated += 1; },
    };
    made.push(w);
    return w;
  };
  return { made, make };
}

test("버퍼를 transfer 로 넘기고, 워커가 돌려준 값을 id 로 짝지어 준다. 워커는 한 번만 뜬다", async () => {
  const { made, make } = fakeWorkers();
  const crc = createCrcClient(make);
  const a = new Uint8Array([1, 2, 3]).buffer;
  const p1 = crc(a);
  const p2 = crc(new Uint8Array([4]).buffer);
  assert.equal(made.length, 1);
  const w = made[0]!;
  assert.equal(w.posted[0]!.transfer[0], a, "사본이 아니라 transfer");
  w.onmessage!({ data: { id: w.posted[1]!.id, crc: 7 } } as MessageEvent<{ id: number; crc: number }>);
  w.onmessage!({ data: { id: w.posted[0]!.id, crc: crc32(new Uint8Array([1, 2, 3])) } } as MessageEvent<{ id: number; crc: number }>);
  assert.equal(await p2, 7);
  assert.equal(await p1, crc32(new Uint8Array([1, 2, 3])));
});

test("워커 오류: 기다리던 요청을 거절하고, 다음 요청에 새 워커를 띄운다", async () => {
  const { made, make } = fakeWorkers();
  const crc = createCrcClient(make);
  const p = crc(new ArrayBuffer(1));
  made[0]!.onerror!(new Event("error"));
  await assert.rejects(p);
  assert.equal(made[0]!.terminated, 1);
  void crc(new ArrayBuffer(1));
  assert.equal(made.length, 2);
});
