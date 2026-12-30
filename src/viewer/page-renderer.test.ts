import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { START_SETTLE_MS, createPageRenderer, type RenderRequest } from "./page-renderer.ts";
import { CancelError, fakeRenderDeps, flush } from "./test-support/fake-render-deps.ts";

function setup(t: TestContext, opts: { cleanupThrows?: boolean } = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fake = fakeRenderDeps(opts);
  const failed: string[] = [];
  const renderer = createPageRenderer(fake.resolve, fake.deps, { onFailed: (p) => failed.push(p) });
  let notified = 0;
  renderer.subscribe(() => notified++);
  return { ...fake, renderer, failed, notified: () => notified };
}

/** 쪽 주소는 번호를 글자로 쓴 PageId. 보이는 쪽은 first~last */
const req = (wanted: number[], first: number, last: number): RenderRequest => {
  const visible: string[] = [];
  for (let p = first; p <= last; p++) visible.push(String(p));
  return { wanted: wanted.map(String), visible, scale: 1, dpr: 1 };
};

test("처음 요청은 바로 그리고, 다 그리면 캔버스를 보인다", async (t) => {
  const { renderer, renders } = setup(t);
  renderer.update(req([0, 1], 0, 0));
  assert.deepEqual(renders.map((r) => r.page), [0, 1]);
  renders[0]?.resolve();
  await flush();
  assert.notEqual(renderer.view("0").canvas, null);
  assert.equal(renderer.view("0").failed, false);
});

test("실패하면 실패 표시와 알림, 다시 시도하면 바로 다시 그린다", async (t) => {
  const { renderer, renders, failed } = setup(t);
  renderer.update(req([0], 0, 0));
  renders[0]?.reject(new Error("깨진 쪽"));
  await flush();
  assert.equal(renderer.view("0").failed, true);
  assert.deepEqual(failed, ["0"]);
  renderer.retry("0");
  assert.equal(renders.length, 2);
  assert.equal(renderer.view("0").failed, false);
});

test("두 번째부터의 새 그리기는 START_SETTLE_MS 뒤 그때의 범위로 시작한다", (t) => {
  const { renderer, renders } = setup(t);
  renderer.update(req([0], 0, 0));
  renderer.update(req([4, 5], 5, 5));
  renderer.update(req([7, 8], 8, 8));
  assert.equal(renders.length, 1);
  t.mock.timers.tick(START_SETTLE_MS);
  assert.deepEqual(renders.slice(1).map((r) => r.page), [8, 7]);
});

test("닫힌 문서에서 정리 호출이 동기로 던져도 destroy 는 던지지 않는다", (t) => {
  const { doc, renderer, renders } = setup(t, { cleanupThrows: true });
  renderer.update(req([0, 1], 0, 0));
  doc.loadingTask.destroyed = true;
  assert.doesNotThrow(() => renderer.destroy());
  assert.equal(renders.every((r) => r.cancelled), true);
});

test("범위 밖으로 나갈 때 정리 호출이 던져도 update 는 던지지 않는다", (t) => {
  const { renderer } = setup(t, { cleanupThrows: true });
  renderer.update(req([0, 1], 0, 0));
  assert.doesNotThrow(() => renderer.update(req([10, 11], 10, 10)));
});

test("문서가 닫혀 끝난 그리기(취소 예외든 다른 오류든)는 실패 표시를 만들지 않는다", async (t) => {
  const { doc, renderer, renders, failed } = setup(t);
  renderer.update(req([0, 1], 0, 0));
  doc.loadingTask.destroyed = true;
  renders[0]?.reject(new CancelError("Rendering cancelled, page 1"));
  renders[1]?.reject(new TypeError("Cannot read properties of null"));
  await flush();
  assert.equal(renderer.view("0").failed, false);
  assert.equal(renderer.view("1").failed, false);
  assert.deepEqual(failed, []);
});

test("문서가 열린 채 PDF.js 가 스스로 취소한 그리기는 실패가 아니고, 다음 요청 때 다시 그린다", async (t) => {
  const { renderer, renders, failed } = setup(t);
  renderer.update(req([0], 0, 0));
  renders[0]?.reject(new CancelError("cancelled"));
  await flush();
  assert.equal(renderer.view("0").failed, false);
  assert.deepEqual(failed, []);
  t.mock.timers.tick(START_SETTLE_MS);
  assert.equal(renders.length, 2);
});

