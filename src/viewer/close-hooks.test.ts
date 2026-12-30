// 원본 놓기 순서(과제 9 규칙 4): 화면의 그리기 도구가 그 원본에서 손을 뗀(forget) 뒤에 PDF.js 문서를 닫는다.
// 실제 그리기 관리자(가짜 RenderDeps)로, 닫힌 문서에 getPage(그리기·정리)가 가지 않는 것을 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createCloseHooks } from "./close-hooks.ts";
import { createPageRenderer } from "./page-renderer.ts";
import { fakeRenderDeps, flush, type FakeDoc } from "./test-support/fake-render-deps.ts";
import { createThumbnailRenderer } from "./thumbnail-renderer.ts";

test("closeAfter: 듣는 쪽을 모두 부른 뒤 닫는다. 듣는 쪽이 던져도 닫는다", async () => {
  const hooks = createCloseHooks();
  const pdf = {} as PDFDocumentProxy;
  const order: string[] = [];
  hooks.onBeforeClose((p) => order.push(p === pdf ? "forget 1" : "다른 문서"));
  hooks.onBeforeClose(() => {
    order.push("forget 2");
    throw new Error("던짐");
  });
  await hooks.closeAfter(pdf, async () => void order.push("close"));
  assert.deepEqual(order, ["forget 1", "forget 2", "close"]);
});

test("onBeforeClose 가 돌려준 함수로 듣기를 그친다", async () => {
  const hooks = createCloseHooks();
  let called = 0;
  const off = hooks.onBeforeClose(() => called++);
  off();
  await hooks.closeAfter({} as PDFDocumentProxy, async () => {});
  assert.equal(called, 0);
});

test("놓는 원본의 그리기(문서 영역·썸네일)가 진행 중이어도 닫힌 문서에 그리기·정리가 가지 않는다", async () => {
  const fake = fakeRenderDeps();
  const hooks = createCloseHooks();
  const page = createPageRenderer(fake.resolve, fake.deps);
  const thumbs = createThumbnailRenderer(fake.resolve, fake.deps);
  thumbs.setGate({ idle: () => true, holds: () => false, subscribe: () => () => {} });
  for (const r of [page, thumbs]) hooks.onBeforeClose((pdf) => r.forget(r.idsOn(pdf)));
  page.update({ wanted: ["b:0", "0"], visible: ["b:0", "0"], scale: 1, dpr: 1 });
  thumbs.update({ wanted: ["b:1"], scaleOf: () => 0.2, dpr: 1, center: 0, positionOf: () => 0 });
  const close = async (pdf: PDFDocumentProxy) => void ((pdf as unknown as FakeDoc).loadingTask.destroyed = true);
  await hooks.closeAfter(fake.pdfB, close);
  // 닫힌 뒤 늦게 끝난 그리기와 다음 요청
  fake.renders.forEach((r) => r.resolve());
  await flush();
  fake.blank.add("b:0").add("b:1"); // 화면 상태도 그 원본을 더는 가리키지 않는다
  page.update({ wanted: ["0"], visible: ["0"], scale: 1, dpr: 1 });
  thumbs.update({ wanted: ["0"], scaleOf: () => 0.2, dpr: 1, center: 0, positionOf: () => 0 });
  await flush();
  page.destroy();
  thumbs.destroy();
  assert.deepEqual(fake.closedTouches, []);
  assert.ok(fake.renders.filter((r) => r.src.pdf === fake.pdfB).every((r) => r.cancelled), "그 원본의 그리기는 모두 취소됐다");
});
