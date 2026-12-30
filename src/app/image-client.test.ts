// 과제 14: 그림 워커 연결(가짜 워커). 성공·거절·50MB·취소·시간 초과·워커 오류·한 번에 하나·늦은 결과.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createImageConverter, ImageOpenError, type ImageRequest, type ImageResponse, type ImageWorker } from "./image-client.ts";
import { IMAGE_EMPTY_TEXT, IMAGE_PIXELS_TEXT, IMAGE_TIMEOUT_TEXT, IMAGE_TOO_LARGE_TEXT, IMAGE_UNSUPPORTED_TEXT } from "./image-text.ts";

class FakeWorker implements ImageWorker {
  onmessage: ((event: MessageEvent<ImageResponse>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  readonly got: ImageRequest[] = [];
  terminated = false;
  postMessage(message: ImageRequest): void {
    this.got.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(r: ImageResponse): void {
    this.onmessage?.({ data: r } as MessageEvent<ImageResponse>);
  }
}

function bitmap(): ImageBitmap & { closed: number } {
  const b = { width: 2, height: 1, closed: 0, close() { b.closed++; } };
  return b as unknown as ImageBitmap & { closed: number };
}

function setup() {
  const workers: FakeWorker[] = [];
  const timers: { run: () => void; cleared: boolean }[] = [];
  const converter = createImageConverter(() => {
    const w = new FakeWorker();
    workers.push(w);
    return w;
  }, {
    setTimer: (run) => {
      const t = { run, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => void ((h as { cleared: boolean }).cleared = true),
  });
  return { converter, workers, timers };
}

const blob = (size = 10) => ({ size }) as unknown as Blob;
const tick = () => new Promise((r) => setTimeout(r, 0));
const ok = (id: number, b = bitmap()): ImageResponse => ({ id, ok: true, format: "png", bytes: new Uint8Array([1, 2]).buffer, width: 2, height: 1, bitmap: b, downscaledFrom: null });

test("성공: 워커가 준 바이트·bitmap 으로 ImagePayload 를 만든다", async () => {
  const { converter, workers } = setup();
  const p = converter.convert(blob(), { removeWhite: true });
  await tick();
  assert.equal(workers.length, 1);
  assert.equal(workers[0]!.got[0]!.removeWhite, true);
  const b = bitmap();
  workers[0]!.reply(ok(workers[0]!.got[0]!.id, b));
  const r = await p;
  assert.deepEqual(r.payload, { format: "png", bytes: new Uint8Array([1, 2]), width: 2, height: 1 });
  assert.equal(r.bitmap, b);
  assert.equal(r.downscaledFrom, null);
  assert.equal(r.backdropUncertain, undefined);
});

test("바탕을 믿지 못했다는 표시(backdropUncertain)를 그대로 넘긴다(과제 17 수정 3회차)", async () => {
  const { converter, workers } = setup();
  const p = converter.convert(blob(), { removeWhite: true });
  await tick();
  workers[0]!.reply({ ...ok(workers[0]!.got[0]!.id), backdropUncertain: true } as ImageResponse);
  assert.equal((await p).backdropUncertain, true);
});

test("50MB 넘는 파일은 워커에 보내지 않고 too-large", async () => {
  const { converter, workers } = setup();
  await assert.rejects(converter.convert(blob(50 * 1024 * 1024 + 1), { removeWhite: false }), (e: unknown) => e instanceof ImageOpenError && e.reason === "too-large" && e.message === IMAGE_TOO_LARGE_TEXT);
  assert.equal(workers.length, 0);
});

test("워커의 거절 까닭을 화면 문구로: unsupported, too-many-pixels", async () => {
  const { converter, workers } = setup();
  const a = converter.convert(blob(), { removeWhite: false });
  await tick();
  workers[0]!.reply({ id: workers[0]!.got[0]!.id, ok: false, reason: "unsupported" });
  await assert.rejects(a, (e: unknown) => e instanceof ImageOpenError && e.message === IMAGE_UNSUPPORTED_TEXT);
  const b = converter.convert(blob(), { removeWhite: false });
  await tick();
  workers[0]!.reply({ id: workers[0]!.got[1]!.id, ok: false, reason: "too-many-pixels" });
  await assert.rejects(b, (e: unknown) => e instanceof ImageOpenError && e.reason === "too-large" && e.message === IMAGE_PIXELS_TEXT);
});

test("한 번에 하나: 뒤 요청은 앞 요청이 끝난 뒤에 워커로 간다", async () => {
  const { converter, workers } = setup();
  const a = converter.convert(blob(), { removeWhite: false });
  const b = converter.convert(blob(), { removeWhite: false });
  await tick();
  assert.equal(workers[0]!.got.length, 1);
  workers[0]!.reply(ok(workers[0]!.got[0]!.id));
  await a;
  await tick();
  assert.equal(workers[0]!.got.length, 2);
  workers[0]!.reply(ok(workers[0]!.got[1]!.id));
  await b;
});

test("취소: 워커를 끝내고 AbortError. 다음 요청은 새 워커. 늦게 온 결과의 bitmap 은 닫는다", async () => {
  const { converter, workers, timers } = setup();
  const ac = new AbortController();
  const a = converter.convert(blob(), { removeWhite: false }, ac.signal);
  await tick();
  ac.abort();
  await assert.rejects(a, (e: unknown) => e instanceof DOMException && e.name === "AbortError");
  assert.equal(workers[0]!.terminated, true);
  assert.equal(timers[0]!.cleared, true);
  const late = bitmap();
  workers[0]!.reply(ok(workers[0]!.got[0]!.id, late));
  assert.equal(late.closed, 1);
  const b = converter.convert(blob(), { removeWhite: false });
  await tick();
  assert.equal(workers.length, 2);
  workers[1]!.reply(ok(workers[1]!.got[0]!.id));
  await b;
});

test("이미 취소된 신호면 워커에 보내지 않는다", async () => {
  const { converter, workers } = setup();
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(converter.convert(blob(), { removeWhite: false }, ac.signal), (e: unknown) => e instanceof DOMException && e.name === "AbortError");
  assert.equal(workers.length, 0);
});

test("시간 초과: 워커를 끝내고 시간 초과 문구", async () => {
  const { converter, workers, timers } = setup();
  const a = converter.convert(blob(), { removeWhite: false });
  await tick();
  timers[0]!.run();
  await assert.rejects(a, (e: unknown) => e instanceof ImageOpenError && e.message === IMAGE_TIMEOUT_TEXT);
  assert.equal(workers[0]!.terminated, true);
});

test("워커 오류(메모리 부족 등): damaged, 다음 요청은 새 워커", async () => {
  const { converter, workers } = setup();
  const a = converter.convert(blob(), { removeWhite: false });
  await tick();
  workers[0]!.onerror?.({} as Event);
  await assert.rejects(a, (e: unknown) => e instanceof ImageOpenError && e.reason === "damaged");
  const b = converter.convert(blob(), { removeWhite: false });
  await tick();
  assert.equal(workers.length, 2);
  workers[1]!.reply(ok(workers[1]!.got[0]!.id));
  await b;
});

test("dispose: 기다리던 요청을 AbortError 로 끝내고 워커를 끝낸다", async () => {
  const { converter, workers } = setup();
  const a = converter.convert(blob(), { removeWhite: false });
  await tick();
  converter.dispose();
  await assert.rejects(a, (e: unknown) => e instanceof DOMException && e.name === "AbortError");
  assert.equal(workers[0]!.terminated, true);
});

test("과제 17: 화소 상한(maxPixels)을 워커에 함께 보낸다 — 없으면 보내지 않는다", async () => {
  const { converter, workers } = setup();
  const a = converter.convert(blob(), { removeWhite: true, maxPixels: 4_000_000 });
  await tick();
  assert.equal(workers[0]!.got[0]!.maxPixels, 4_000_000);
  workers[0]!.reply(ok(workers[0]!.got[0]!.id));
  await a;
  const b = converter.convert(blob(), { removeWhite: false });
  await tick();
  assert.equal(Object.hasOwn(workers[0]!.got[1]!, "maxPixels"), false);
  workers[0]!.reply(ok(workers[0]!.got[1]!.id));
  await b;
});

test("과제 17: 흰 바탕을 지우니 남는 것이 없음(empty) → ImageOpenError(empty, 그 문구)", async () => {
  const { converter, workers } = setup();
  const p = converter.convert(blob(), { removeWhite: true });
  await tick();
  workers[0]!.reply({ id: workers[0]!.got[0]!.id, ok: false, reason: "empty" });
  await assert.rejects(p, (e: unknown) => e instanceof ImageOpenError && e.reason === "empty" && e.message === IMAGE_EMPTY_TEXT);
});