test("destroy 뒤 늦게 온 완료·실패·시계는 아무 상태도 바꾸지 않는다", async (t) => {
  const { renderer, renders, failed, notified } = setup(t);
  renderer.update(req([0], 0, 0));
  renderer.update(req([0, 1], 0, 1)); // 1쪽은 시계를 기다린다
  renderer.destroy();
  const before = notified();
  renders[0]?.resolve();
  t.mock.timers.tick(START_SETTLE_MS * 2);
  await flush();
  assert.equal(renders.length, 1);
  assert.equal(renderer.view("0").canvas, null);
  assert.deepEqual(failed, []);
  assert.equal(notified(), before);
  renderer.update(req([3], 3, 3));
  assert.equal(renders.length, 1);
});

test("문서가 닫힌 뒤(destroy 전)에 온 update·완료는 버린다", async (t) => {
  const { doc, renderer, renders } = setup(t);
  renderer.update(req([0], 0, 0));
  doc.loadingTask.destroyed = true;
  renders[0]?.resolve();
  await flush();
  assert.equal(renderer.view("0").canvas, null);
  renderer.update(req([5], 5, 5));
  t.mock.timers.tick(START_SETTLE_MS);
  assert.equal(renders.length, 1);
});

test("한 번도 그리지 않고 닫힌 렌더러의 첫 요청도 버린다", (t) => {
  const { renderer, renders } = setup(t);
  renderer.destroy();
  renderer.update(req([0], 0, 0));
  assert.equal(renders.length, 0);
});

test("idle: 첫 요청 전·그리는 중·시작 대기 중에는 거짓, 다 그리면 참. holds 는 칸을 들고 있는 쪽", async (t) => {
  const { renderer, renders } = setup(t);
  assert.equal(renderer.idle(), false); // 아직 요청이 없다(처음 맞춤 전) — 썸네일이 첫 쪽보다 먼저 그리지 않게
  renderer.update(req([0], 0, 0));
  assert.equal(renderer.idle(), false);
  assert.equal(renderer.holds("0"), true);
  renders[0]?.resolve();
  await flush();
  assert.equal(renderer.idle(), true);
  renderer.update(req([0, 1], 0, 1)); // 1쪽은 시계를 기다린다
  assert.equal(renderer.idle(), false);
  t.mock.timers.tick(START_SETTLE_MS);
  renders[1]?.resolve();
  await flush();
  assert.equal(renderer.idle(), true);
  renderer.update(req([5], 5, 5));
  assert.equal(renderer.holds("0"), false);
});

test("idle: destroy 한 관리자는 거짓", async (t) => {
  const { renderer, renders } = setup(t);
  renderer.update(req([0], 0, 0));
  renders[0]?.resolve();
  await flush();
  renderer.destroy();
  assert.equal(renderer.idle(), false);
});

test("idle: 시계가 할 일 없이 끝나 조용해지면 구독자에게 한 번 알린다", async (t) => {
  const { renderer, renders, notified } = setup(t);
  renderer.update(req([0], 0, 0));
  renders[0]?.resolve();
  await flush();
  renderer.update(req([0, 1], 0, 1)); // 1쪽이 시계를 건다
  renderer.update(req([0], 0, 0)); // 120ms 안에 범위가 돌아온다(관성 되튐)
  assert.equal(renderer.idle(), false);
  const before = notified();
  t.mock.timers.tick(START_SETTLE_MS);
  assert.equal(renderer.idle(), true);
  assert.equal(notified(), before + 1);
});

test("idle: 첫 요청에 그릴 쪽이 없어도 조용해졌음을 알린다", (t) => {
  const { renderer, notified } = setup(t);
  renderer.update({ wanted: [], visible: [], scale: 1, dpr: 1 });
  assert.equal(renderer.idle(), true);
  assert.equal(notified(), 1);
});

test("idle 이 바뀌는 모든 경로(완료·실패·취소·스스로 취소·시계·범위 비움·다시 시도·닫힘)에서 구독자가 바뀐 값을 본다", async (t) => {
  const { doc, renderer, renders } = setup(t);
  let seen = renderer.idle();
  renderer.subscribe(() => (seen = renderer.idle()));
  const step = async (name: string, act: () => void) => {
    act();
    await flush();
    assert.equal(seen, renderer.idle(), `${name} 뒤 알림 없이 idle 이 바뀌었다`);
  };
  await step("첫 요청", () => renderer.update(req([0], 0, 0)));
  await step("완료", () => renders[0]?.resolve());
  await step("시계 걸기", () => renderer.update(req([0, 1], 0, 1)));
  await step("시계 경과", () => t.mock.timers.tick(START_SETTLE_MS));
  await step("실패", () => renders[1]?.reject(new Error("깨진 쪽")));
  await step("다시 시도", () => renderer.retry("1"));
  await step("범위 밖 취소", () => renderer.update(req([0], 0, 0)));
  await step("범위 비움 뒤 시계", () => {
    renderer.update(req([0, 2], 0, 2));
    renderer.update(req([], 0, 0));
    t.mock.timers.tick(START_SETTLE_MS);
  });
  await step("다시 그리기", () => {
    renderer.update(req([3], 3, 3));
    t.mock.timers.tick(START_SETTLE_MS);
  });
  await step("스스로 취소", () => renders.at(-1)?.reject(new CancelError("cancelled")));
  await step("스스로 취소 뒤 시계", () => t.mock.timers.tick(START_SETTLE_MS));
  await step("완료 2", () => renders.at(-1)?.resolve());
  renderer.destroy(); // destroy: idle 은 거짓(알리지 않는다 — 구독자도 모두 떼어진다)
  assert.equal(renderer.idle(), false);
});

