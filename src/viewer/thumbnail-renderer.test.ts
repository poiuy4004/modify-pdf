import { test } from "node:test";
import assert from "node:assert/strict";
import { createThumbnailRenderer, type RenderGate, type ThumbRequest } from "./thumbnail-renderer.ts";
import { CancelError, fakeRenderDeps, flush } from "./test-support/fake-render-deps.ts";
import { START_SETTLE_MS, createPageRenderer } from "./page-renderer.ts";

function fakeGate(idle = true, held: string[] = []) {
  const listeners = new Set<() => void>();
  const gate = {
    isIdle: idle,
    held: new Set(held),
    idle: () => gate.isIdle,
    holds: (p: string) => gate.held.has(p),
    subscribe(cb: () => void) {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    set(v: boolean) {
      gate.isIdle = v;
      for (const cb of [...listeners]) cb();
    },
    listeners,
  };
  return gate satisfies RenderGate;
}

function setup(limit?: number, pixelBudget?: number) {
  const fake = fakeRenderDeps();
  const failed: string[] = [];
  const thumbs = createThumbnailRenderer(fake.resolve, fake.deps, { onFailed: (p) => failed.push(p), limit, pixelBudget });
  return { ...fake, thumbs, failed };
}

/** 쪽 주소는 번호를 글자로 쓴 PageId, 목록 순번은 그 번호 */
const req = (wanted: number[], scale: number | null = 0.2, center = wanted[0] ?? 0): ThumbRequest => ({
  wanted: wanted.map(String),
  scaleOf: () => scale,
  dpr: 2,
  center,
  positionOf: (p) => Number(p),
});

test("문서 영역(관문)이 없으면 시작하지 않고, 조용한 관문이 오면 보이는 것 가운데 하나만 시작한다", () => {
  const { thumbs, renders } = setup();
  thumbs.update(req([0, 1, 2]));
  assert.equal(renders.length, 0);
  thumbs.setGate(fakeGate(true));
  assert.deepEqual(renders.map((r) => [r.page, r.scale, r.dpr]), [[0, 0.2, 2]]);
});

test("하나가 끝나면 다음을 차례로 그리고, 끝난 쪽의 PDF.js 자원은 문서 영역이 들고 있지 않을 때만 정리한다", async () => {
  const { thumbs, renders, cleaned } = setup();
  thumbs.setGate(fakeGate(true, ["1"]));
  thumbs.update(req([0, 1, 2]));
  renders[0]?.resolve();
  await flush();
  assert.notEqual(thumbs.view("0").canvas, null);
  assert.deepEqual(renders.map((r) => r.page), [0, 1]);
  renders[1]?.resolve();
  await flush();
  assert.deepEqual(renders.map((r) => r.page), [0, 1, 2]);
  assert.deepEqual(cleaned, [0]); // 1쪽은 문서 영역이 들고 있다
});

test("문서 영역이 바쁘면 다음 썸네일을 시작하지 않다가, 조용해지면 이어 간다", async () => {
  const { thumbs, renders } = setup();
  const gate = fakeGate(true);
  thumbs.setGate(gate);
  thumbs.update(req([0, 1]));
  gate.set(false);
  renders[0]?.resolve();
  await flush();
  assert.equal(renders.length, 1);
  gate.set(true);
  assert.deepEqual(renders.map((r) => r.page), [0, 1]);
});

test("보이지 않게 된 썸네일의 그리기는 취소하고, 새로 보이는 것을 시작한다", () => {
  const { thumbs, renders } = setup();
  thumbs.setGate(fakeGate(true));
  thumbs.update(req([0, 1]));
  thumbs.update(req([40, 41]));
  assert.equal(renders[0]?.cancelled, true);
  assert.deepEqual(renders.map((r) => r.page), [0, 40]);
  // 다시 보이면 처음부터 그린다(취소한 칸이 남아 막지 않는다)
  thumbs.update(req([0]));
  assert.deepEqual(renders.map((r) => r.page), [0, 40, 0]);
});

test("그린 썸네일은 화면 밖으로 나가도 두고, 한도를 넘으면 먼 것부터 버린다", async () => {
  const { thumbs, renders } = setup(2);
  thumbs.setGate(fakeGate(true));
  for (const p of [0, 1, 2]) {
    thumbs.update(req([p]));
    renders.at(-1)?.resolve();
    await flush();
  }
  assert.notEqual(thumbs.view("1").canvas, null);
  assert.notEqual(thumbs.view("2").canvas, null);
  assert.equal(thumbs.view("0").canvas, null); // 2쪽 기준 가장 먼 0쪽을 버렸다
});

test("실패하면 실패 표시와 알림, 저절로 다시 그리지 않고 다시 시도하면 그린다", async () => {
  const { thumbs, renders, failed } = setup();
  thumbs.setGate(fakeGate(true));
  thumbs.update(req([0]));
  renders[0]?.reject(new Error("깨진 쪽"));
  await flush();
  assert.equal(thumbs.view("0").failed, true);
  assert.deepEqual(failed, ["0"]);
  thumbs.update(req([0]));
  assert.equal(renders.length, 1);
  thumbs.retry("0");
  assert.equal(renders.length, 2);
  assert.equal(thumbs.view("0").failed, false);
});

test("PDF.js 가 스스로 취소한 그리기는 실패가 아니고 다시 그린다", async () => {
  const { thumbs, renders, failed } = setup();
  thumbs.setGate(fakeGate(true));
  thumbs.update(req([0]));
  renders[0]?.reject(new CancelError("cancelled"));
  await flush();
  assert.deepEqual(failed, []);
  assert.equal(renders.length, 2);
});

test("크기를 모르는 쪽(배율 null)은 그리지 않고, 배율이 바뀌면 다시 그린다", async () => {
  const { thumbs, renders } = setup();
  thumbs.setGate(fakeGate(true));
  thumbs.update(req([0], null));
  assert.equal(renders.length, 0);
  thumbs.update(req([0], 0.2));
  renders[0]?.resolve();
  await flush();
  thumbs.update(req([0], 0.3));
  assert.deepEqual(renders.map((r) => r.scale), [0.2, 0.3]);
});

test("닫힌 문서·destroy 뒤에는 시작하지 않고, 관문 구독을 푼다", async () => {
  const { thumbs, renders, doc } = setup();
  const gate = fakeGate(false);
  thumbs.setGate(gate);
  thumbs.update(req([0]));
  doc.loadingTask.destroyed = true;
  gate.set(true);
  assert.equal(renders.length, 0);
  thumbs.destroy();
  assert.equal(gate.listeners.size, 0);
});

test("실제 문서 영역 관리자를 관문으로: 바쁨으로 멈춘 썸네일은 시계가 할 일 없이 끝나 조용해지면 이어 간다", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { thumbs, renders, resolve, deps } = setup();
  const doc = createPageRenderer(resolve, deps);
  const docReq = (wanted: number[]) => ({ wanted: wanted.map(String), visible: wanted.map(String), scale: 1, dpr: 1 });
  doc.update(docReq([0]));
  renders[0]?.resolve();
  await flush();
  thumbs.setGate(doc);
  thumbs.update(req([0, 1]));
  assert.deepEqual(renders.slice(1).map((r) => [r.page, r.scale]), [[0, 0.2]]);
  doc.update(docReq([0, 1])); // 문서 영역이 시계를 건다(바쁨)
  doc.update(docReq([0])); // 120ms 안에 원래대로
  renders[1]?.resolve(); // 진행 중이던 썸네일이 끝난다 — 관문이 바빠 다음을 시작하지 않는다
  await flush();
  assert.equal(renders.length, 2);
  t.mock.timers.tick(START_SETTLE_MS);
  assert.deepEqual(renders.slice(2).map((r) => [r.page, r.scale]), [[1, 0.2]]);
  doc.destroy();
});

