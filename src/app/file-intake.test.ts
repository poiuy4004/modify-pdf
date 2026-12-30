import { test } from "node:test";
import assert from "node:assert/strict";
import { createHistory } from "../core/history.ts";
import { createAppStore, type AppPhase, type OpenDocument } from "./app-store.ts";
import { createFileIntake, type IntakeIo } from "./file-intake.ts";
import type { ReadOptions } from "./read-file.ts";

const MB = 1024 * 1024;

function fakeFile(name: string, size = 100): File {
  return { name, size } as unknown as File;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

interface Harness {
  store: ReturnType<typeof createAppStore>;
  intake: ReturnType<typeof createFileIntake>;
  reads: Array<{ file: File; options: ReadOptions; done: Deferred<Uint8Array> }>;
  consumed: File[];
  phases: string[];
  clock: { now: number };
  heads: Record<string, Deferred<void>>; // 이름별로 앞부분 읽기를 붙잡아 둔다(느린 디스크 모사)
  life: string[]; // 열기 흐름에 보낸 abandon·release 호출 순서
}

function setup(): Harness {
  const store = createAppStore();
  const reads: Harness["reads"] = [];
  const consumed: File[] = [];
  const phases: string[] = [];
  const clock = { now: 0 };
  const heads: Harness["heads"] = {};
  const life: string[] = [];
  store.subscribe(() => phases.push(store.getState().phase.kind));
  const io: IntakeIo = {
    // .txt 로 끝나는 이름은 PDF 머리가 없는 파일로 취급한다
    readHead: async (file) => {
      await heads[file.name]?.promise;
      return new TextEncoder().encode(file.name.endsWith(".txt") ? "hello" : "%PDF-1.7\n");
    },
    readAll: (file, options) => {
      life.push(`read:${file.name}`);
      const done = deferred<Uint8Array>();
      reads.push({ file, options, done });
      return done.promise;
    },
    now: () => clock.now,
  };
  // release 는 실제 흐름처럼 열린 문서를 상태에서 지운다
  const lifecycle = {
    abandon: () => void life.push("abandon"),
    release: () => {
      life.push("release");
      store.dispatch({ type: "doc-released" });
    },
  };
  const intake = createFileIntake(store, (_bytes, file) => consumed.push(file), io, lifecycle);
  return { store, intake, reads, consumed, phases, clock, heads, life };
}

const phaseOf = (h: Harness): AppPhase => h.store.getState().phase;

test("여러 파일 중 첫 PDF 를 읽고 알림을 띄운다", async () => {
  const h = setup();
  h.intake.open([fakeFile("a.txt"), fakeFile("b.pdf"), fakeFile("c.pdf")]);
  await tick();
  assert.equal(h.reads.length, 1);
  assert.equal(h.reads[0]!.file.name, "b.pdf");
  assert.equal(phaseOf(h).kind, "reading");
  assert.equal(h.store.getState().notice, "한 번에 한 파일만 열 수 있습니다");
  h.reads[0]!.done.resolve(new Uint8Array(100));
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "opening", name: "b.pdf" });
  assert.deepEqual(h.consumed.map((f) => f.name), ["b.pdf"]);
});

test("PDF 가 아니면 읽기 화면을 거치지 않고 바로 오류로 간다", async () => {
  const h = setup();
  h.intake.open([fakeFile("a.txt"), fakeFile("b.txt")]);
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "error", reason: "not-pdf", name: "a.txt" });
  assert.ok(!h.phases.includes("reading"));
  assert.equal(h.reads.length, 0);
});

test("크기 0 은 empty 로 거절한다", async () => {
  const h = setup();
  h.intake.open([fakeFile("a.pdf", 0)]);
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "error", reason: "empty", name: "a.pdf" });
});

test("폴더만 놓으면 folder 오류", async () => {
  const h = setup();
  h.intake.open([], { folders: 1 });
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "error", reason: "folder", name: "" });
});