test("순서만 바뀐 요청: 그린 쪽을 다시 그리지 않는다", async (t) => {
  const { renderer, renders } = setup(t);
  renderer.update({ wanted: ["x", "y"], visible: ["x", "y"], scale: 1, dpr: 1 });
  assert.equal(renders.length, 2);
  renders.forEach((r) => r.resolve());
  await flush();
  renderer.update({ wanted: ["y", "x"], visible: ["y", "x"], scale: 1, dpr: 1 });
  t.mock.timers.tick(START_SETTLE_MS);
  assert.equal(renders.length, 2);
  assert.notEqual(renderer.view("x").canvas, null);
});

test("회전이 바뀐 쪽만 다시 그린다: 그동안 그 쪽은 그림 없음(스켈레톤), 다른 쪽은 그대로", async (t) => {
  const { renderer, renders, rotations } = setup(t);
  const both = { wanted: ["x", "y"], visible: ["x", "y"], scale: 1, dpr: 1 };
  renderer.update(both);
  renders.forEach((r) => r.resolve());
  await flush();
  rotations.set("x", 90);
  renderer.update({ ...both });
  assert.equal(renderer.view("x").canvas, null, "옛 그림을 늘려 보이지 않는다");
  assert.equal(renderer.view("x").failed, false);
  assert.notEqual(renderer.view("y").canvas, null);
  assert.equal(renderer.busy(), true);
  t.mock.timers.tick(START_SETTLE_MS);
  assert.equal(renders.length, 3);
  assert.equal(renders[2]?.src.rotation, 90);
  renders[2]?.resolve();
  await flush();
  assert.equal(renderer.view("x").rotation, 90);
});

test("그릴 수 없는 쪽(resolve 가 null)은 요청에 있어도 그리지 않고, 바쁨·실패로 세지 않는다", async (t) => {
  const { renderer, renders, blank, failed } = setup(t);
  blank.add("blank-1");
  renderer.update({ wanted: ["0", "blank-1"], visible: ["0", "blank-1"], scale: 1, dpr: 1 });
  assert.deepEqual(renders.map((r) => r.page), [0]);
  renders[0]?.resolve();
  await flush();
  assert.equal(renderer.busy(), false);
  assert.equal(renderer.idle(), true);
  assert.deepEqual(failed, []);
});

test("forget: 그 쪽의 캔버스를 놓고 진행 중이면 취소한다. 그 뒤 닫힌 원본 문서에는 그리기·정리(getPage)가 가지 않는다", async (t) => {
  const { renderer, renders, canvases, docB, pdfB, closedTouches, cleaned } = setup(t);
  renderer.update({ wanted: ["b:0", "b:1", "0"], visible: ["b:0", "b:1", "0"], scale: 1, dpr: 1 });
  renders[0]?.resolve(); // b:0 은 다 그렸고 b:1 은 그리는 중
  await flush();
  assert.deepEqual(renderer.idsOn(pdfB).sort(), ["b:0", "b:1"]);
  renderer.forget(renderer.idsOn(pdfB));
  assert.equal(renders[1]?.cancelled, true);
  assert.equal(canvases[0]?.width, 0, "다 그린 캔버스를 놓았다");
  assert.equal(canvases[1]?.width, 0, "그리던 캔버스를 놓았다");
  assert.equal(renderer.view("b:0").canvas, null);
  assert.deepEqual(cleaned, [], "forget 은 PDF.js 쪽 정리(getPage)를 부르지 않는다");
  docB.loadingTask.destroyed = true; // 그다음 문서를 닫는다
  renderer.update({ wanted: ["0"], visible: ["0"], scale: 1, dpr: 1 });
  t.mock.timers.tick(START_SETTLE_MS);
  renderer.destroy();
  await flush();
  assert.deepEqual(closedTouches, []);
});

