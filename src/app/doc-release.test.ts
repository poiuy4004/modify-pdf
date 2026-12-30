// 과제 12(addenda): 문서를 닫거나 다른 파일로 바꾸기 전에 먼저 끼워 넣기를 멈춘다. 넣는 중인 원본의 PDF.js 문서·엔진 원본은
// 열기 흐름의 release 가 모르므로, release 가 불리는 순간에는 이미 정리돼 있어야 한다(엔진 dropSource 가 close 보다 먼저).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createInsertFlow } from "./insert-flow.ts";
import { cancelOpenWithInsert, releaseWithInsert } from "./doc-release.ts";
import { harness, pdfsOf, settle } from "./test-support/insert-fakes.ts";

test("releaseWithInsert: 넣기를 먼저 멈추고(원본 닫힘·dropSource) 그다음 열기 흐름의 release", async () => {
  const h = harness();
  const insert = createInsertFlow(h.deps);
  insert.start([h.file("b.pdf", { pause: "add" })], { afterId: "a:2" });
  await settle();
  const seen: { closed: number[]; dropped: number; insert: unknown }[] = [];
  releaseWithInsert(insert, {
    release() {
      seen.push({ closed: pdfsOf(h, "b.pdf").map((p) => p.closed), dropped: h.dropped.length, insert: h.state().insert });
    },
  });
  assert.deepEqual(seen, [{ closed: [1], dropped: 1, insert: null }]);
  h.release("b.pdf", "add");
  await settle();
  assert.deepEqual(pdfsOf(h, "b.pdf").map((p) => p.closed), [1]);
  assert.equal(h.dropped.length, 1);
});

test("cancelOpenWithInsert: 같은 순서로 열기 흐름의 cancel", async () => {
  const h = harness();
  const insert = createInsertFlow(h.deps);
  insert.start([h.file("b.pdf", { pause: "read" })], { afterId: "a:2" });
  await settle();
  const order: string[] = [];
  cancelOpenWithInsert({ cancel: () => (order.push("insert"), insert.cancel()) }, { cancel: () => void order.push("flow") });
  assert.deepEqual(order, ["insert", "flow"]);
  assert.equal(h.signals[0]!.aborted, true);
});

test("넣는 중이 아니면 열기 흐름의 release 만", () => {
  const h = harness();
  const insert = createInsertFlow(h.deps);
  let released = 0;
  releaseWithInsert(insert, { release: () => void released++ });
  assert.equal(released, 1);
});

test("과제 12 검토 Minor 4: 바꿔 열기를 시작하는 순간(abandon — 변경 경고 창보다 먼저) 넣기를 멈춘다", async () => {
  const { abandonWithInsert } = await import("./doc-release.ts");
  const h = harness();
  const insert = createInsertFlow(h.deps);
  insert.start([h.file("b.pdf", { pause: "add" })], { afterId: "a:2" });
  await settle();
  const seen: unknown[] = [];
  abandonWithInsert(insert, { abandon: () => void seen.push(h.state().insert) });
  assert.deepEqual(seen, [null], "열기 흐름의 abandon 이 불릴 때 넣기는 이미 멈췄다");
  assert.equal(h.dropped.length, 1);
});

test("과제 15 검토 A-1: 바꿔 열기로 넣기를 멈추면 넣기 안내에 멈춘 까닭을 알린다(넣은 것이 없으면 들어가지 않았다고)", async () => {
  const { abandonWithInsert } = await import("./doc-release.ts");
  const { insertStoppedText } = await import("./insert-text.ts");
  const h = harness();
  const insert = createInsertFlow(h.deps);
  insert.start([h.file("b.pdf", { pause: "add" })], { afterId: "a:2" });
  await settle();
  abandonWithInsert(insert, { abandon: () => {} });
  assert.deepEqual(h.state().insertReport?.warnings, [insertStoppedText(0)]);
  assert.equal(insertStoppedText(0), "다른 파일을 열기 시작해 끼워 넣기를 멈췄습니다. 넣던 파일은 들어가지 않았습니다.");
  assert.equal(insertStoppedText(2), "다른 파일을 열기 시작해 끼워 넣기를 멈췄습니다. 먼저 넣은 파일 2개는 들어가 있고, 나머지는 넣지 않았습니다.");
});

test("과제 15 검토 A-1: 먼저 넣은 파일이 있으면 그 수를 알린다. 넣는 중이 아니면 아무 안내도 없다", async () => {
  const { abandonWithInsert } = await import("./doc-release.ts");
  const { insertStoppedText } = await import("./insert-text.ts");
  const h = harness();
  const insert = createInsertFlow(h.deps);
  insert.start([h.file("b.pdf"), h.file("c.pdf", { pause: "add" })], { afterId: "a:2" });
  await settle();
  abandonWithInsert(insert, { abandon: () => {} });
  assert.deepEqual(h.state().insertReport?.warnings, [insertStoppedText(1)]);

  const idle = harness();
  abandonWithInsert(createInsertFlow(idle.deps), { abandon: () => {} });
  assert.equal(idle.state().insertReport, null);
});

test("[취소] 버튼(cancel)으로 멈춘 넣기는 멈춘 까닭을 따로 알리지 않는다(사용자가 한 일)", async () => {
  const h = harness();
  const insert = createInsertFlow(h.deps);
  insert.start([h.file("b.pdf", { pause: "add" })], { afterId: "a:2" });
  await settle();
  insert.cancel();
  assert.equal(h.state().insertReport, null);
});
