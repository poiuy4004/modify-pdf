import { test } from "node:test";
import assert from "node:assert/strict";
import type { EngineRequest, EngineResponse } from "./protocol.ts";
import { createSession } from "./session.ts";
import { describeError } from "./describe-error.ts";
import { attachWorker, createFatal } from "./worker-handler.ts";
import type { WorkerScopeLike } from "./worker-handler.ts";
import { readFixture } from "./test-support/fixtures.ts";

const tick = () => new Promise<void>((r) => setImmediate(r));

function fakeScope(failures: number) {
  const sent: EngineResponse[] = [];
  let left = failures;
  let closed = false;
  const scope: WorkerScopeLike & { close(): void; fire(data: EngineRequest): void; fireMessageError(): void; fireRejection(r: unknown): void } = {
    onmessage: null,
    onmessageerror: null,
    onunhandledrejection: null,
    postMessage(res: EngineResponse) {
      if (left > 0) {
        left--;
        throw new Error("DataCloneError");
      }
      sent.push(res);
    },
    close() {
      closed = true;
    },
    fire(data) {
      scope.onmessage?.({ data });
    },
    fireMessageError() {
      scope.onmessageerror?.();
    },
    fireRejection(reason) {
      scope.onunhandledrejection?.({ reason, preventDefault() {} });
    },
  };
  return { scope, sent, isClosed: () => closed };
}

test("worker: 응답 postMessage 가 던져도 그 요청 id 로 internal 오류를 보낸다", async () => {
  const { scope, sent } = fakeScope(1);
  attachWorker(scope, createSession({ onInternalError: () => undefined }), () => undefined);
  scope.fire({ id: 7, type: "close" });
  await tick();
  assert.equal(sent.length, 1);
  const res = sent[0];
  assert.ok(res && !res.ok && res.id === 7 && res.error.code === "internal");
});

test("worker: 오류 응답마저 못 보내면 부모가 죽음을 통지받는 경로(fatal)를 타고, close 로 조용히 끝내지 않는다", async () => {
  const { scope, isClosed } = fakeScope(2);
  const fatals: unknown[] = [];
  attachWorker(scope, createSession({ onInternalError: () => undefined }), (e) => fatals.push(e));
  scope.fire({ id: 1, type: "close" });
  await tick();
  assert.equal(fatals.length, 1);
  assert.equal(isClosed(), false, "self.close() 는 부모에 아무 이벤트도 없어 요청이 영원히 대기한다");
});

test("worker: fatal 은 고정 문구의 새 오류를 던지고 원문은 훅으로만 보낸다", () => {
  const scheduled: Array<() => void> = [];
  const seen: unknown[] = [];
  const fatal = createFatal((e) => seen.push(e), (fn) => scheduled.push(fn));
  const original = new Error("비밀 암호 hunter2 와 파일 내용");
  fatal(original);
  assert.deepEqual(seen, [original]);
  assert.equal(scheduled.length, 1);
  assert.throws(() => scheduled[0]?.(), (e) => e instanceof Error && e !== original && !e.message.includes("hunter2"));
});

test("describeError: 이름과 첫 스택 줄만, 메시지는 넣지 않는다", () => {
  const e = new TypeError("secret-pw 가 들어 있는 메시지");
  const text = describeError(e);
  assert.ok(text.startsWith("TypeError"));
  assert.ok(!text.includes("secret-pw"));
  assert.equal(describeError("문자열 원문 secret"), "비 Error 예외");
});

test("describeError: 여러 줄 메시지 안의 \"at \" 줄을 스택 줄로 고르지 않는다(최종 검토 F4)", () => {
  const e = new Error("머리\n    at secret-content (문서 내용)\n끝");
  const text = describeError(e);
  assert.ok(!text.includes("secret-content"), text);
  assert.match(text, /^Error at /);
  // 만든 뒤 메시지를 바꿔도 메시지 안의 줄은 고르지 않는다
  const changed = new Error("처음");
  changed.message = "바뀐\n    at secret-later";
  assert.ok(!describeError(changed).includes("secret-later"));
  // 스택 머리가 이름·메시지와 맞지 않으면 어디까지가 메시지인지 모르므로 스택 줄을 고르지 않는다
  const odd = new Error("x");
  odd.stack = "다른 머리\n    at secret-odd";
  assert.equal(describeError(odd), "Error (스택 없음)");
});

test("worker: 정상 요청은 응답과 transfer 로 보낸다", async () => {
  const { scope, sent } = fakeScope(0);
  attachWorker(scope, createSession(), () => undefined);
  scope.fire({ id: 1, type: "open", sourceId: "s", bytes: readFixture("ko-nanumgothic.pdf").slice().buffer as ArrayBuffer });
  await tick();
  assert.ok(sent[0]?.ok);
});

test("worker: messageerror·unhandledrejection 은 화면이 죽음으로 알 수 있게 치명 오류로 올린다", () => {
  const { scope } = fakeScope(0);
  const fatals: unknown[] = [];
  attachWorker(scope, createSession(), (e) => fatals.push(e));
  scope.fireMessageError();
  scope.fireRejection(new Error("x"));
  assert.equal(fatals.length, 2);
});