// 3단계 과제 9: 그림 키에 내용 판 — 미리보기가 준비돼 그릴 곳의 내용 판이 바뀌면 refresh 로 바로(시계 없이) 다시 그린다.
// 옛 그림은 새 그림이 올 때까지 둔다(회전이 같아 놓지 않는다)
test("refresh: 내용 판이 바뀐 쪽을 옛 그림을 둔 채 바로 다시 그리고, 다 그리면 새 원천의 그림으로 바뀐다", async (t) => {
  const { renderer, renders, contents } = setup(t);
  renderer.update(req([0], 0, 0));
  renders[0]?.resolve();
  await flush();
  const before = renderer.view("0");
  renderer.refresh();
  assert.equal(renders.length, 1, "그릴 곳이 그대로면 다시 그리지 않는다");
  contents.set("0", "1.2");
  renderer.refresh();
  assert.equal(renders.length, 2, "START_SETTLE_MS 를 기다리지 않는다");
  assert.equal(renders[1]?.src.content, "1.2");
  assert.equal(renderer.view("0").canvas, before.canvas, "새 그림이 올 때까지 옛 그림");
  renders[1]?.resolve();
  await flush();
  assert.equal(renderer.view("0").src?.content, "1.2");
});

/** 밑그림(resolveBase): objects 에 든 쪽만 원래 쪽(content "")을 그린다 */
function setupBase(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const fake = fakeRenderDeps();
  const objects = new Set<string>();
  const resolveBase = (id: string) => (objects.has(id) ? { ...fake.resolve(id)!, content: "" } : null);
  const renderer = createPageRenderer(fake.resolve, fake.deps, { resolveBase });
  return { ...fake, renderer, objects };
}

test("밑그림: 개체 있는 보이는 쪽은 문서 영역이 조용해진 뒤 원래 쪽을 그려 두고, 판이 원래 쪽으로 바뀌면 다시 그리지 않고 바로 보인다(검토 I2)", async (t) => {
  const { renderer, renders, contents, objects } = setupBase(t);
  objects.add("0");
  contents.set("0", "1.2");
  renderer.update(req([0, 1], 0, 0));
  assert.deepEqual(renders.map((r) => r.src.content), ["1.2", ""], "1쪽(개체 없음)은 원래 쪽, 밑그림은 아직 — 문서 영역이 바쁘다");
  renders[0]!.resolve();
  renders[1]!.resolve();
  await flush();
  assert.equal(renders.length, 3, "조용해지면 밑그림");
  assert.deepEqual([renders[2]!.page, renders[2]!.src.content], [0, ""]);
  assert.equal(renderer.idle(), false, "밑그림을 그리는 동안은 조용하지 않다(썸네일이 끼어들지 않게)");
  renders[2]!.resolve();
  await flush();
  contents.set("0", "");
  renderer.refresh();
  assert.equal(renders.length, 3, "밑그림이 있으면 다시 그리지 않는다");
  assert.equal(renderer.view("0").src?.content, "");
  contents.set("0", "1.3");
  renderer.refresh();
  assert.equal(renders.length, 4);
  assert.equal(renderer.view("0").src?.content, "", "새 판을 그리는 동안도 옛 판 대신 밑그림");
  renders[3]!.resolve();
  await flush();
  assert.equal(renderer.view("0").src?.content, "1.3");
});

test("밑그림: 보이지 않는 쪽·개체 없는 쪽에는 그리지 않고, 배율이 바뀌면 옛 밑그림을 쓰지 않으며, 놓을 때 함께 놓는다", async (t) => {
  const { renderer, renders, contents, objects, pdf, canvases } = setupBase(t);
  objects.add("0").add("1");
  contents.set("0", "1").set("1", "2");
  renderer.update(req([0, 1], 0, 0));
  renders[0]!.resolve();
  renders[1]!.resolve();
  await flush();
  assert.deepEqual(renders.slice(2).map((r) => r.page), [0], "보이는 쪽만");
  renders[2]!.resolve();
  await flush();
  assert.deepEqual(renderer.idsOn(pdf).sort(), ["0", "1"]);
  renderer.update({ ...req([0, 1], 0, 0), scale: 2 });
  t.mock.timers.tick(START_SETTLE_MS);
  contents.set("0", "");
  renderer.refresh();
  assert.notEqual(renderer.view("0").src, null);
  assert.equal(renders.filter((r) => r.scale === 2 && r.page === 0 && r.src.content === "").length, 1, "배율이 다른 밑그림은 쓰지 않고 새로 그린다");
  renderer.destroy();
  assert.equal(canvases.every((c) => c.width === 0), true, "밑그림 캔버스도 놓는다");
});