test("읽는 도중 취소하면 중단하고, 늦게 끝난 결과는 버린다", async () => {
  const h = setup();
  h.intake.open([fakeFile("a.pdf")]);
  await tick();
  const read = h.reads[0]!;
  h.intake.cancel();
  assert.equal(read.options.signal?.aborted, true);
  assert.equal(phaseOf(h).kind, "empty");
  read.done.resolve(new Uint8Array(100)); // 늦게 도착
  await tick();
  assert.equal(phaseOf(h).kind, "empty");
  assert.equal(h.consumed.length, 0);
});

test("취소 뒤 늦게 도착한 읽기 실패도 오류 화면을 띄우지 않는다", async () => {
  const h = setup();
  h.intake.open([fakeFile("a.pdf")]);
  await tick();
  const read = h.reads[0]!;
  h.intake.cancel();
  read.done.reject(new Error("late"));
  await tick();
  assert.equal(phaseOf(h).kind, "empty");
});

test("취소하고 곧바로 다른 파일을 열면 앞 파일의 결과는 무시한다", async () => {
  const h = setup();
  h.intake.open([fakeFile("a.pdf")]);
  await tick();
  h.intake.cancel();
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  h.reads[0]!.done.resolve(new Uint8Array(1));
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "reading", name: "b.pdf", loaded: 0, total: 100 });
  h.reads[1]!.done.resolve(new Uint8Array(1));
  await tick();
  assert.deepEqual(h.consumed.map((f) => f.name), ["b.pdf"]);
});

test("50MB 를 넘으면 확인을 받고, 계속하면 읽는다", async () => {
  const h = setup();
  h.intake.open([fakeFile("big.pdf", 60 * MB)]);
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "confirm-large", name: "big.pdf", size: 60 * MB });
  assert.equal(h.reads.length, 0);
  h.intake.continueLarge();
  await tick();
  assert.equal(phaseOf(h).kind, "reading");
  h.reads[0]!.done.resolve(new Uint8Array(1));
  await tick();
  assert.equal(phaseOf(h).kind, "opening");
});

test("정확히 50MB 는 묻지 않고 읽는다", async () => {
  const h = setup();
  h.intake.open([fakeFile("edge.pdf", 50 * MB)]);
  await tick();
  assert.equal(phaseOf(h).kind, "reading");
});

test("큰 파일 확인에서 취소하면 첫 화면으로 가고, 이후 계속은 아무것도 하지 않는다", async () => {
  const h = setup();
  h.intake.open([fakeFile("big.pdf", 60 * MB)]);
  await tick();
  h.intake.cancel();
  assert.equal(phaseOf(h).kind, "empty");
  h.intake.continueLarge();
  await tick();
  assert.equal(phaseOf(h).kind, "empty");
  assert.equal(h.reads.length, 0);
});

test("읽기 실패 → read-failed, retry 는 같은 파일을 다시 읽는다", async () => {
  const h = setup();
  h.intake.open([fakeFile("a.pdf")]);
  await tick();
  h.reads[0]!.done.reject(new Error("boom"));
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "error", reason: "read-failed", name: "a.pdf" });
  h.intake.retry();
  await tick();
  assert.equal(h.reads.length, 2);
  assert.equal(h.reads[1]!.file.name, "a.pdf");
  h.reads[1]!.done.resolve(new Uint8Array(1));
  await tick();
  assert.equal(phaseOf(h).kind, "opening");
});

test("읽는 중에 놓은 파일은 받지 않고, 막았다는 사실을 상태에 남긴다", async () => {
  const h = setup();
  h.intake.open([fakeFile("a.pdf")]);
  await tick();
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  assert.equal(h.reads.length, 1);
  assert.equal(h.store.getState().dropBlocked, true);
  assert.deepEqual(phaseOf(h), { kind: "reading", name: "a.pdf", loaded: 0, total: 100 });
});

test("진행량 알림은 50ms 보다 촘촘하게 보내지 않는다", async () => {
  const h = setup();
  h.intake.open([fakeFile("a.pdf", 100)]);
  await tick();
  const progress = h.reads[0]!.options.onProgress!;
  const loaded = () => (phaseOf(h).kind === "reading" ? (phaseOf(h) as { loaded: number }).loaded : -1);
  h.clock.now = 100;
  progress(10);
  assert.equal(loaded(), 10);
  h.clock.now = 120;
  progress(20); // 20ms 뒤라 건너뜀
  assert.equal(loaded(), 10);
  h.clock.now = 200;
  progress(30);
  assert.equal(loaded(), 30);
});