test("그린 썸네일 캔버스의 화소 합이 예산을 넘으면 개수 한도 안이어도 먼 것부터 버린다", async () => {
  const { thumbs, renders } = setup(300, 250); // 가짜 캔버스는 10×10 = 100화소 → 둘까지
  thumbs.setGate(fakeGate(true));
  for (const p of [0, 1, 2]) {
    thumbs.update(req([p]));
    renders.at(-1)?.resolve();
    await flush();
  }
  assert.equal(thumbs.view("0").canvas, null);
  assert.notEqual(thumbs.view("1").canvas, null);
  assert.notEqual(thumbs.view("2").canvas, null);
});

test("순서만 바뀌면 그린 썸네일을 다시 그리지 않고, 회전이 바뀐 썸네일은 옛 그림을 바로 버리고 다시 그린다", async () => {
  const { thumbs, renders, rotations } = setup();
  thumbs.setGate(fakeGate(true));
  thumbs.update(req([0, 1]));
  renders[0]?.resolve();
  await flush();
  renders[1]?.resolve();
  await flush();
  assert.equal(renders.length, 2);
  thumbs.update({ ...req([1, 0]), positionOf: (p) => (p === "1" ? 0 : 1) });
  assert.equal(renders.length, 2, "순서만 바뀜");
  rotations.set("0", 90);
  thumbs.update(req([0, 1]));
  assert.equal(thumbs.view("0").canvas, null, "옛 그림을 늘려 보이지 않는다");
  assert.notEqual(thumbs.view("1").canvas, null);
  assert.equal(renders.length, 3);
  assert.equal(renders[2]?.src.rotation, 90);
});

