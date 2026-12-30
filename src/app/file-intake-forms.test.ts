// 5단계 C 최종 고침 A2: 대체 글꼴을 기다리거나 받지 못해 아직 넣지 못한 칸 값(양식 창고의 unsent)도 바꿔 열기 전 변경 경고에 든다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAppStore } from "./app-store.ts";
import { createFileIntake, type IntakeIo } from "./file-intake.ts";
import { createFormStore } from "./form-store.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const fakeFile = (name: string) => ({ name, size: 100 }) as unknown as File;

function setup() {
  const store = createAppStore(), forms = createFormStore(), life: string[] = [];
  const io: IntakeIo = { readHead: async () => new TextEncoder().encode("%PDF-1.7\n"), readAll: () => new Promise<Uint8Array>(() => {}), now: () => 0 };
  const intake = createFileIntake(store, () => {}, io, {
    abandon: () => void life.push("abandon"),
    release: () => { life.push("release"); store.dispatch({ type: "doc-released" }); },
    pendingEdits: () => forms.getState().unsent > 0,
  });
  store.dispatch({ type: "check-started", name: "a.pdf" });
  store.dispatch({ type: "read-started", name: "a.pdf", total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc: makeOpenDoc({ sourceId: "doc-1", pageCount: 2 }) });
  return { store, forms, intake, life };
}

test("이력에 변경이 없어도 넣지 못한 칸 값이 있으면 놓기 전에 묻는다", async () => {
  const h = setup();
  const off = h.forms.holdUnsent();
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  assert.deepEqual(h.store.getState().phase, { kind: "confirm-discard", name: "b.pdf" });
  assert.deepEqual(h.life, ["abandon"]);
  off();
});

test("넣지 못한 칸 값이 없으면 묻지 않는다", async () => {
  const h = setup();
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  assert.deepEqual(h.life, ["abandon", "release"]);
});