test("앞부분 검사가 느리면 그동안 checking 상태이고, 통과하면 읽기로 넘어간다", async () => {
  const h = setup();
  h.heads["slow.pdf"] = deferred<void>();
  h.intake.open([fakeFile("slow.pdf")]);
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "checking", name: "slow.pdf", under: { kind: "empty" } });
  assert.equal(h.reads.length, 0);
  h.heads["slow.pdf"].resolve();
  await tick();
  assert.equal(phaseOf(h).kind, "reading");
});

test("검사가 느린 채 비PDF 로 판명되면 checking 에서 오류로 간다", async () => {
  const h = setup();
  h.heads["slow.txt"] = deferred<void>();
  h.intake.open([fakeFile("slow.txt")]);
  await tick();
  assert.equal(phaseOf(h).kind, "checking");
  h.heads["slow.txt"].resolve();
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "error", reason: "not-pdf", name: "slow.txt" });
});

test("검사 중에 다른 파일을 놓으면 앞 검사를 버리고 새 파일을 검사한다", async () => {
  const h = setup();
  h.heads["slow.pdf"] = deferred<void>();
  h.intake.open([fakeFile("slow.pdf")]);
  await tick();
  h.intake.open([fakeFile("other.pdf")]);
  await tick();
  assert.equal(h.store.getState().dropBlocked, false);
  assert.deepEqual(h.reads.map((r) => r.file.name), ["other.pdf"]);
  h.heads["slow.pdf"].resolve(); // 늦게 끝난 앞 검사
  await tick();
  assert.deepEqual(h.reads.map((r) => r.file.name), ["other.pdf"]);
  assert.deepEqual(phaseOf(h), { kind: "reading", name: "other.pdf", loaded: 0, total: 100 });
});

test("검사하는 동안에는 직전 화면(오류 화면)을 아래에 둔다", async () => {
  const h = setup();
  h.intake.open([fakeFile("a.txt")]);
  await tick();
  h.heads["b.pdf"] = deferred<void>();
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "checking", name: "b.pdf", under: { kind: "error", reason: "not-pdf", name: "a.txt" } });
  assert.ok(!h.phases.includes("empty"));
});

test("여는 중에 새 파일이 오면 열기 흐름에 진행 중인 열기를 버리라고 알리고 검사한다", async () => {
  const h = setup();
  h.intake.open([fakeFile("a.pdf")]);
  await tick();
  h.reads[0]!.done.resolve(new Uint8Array(1));
  await tick();
  assert.equal(phaseOf(h).kind, "opening");
  h.life.length = 0;
  h.intake.open([fakeFile("b.pdf")]);
  assert.equal(h.life[0], "abandon");
  await tick();
  assert.deepEqual(h.reads.map((r) => r.file.name), ["a.pdf", "b.pdf"]);
});

// 변경 없는 편집 기록을 가진 문서(과제 14 의 변경 경고는 history 를 본다)
const fakeDoc = { name: "open.pdf", sourceId: "doc-1", history: createHistory({}) } as unknown as OpenDocument;

// 문서가 열려 있는 상태를 만든다
function withOpenDoc(h: Harness): void {
  h.store.dispatch({ type: "read-started", name: "open.pdf", total: 1 });
  h.store.dispatch({ type: "read-finished" });
  h.store.dispatch({ type: "opened", doc: fakeDoc });
  h.life.length = 0;
}

test("검사를 통과해 읽기를 시작할 때 열린 문서를 놓는다(검사 중에는 놓지 않는다)", async () => {
  const h = setup();
  withOpenDoc(h);
  h.heads["b.pdf"] = deferred<void>();
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  assert.ok(!h.life.includes("release"));
  assert.equal(h.store.getState().doc, fakeDoc);
  h.heads["b.pdf"].resolve();
  await tick();
  assert.deepEqual(h.life, ["abandon", "release", "read:b.pdf"]);
  assert.equal(h.store.getState().doc, null);
});

