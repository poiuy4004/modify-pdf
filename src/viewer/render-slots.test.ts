import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_PAGE_VIEW, createRenderSlots } from "./render-slots.ts";
import { CancelError, fakeRenderDeps, flush } from "./test-support/fake-render-deps.ts";

function setup(opts: { cancelThrows?: boolean } = {}) {
  const fake = fakeRenderDeps(opts);
  const slots = createRenderSlots(fake.resolve, fake.deps, { notify() {}, onFailed() {}, onSelfCancelled() {} });
  return { ...fake, slots };
}

test("취소 호출이 동기로 던져도(닫히는 문서) cancel·release·destroy 는 던지지 않고 캔버스를 놓는다", () => {
  const { slots, canvases } = setup({ cancelThrows: true });
  slots.start("0", 1, 1, "k");
  slots.start("1", 1, 1, "k");
  slots.start("2", 1, 1, "k");
  assert.doesNotThrow(() => slots.cancel("0"));
  assert.doesNotThrow(() => slots.release("1"));
  assert.doesNotThrow(() => slots.destroy());
  assert.deepEqual(canvases.map((c) => c.width), [0, 0, 0]);
});

test("문서가 닫힌 뒤 성공으로 끝난 그리기의 캔버스는 보이지 않고 놓인다", async () => {
  const { slots, doc, renders, canvases } = setup();
  slots.start("0", 1, 1, "k");
  doc.loadingTask.destroyed = true;
  renders[0]?.resolve();
  await flush();
  assert.equal(slots.view("0").canvas, null);
  assert.equal(canvases[0]?.width, 0);
});

test("실패한 칸을 다시 그리기 시작하면 실패 표시 대신 스켈레톤(빈 보기)으로 돌아간다", async () => {
  const { slots, renders } = setup();
  slots.start("0", 1, 1, "k");
  renders[0]?.reject(new Error("깨진 쪽"));
  await flush();
  assert.equal(slots.view("0").failed, true);
  slots.start("0", 2, 1, "k2"); // 배율이 바뀌어 다시 그린다(clearFailed 없이)
  assert.equal(slots.view("0"), EMPTY_PAGE_VIEW);
});

test("PDF.js 가 스스로 취소한 그리기: 다시 계획(onSelfCancelled)한 뒤에 알린다(notify) — 먼저 알리면 썸네일이 그 틈에 끼어든다(과제 11 검토 2)", async () => {
  const fake = fakeRenderDeps();
  const order: string[] = [];
  const slots = createRenderSlots(fake.resolve, fake.deps, {
    notify: () => order.push("notify"),
    onFailed: () => order.push("failed"),
    onSelfCancelled: (id, s) => order.push(`replan ${id} ${s.view(id) === EMPTY_PAGE_VIEW ? "빈칸" : "남음"}`),
  });
  slots.start("3", 1, 1, "k");
  order.length = 0;
  fake.renders[0]?.reject(new CancelError("PDF.js 가 스스로 취소"));
  await flush();
  assert.deepEqual(order, ["replan 3 빈칸", "notify"]);
});

test("그릴 곳을 모르는 쪽(빈 쪽·놓인 원본 — resolve 가 null)은 render 를 부르지 않고 실패로 세지 않는다", () => {
  const fake = fakeRenderDeps();
  const failed: string[] = [];
  const slots = createRenderSlots(fake.resolve, fake.deps, { notify() {}, onFailed: (id) => failed.push(id), onSelfCancelled() {} });
  fake.blank.add("blank-1");
  slots.start("blank-1", 1, 1, "k");
  assert.equal(fake.renders.length, 0);
  assert.equal(slots.has("blank-1"), false);
  assert.equal(slots.view("blank-1"), EMPTY_PAGE_VIEW);
  assert.deepEqual(failed, []);
});

test("그리기에 넘어간 DrawSource 의 회전은 resolve 가 준 회전(= ViewPage.drawRotation)이고, 다 그린 보기는 그 회전을 적는다", async () => {
  const fake = fakeRenderDeps();
  const slots = createRenderSlots(fake.resolve, fake.deps, { notify() {}, onFailed() {}, onSelfCancelled() {} });
  fake.rotations.set("b:2", 270);
  slots.start("b:2", 1, 1, "k");
  assert.equal(fake.renders[0]?.src.pdf, fake.pdfB);
  assert.equal(fake.renders[0]?.src.pageIndex, 2);
  assert.equal(fake.renders[0]?.src.rotation, 270);
  fake.renders[0]?.resolve();
  await flush();
  assert.equal(slots.view("b:2").rotation, 270);
});

test("한 원본만 닫히면 그 원본의 칸만 결과를 버린다(다른 원본은 그대로 그린다)", async () => {
  const fake = fakeRenderDeps();
  const slots = createRenderSlots(fake.resolve, fake.deps, { notify() {}, onFailed() {}, onSelfCancelled() {} });
  slots.start("0", 1, 1, "k");
  slots.start("b:0", 1, 1, "k");
  fake.docB.loadingTask.destroyed = true;
  fake.renders[0]?.resolve();
  fake.renders[1]?.resolve();
  await flush();
  assert.notEqual(slots.view("0").canvas, null);
  assert.equal(slots.view("b:0").canvas, null);
  assert.equal(slots.has("b:0"), false, "닫힌 원본의 칸은 지운다");
  assert.equal(slots.closed(), false);
  slots.start("b:1", 1, 1, "k"); // 닫힌 원본에는 새 그리기를 걸지 않는다
  assert.equal(fake.renders.length, 2);
  assert.deepEqual(fake.closedTouches, []);
});

// 3단계 과제 9: 보이는 그림의 원천(글자층이 이것을 따른다)
test("보인 그림의 src 는 그 그림을 그린 원천이다 — 새 원천으로 다시 그리는 동안에는 옛 원천, 끝나면 새 원천", async () => {
  const fake = fakeRenderDeps();
  const slots = createRenderSlots(fake.resolve, fake.deps, { notify() {}, onFailed() {}, onSelfCancelled() {} });
  assert.equal(slots.view("0").src, null, "그리기 전에는 원천 없음");
  slots.start("0", 1, 1, "k");
  fake.renders[0]?.resolve();
  await flush();
  const first = slots.view("0").src;
  assert.equal(first, fake.renders[0]?.src);
  assert.equal(first?.content, "");
  fake.contents.set("0", "1.2"); // 내용 판이 바뀌어(미리보기 준비) 다시 그린다
  slots.start("0", 1, 1, "k2");
  assert.equal(slots.view("0").src, first, "새 그림이 올 때까지 옛 그림과 그 원천");
  fake.renders[1]?.resolve();
  await flush();
  assert.equal(slots.view("0").src, fake.renders[1]?.src);
  assert.equal(slots.view("0").src?.content, "1.2");
});

test("실패한 칸의 보기에는 원천이 없다", async () => {
  const fake = fakeRenderDeps();
  const slots = createRenderSlots(fake.resolve, fake.deps, { notify() {}, onFailed() {}, onSelfCancelled() {} });
  slots.start("0", 1, 1, "k");
  fake.renders[0]?.reject(new Error("깨진 쪽"));
  await flush();
  assert.equal(slots.view("0").src, null);
});
