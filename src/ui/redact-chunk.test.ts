// 가리기 화면 덩어리 늦게 불러오기와 도구 단추 상태(5단계 B1 과제 11a — 계획 D23, 과제 11 Step 1 (4), GC7 첫 줄)
import { test } from "node:test";
import assert from "node:assert/strict";
import { createChunkLoader } from "./redact-chunk.ts";
import { redactApplyState, showRedactApply, toolButtonState, type ToolButtonCtx } from "./tool-meta.ts";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { REDACT_TOOL_TEXT } from "../app/redact-text.ts";
import { OBJECT_VIEW_ONLY_REASON } from "../app/object-text.ts";
import { STICKY_TOOLS } from "../app/app-store.ts";

/** 부를 때마다 새 약속을 내고, 그 약속을 밖에서 풀거나 거절할 수 있는 가짜 import */
function fakeImporter() {
  const calls: { resolve: (v: { tag: number }) => void; reject: (e: unknown) => void }[] = [];
  const importer = () => new Promise<{ tag: number }>((resolve, reject) => void calls.push({ resolve, reject }));
  return { importer, calls };
}

test("loadRedactUi: 약속 하나를 기억한다 — 불러오는 중에도, 불러온 뒤에도 import 는 한 번", async () => {
  const { importer, calls } = fakeImporter();
  const loader = createChunkLoader(importer);
  assert.equal(loader.loaded(), null);
  const a = loader.load();
  const b = loader.load();
  assert.equal(a, b);
  assert.equal(calls.length, 1);
  calls[0]!.resolve({ tag: 1 });
  assert.deepEqual(await a, { tag: 1 });
  assert.deepEqual(loader.loaded(), { tag: 1 });
  assert.equal(loader.load(), a);
  assert.equal(calls.length, 1);
});

test("loadRedactUi: 실패하면 기억을 버리고 다음 부름에서 다시 시도한다", async () => {
  const { importer, calls } = fakeImporter();
  const loader = createChunkLoader(importer);
  const first = loader.load();
  const second = loader.load();
  assert.equal(first, second); // 실패 전까지는 같은 약속
  calls[0]!.reject(new Error("덩어리를 받지 못함"));
  await assert.rejects(first);
  await assert.rejects(second);
  assert.equal(loader.loaded(), null);
  const retry = loader.load();
  assert.notEqual(retry, first);
  assert.equal(calls.length, 2);
  calls[1]!.resolve({ tag: 2 });
  assert.deepEqual(await retry, { tag: 2 });
  assert.deepEqual(loader.loaded(), { tag: 2 });
});

test("loadRedactUi: import 가 동기로 던져도 거절된 약속이 되고 다음 부름에서 다시 시도한다", async () => {
  let n = 0;
  const loader = createChunkLoader(() => {
    n += 1;
    if (n === 1) throw new Error("동기 실패");
    return Promise.resolve({ tag: n });
  });
  await assert.rejects(loader.load());
  assert.deepEqual(await loader.load(), { tag: 2 });
});

const base: ToolButtonCtx = { disabled: false, blocked: null, imageBusy: false, redactLoad: "idle" };

test("도구 단추: 가리기 덩어리를 불러오는 동안 즉시 aria-disabled + 까닭, 스피너 대상(busy)", () => {
  const s = toolButtonState("redact", { ...base, redactLoad: "loading" });
  assert.deepEqual(s, { off: true, suffix: ` — ${REDACT_TOOL_TEXT.loading}`, busy: true });
  assert.equal(toolbarButtonProps({ disabled: s.off, onPress: () => {} })["aria-disabled"], true);
  // 다른 도구는 영향이 없다
  assert.deepEqual(toolButtonState("rect", { ...base, redactLoad: "loading" }), { off: false, suffix: "", busy: false });
});

test("도구 단추: 불러오기 실패면 막지 않고(다시 누르면 다시 시도) 이름표에 까닭", () => {
  const s = toolButtonState("redact", { ...base, redactLoad: "failed" });
  assert.deepEqual(s, { off: false, suffix: ` — ${REDACT_TOOL_TEXT.loadFailed}`, busy: false });
  assert.equal(toolbarButtonProps({ disabled: s.off, onPress: () => {} })["aria-disabled"], undefined);
  assert.deepEqual(toolButtonState("redact", { ...base, redactLoad: "ready" }), { off: false, suffix: "", busy: false });
  assert.deepEqual(toolButtonState("redact", base), { off: false, suffix: "", busy: false });
});