test("그릴 수 없게 된 쪽(지운 쪽·빈 쪽·놓인 원본 — resolve 가 null)의 그린 썸네일은 다음 계획 때 놓는다", async () => {
  const { thumbs, renders, blank, canvases } = setup();
  thumbs.setGate(fakeGate(true));
  thumbs.update(req([0, 1]));
  renders[0]?.resolve();
  await flush();
  renders[1]?.resolve();
  await flush();
  blank.add("0"); // 0 이 사라졌다
  thumbs.update(req([1]));
  assert.equal(canvases[0]?.width, 0);
  assert.equal(thumbs.view("0").canvas, null);
});

test("forget: 그 원본의 썸네일을 정리(getPage) 없이 놓고, 닫힌 원본 문서에는 아무것도 부르지 않는다", async () => {
  const { thumbs, renders, pdfB, docB, canvases, cleaned, closedTouches } = setup();
  const gate = fakeGate(true);
  thumbs.setGate(gate);
  thumbs.update({ ...req([]), wanted: ["b:0", "b:1"], positionOf: (p) => (p === "b:0" ? 0 : 1) });
  renders[0]?.resolve(); // 다 그린 뒤 정리(cleaned)는 한 번 — 닫히기 전
  await flush();
  const before = cleaned.length;
  thumbs.forget(thumbs.idsOn(pdfB));
  assert.equal(renders[1]?.cancelled, true);
  assert.ok(canvases.every((c) => c.width === 0));
  assert.equal(cleaned.length, before);
  docB.loadingTask.destroyed = true;
  thumbs.update(req([0]));
  gate.set(true);
  await flush();
  thumbs.destroy();
  assert.deepEqual(closedTouches, []);
});

// 3단계 과제 9: 썸네일도 같은 원천(미리보기)으로 그리고, 내용 판이 바뀌면 refresh 로 옛 그림을 둔 채 다시 그린다
test("refresh: 내용 판이 바뀐 썸네일은 옛 그림을 두고 다시 그린다", async () => {
  const { thumbs, renders, contents } = setup();
  thumbs.setGate(fakeGate(true));
  thumbs.update(req([0]));
  renders[0]?.resolve();
  await flush();
  const before = thumbs.view("0").canvas;
  contents.set("0", "7");
  thumbs.refresh();
  assert.equal(renders.length, 2);
  assert.equal(renders[1]?.src.content, "7");
  assert.equal(thumbs.view("0").canvas, before);
  renders[1]?.resolve();
  await flush();
  assert.equal(thumbs.view("0").src?.content, "7");
});
