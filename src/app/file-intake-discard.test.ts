// 새 파일을 열 때의 변경 경고(과제 14). 변경이 있으면 문서를 놓기 직전에 묻고, 없으면 묻지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createAppStore, type OpenDocument } from "./app-store.ts";
import { createFileIntake, type IntakeIo } from "./file-intake.ts";
import { makeOpenDoc } from "./test-support/open-doc.ts";

const MB = 1024 * 1024;
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const fakeFile = (name: string, size = 100) => ({ name, size }) as unknown as File;

function makeDoc(): OpenDocument {
  return makeOpenDoc({ sourceId: "doc-1", pageCount: 2 });
}

function setup(dirty: boolean) {
  const store = createAppStore();
  const life: string[] = [];
  const io: IntakeIo = {
    readHead: async (file) => new TextEncoder().encode(file.name.endsWith(".txt") ? "hello" : "%PDF-1.7\n"),
    readAll: (file) => {
      life.push(`read:${file.name}`);
      return new Promise<Uint8Array>(() => {});
    },
    now: () => 0,
  };
  const intake = createFileIntake(store, () => {}, io, {
    abandon: () => void life.push("abandon"),
    release: () => {
      life.push("release");
      store.dispatch({ type: "doc-released" });
    },
  });
  store.dispatch({ type: "check-started", name: "a.pdf" });
  store.dispatch({ type: "read-started", name: "a.pdf", total: 4 });
  store.dispatch({ type: "read-finished" });
  store.dispatch({ type: "opened", doc: makeDoc() });
  if (dirty) {
    const present = store.getState().doc!.history.present;
    store.dispatch({ type: "commit", next: { ...present, order: [...present.order].reverse() } });
  }
  return { store, intake, life };
}

test("변경이 없으면 묻지 않고 바로 놓고 읽는다", async () => {
  const h = setup(false);
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  assert.deepEqual(h.life, ["abandon", "release", "read:b.pdf"]);
  assert.equal(h.store.getState().phase.kind, "reading");
});

test("변경이 있으면 놓기 전에 묻고, [계속]이면 놓고 읽는다", async () => {
  const h = setup(true);
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  assert.deepEqual(h.store.getState().phase, { kind: "confirm-discard", name: "b.pdf" });
  assert.deepEqual(h.life, ["abandon"]); // 아직 놓지 않았다
  assert.notEqual(h.store.getState().doc, null);
  h.intake.continueDiscard();
  assert.deepEqual(h.life, ["abandon", "release", "read:b.pdf"]);
  assert.equal(h.store.getState().phase.kind, "reading");
});

test("변경 경고에서 [취소]하면 문서와 변경이 그대로 남는다", async () => {
  const h = setup(true);
  const before = h.store.getState().doc;
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  h.intake.cancel();
  assert.equal(h.store.getState().phase.kind, "ready");
  assert.equal(h.store.getState().doc, before);
  assert.deepEqual(h.life, ["abandon"]);
  h.intake.continueDiscard(); // 질문이 사라진 뒤의 늦은 [계속]은 무시
  assert.deepEqual(h.life, ["abandon"]);
});

test("거절된 파일(.txt)은 경고 없이 거절 안내만", async () => {
  const h = setup(true);
  h.intake.open([fakeFile("x.txt")]);
  await tick();
  assert.equal(h.store.getState().phase.kind, "ready");
  assert.deepEqual(h.store.getState().rejected, { reason: "not-pdf", name: "x.txt" });
});

test("큰 파일 질문이 먼저, [계속] 뒤에 변경 경고", async () => {
  const h = setup(true);
  h.intake.open([fakeFile("big.pdf", 60 * MB)]);
  await tick();
  assert.equal(h.store.getState().phase.kind, "confirm-large");
  h.intake.continueLarge();
  assert.deepEqual(h.store.getState().phase, { kind: "confirm-discard", name: "big.pdf" });
  assert.deepEqual(h.life, ["abandon"]);
  h.intake.continueDiscard();
  assert.deepEqual(h.life, ["abandon", "release", "read:big.pdf"]);
});

test("변경 경고 중에 놓은 파일은 받지 않고 막았다고 알린다", async () => {
  const h = setup(true);
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  h.intake.open([fakeFile("c.pdf")]);
  await tick();
  assert.equal(h.store.getState().phase.kind, "confirm-discard");
  assert.equal(h.store.getState().dropBlocked, true);
});