test("문서를 연 채 PDF 가 아닌 파일을 놓으면 문서를 그대로 두고 거절 이유만 남긴다", async () => {
  const h = setup();
  withOpenDoc(h);
  h.intake.open([fakeFile("c.txt")]);
  await tick();
  assert.ok(!h.life.includes("release"));
  assert.deepEqual(phaseOf(h), { kind: "ready" });
  assert.equal(h.store.getState().doc, fakeDoc);
  assert.deepEqual(h.store.getState().rejected, { reason: "not-pdf", name: "c.txt" });
});

test("문서를 연 채 폴더·빈 파일을 놓아도 문서는 그대로다", async () => {
  const h = setup();
  withOpenDoc(h);
  h.intake.open([], { folders: 1 });
  assert.deepEqual(h.store.getState().rejected, { reason: "folder", name: "" });
  h.intake.open([fakeFile("zero.pdf", 0)]);
  await tick();
  assert.deepEqual(h.store.getState().rejected, { reason: "empty", name: "zero.pdf" });
  assert.ok(!h.life.includes("release"));
  assert.equal(h.store.getState().doc, fakeDoc);
});

test("문서를 연 채 큰 파일 질문에서 취소하면 문서로 돌아간다", async () => {
  const h = setup();
  withOpenDoc(h);
  h.intake.open([fakeFile("big.pdf", 60 * MB)]);
  await tick();
  assert.equal(phaseOf(h).kind, "confirm-large");
  assert.equal(h.store.getState().doc, fakeDoc);
  h.intake.cancel();
  assert.deepEqual(phaseOf(h), { kind: "ready" });
  assert.equal(h.store.getState().doc, fakeDoc);
  assert.ok(!h.life.includes("release"));
});

test("문서를 연 채 큰 파일 질문에서 계속하면 그때 문서를 놓고 읽는다", async () => {
  const h = setup();
  withOpenDoc(h);
  h.intake.open([fakeFile("big.pdf", 60 * MB)]);
  await tick();
  h.intake.continueLarge();
  await tick();
  assert.deepEqual(h.life, ["abandon", "release", "read:big.pdf"]);
  assert.equal(phaseOf(h).kind, "reading");
  assert.equal(h.store.getState().doc, null);
});

test("앞 문서를 놓은 뒤 읽기가 실패하면 오류 화면, 취소하면 첫 화면이다(되살리지 않는다)", async () => {
  const h = setup();
  withOpenDoc(h);
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  h.reads[0]!.done.reject(new Error("boom"));
  await tick();
  assert.deepEqual(phaseOf(h), { kind: "error", reason: "read-failed", name: "b.pdf" });
  withOpenDoc(h);
  h.intake.open([fakeFile("c.pdf")]);
  await tick();
  h.intake.cancel();
  assert.deepEqual(phaseOf(h), { kind: "empty" });
});

test("검사 중 취소하면 늦게 끝난 검사 결과를 버린다", async () => {
  const h = setup();
  h.heads["slow.pdf"] = deferred<void>();
  h.intake.open([fakeFile("slow.pdf")]);
  await tick();
  h.intake.cancel();
  assert.equal(phaseOf(h).kind, "empty");
  h.heads["slow.pdf"].resolve();
  await tick();
  assert.equal(phaseOf(h).kind, "empty");
  assert.equal(h.reads.length, 0);
});

test("검사 중 취소하고 다른 파일을 열면 앞 검사 결과는 끼어들지 못한다", async () => {
  const h = setup();
  h.heads["a.pdf"] = deferred<void>();
  h.intake.open([fakeFile("a.pdf")]);
  await tick();
  h.intake.cancel();
  h.intake.open([fakeFile("b.pdf")]);
  await tick();
  h.heads["a.pdf"].resolve();
  await tick();
  assert.deepEqual(h.reads.map((r) => r.file.name), ["b.pdf"]);
});