test("도구 단추: 막힌 까닭(보기 전용·끼워 넣는 중)이 불러오기보다 먼저, 선택 도구는 막지 않는다", () => {
  const blocked = { ...base, blocked: OBJECT_VIEW_ONLY_REASON, redactLoad: "loading" as const };
  assert.deepEqual(toolButtonState("redact", blocked), { off: true, suffix: ` — ${OBJECT_VIEW_ONLY_REASON}`, busy: false });
  assert.deepEqual(toolButtonState("select", blocked), { off: false, suffix: "", busy: false });
  // 문서가 없으면 까닭 없이 모두 막힘
  assert.deepEqual(toolButtonState("select", { ...base, disabled: true }), { off: true, suffix: "", busy: false });
  // 그림 넣는 중은 [이미지]만
  assert.deepEqual(toolButtonState("image", { ...base, imageBusy: true }).off, true);
  assert.deepEqual(toolButtonState("redact", { ...base, imageBusy: true }).off, false);
});

test("가리기 도구는 이어 쓰는 도구(영역을 그려도 선택 도구로 돌아가지 않는다)", () => {
  assert.ok(STICKY_TOOLS.has("redact"));
});

test("[가리기 적용 (N)]: N = 적용 전 영역 수, 0 이면 막힘·까닭, 막힌 까닭과 계산 중이 먼저", () => {
  assert.deepEqual(redactApplyState(3, null, false), { label: "가리기 적용 (3)", off: false, why: null });
  assert.deepEqual(redactApplyState(1234, null, false).label, "가리기 적용 (1,234)");
  assert.deepEqual(redactApplyState(0, null, false), { label: "가리기 적용 (0)", off: true, why: REDACT_TOOL_TEXT.applyNone });
  assert.deepEqual(redactApplyState(2, null, true), { label: "가리기 적용 (2)", off: true, why: REDACT_TOOL_TEXT.applyPlanning });
  assert.deepEqual(redactApplyState(2, OBJECT_VIEW_ONLY_REASON, true), { label: "가리기 적용 (2)", off: true, why: OBJECT_VIEW_ONLY_REASON });
});

test("[가리기 적용 (N)]은 가리기 도구일 때나 적용 전 영역이 있을 때만 보인다", () => {
  assert.equal(showRedactApply("redact", 0), true);
  assert.equal(showRedactApply("select", 2), true);
  assert.equal(showRedactApply("select", 0), false);
  assert.equal(showRedactApply("rect", 0), false);
});

test("(과제 11b) redactToolProxy: 가리기 도구만, 덩어리를 받기 전 누르기는 아무것도 하지 않는 세션", async () => {
  const { redactToolProxy } = await import("./redact-chunk.ts");
  assert.deepEqual([...redactToolProxy.tools], ["redact"]);
  const s = redactToolProxy.begin({} as never, "redact", { x: 0, y: 0 }, false);
  assert.doesNotThrow(() => (s.move([], false, true, []), s.finish(false, true), s.cancel()));
});

test("createChunkLoader.subscribe(5단계 D 과제 15 — 검토 r2): 받기를 마치면 loaded() 가 값을 준 뒤에 알린다, 실패·두 번째 받기는 알리지 않는다, 끊은 뒤에는 알리지 않는다", async () => {
  const { importer, calls } = fakeImporter();
  const loader = createChunkLoader(importer);
  const seen: unknown[] = [];
  const off = loader.subscribe(() => void seen.push(loader.loaded()));
  const first = loader.load();
  calls[0]!.reject(new Error("못 받음"));
  await assert.rejects(first);
  assert.equal(seen.length, 0);
  const second = loader.load();
  calls[1]!.resolve({ tag: 2 });
  await second;
  assert.deepEqual([...seen], [{ tag: 2 }]);
  await loader.load();
  assert.equal(seen.length, 1);
  off();
  const other = createChunkLoader(importer);
  other.subscribe(() => void seen.push("x"))();
  const p = other.load();
  calls[2]!.resolve({ tag: 3 });
  await p;
  assert.equal(seen.length, 1);
});
