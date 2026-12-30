import { test } from "node:test";
import assert from "node:assert/strict";
import { readBlob } from "./read-file.ts";

function makeBlob(size: number): Blob {
  const data = new Uint8Array(size);
  for (let i = 0; i < size; i++) data[i] = i % 251;
  return new Blob([data]);
}

test("전체 바이트를 그대로 읽고 진행량은 늘기만 하며 총량에서 끝난다", async () => {
  const blob = makeBlob(500_000);
  const seen: number[] = [];
  const out = await readBlob(blob, { onProgress: (loaded) => seen.push(loaded) });
  assert.equal(out.byteLength, 500_000);
  assert.equal(out[1000], 1000 % 251);
  assert.ok(seen.length > 0);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i]! >= seen[i - 1]!);
  assert.equal(seen[seen.length - 1], 500_000);
});

test("이미 중단된 신호면 AbortError 로 거절한다", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(readBlob(makeBlob(10), { signal: controller.signal }), { name: "AbortError" });
});

test("읽는 도중 중단하면 AbortError 로 거절한다", async () => {
  const controller = new AbortController();
  const blob = makeBlob(2_000_000);
  await assert.rejects(
    readBlob(blob, { signal: controller.signal, onProgress: () => controller.abort() }),
    { name: "AbortError" },
  );
});

test("스트림이 크기보다 짧게 끝나면 오류", async () => {
  const fake = { size: 100, stream: () => new Blob([new Uint8Array(40)]).stream() } as unknown as Blob;
  await assert.rejects(readBlob(fake), /읽지 못했습니다/);
});

test("스트림이 크기보다 길면 오류", async () => {
  const fake = { size: 10, stream: () => new Blob([new Uint8Array(40)]).stream() } as unknown as Blob;
  await assert.rejects(readBlob(fake), /읽지 못했습니다/);
});
