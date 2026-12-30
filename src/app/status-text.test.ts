import { test } from "node:test";
import assert from "node:assert/strict";
import { initialAppState, type AppState, type OpenDocument } from "./app-store.ts";
import { blockedDropText, editNoticeToRead, statusText } from "./status-text.ts";

const at = (over: Partial<AppState>): AppState => ({ ...initialAppState, ...over });

test("첫 화면·오류·암호 단계는 알릴 것이 없다(오류·암호 창은 스스로 알린다)", () => {
  assert.equal(statusText(initialAppState, 0), "");
  assert.equal(statusText(at({ phase: { kind: "error", reason: "damaged", name: "a.pdf" } }), 0), "");
  assert.equal(statusText(at({ phase: { kind: "password", name: "a.pdf", wrong: false, attempt: 1 } }), 0), "");
});

test("검사·읽기·열기 단계 문구와 안내", () => {
  assert.equal(statusText(at({ phase: { kind: "checking", name: "a.pdf", under: { kind: "empty" } } }), 0), "파일을 확인하는 중입니다.");
  const reading = at({ phase: { kind: "reading", name: "a.pdf", loaded: 0, total: 1 }, notice: "한 번에 한 파일만 열 수 있습니다" });
  assert.equal(statusText(reading, 0), "파일을 읽는 중입니다. 한 번에 한 파일만 열 수 있습니다.");
  assert.equal(statusText(at({ phase: { kind: "opening", name: "a.pdf" } }), 0), "문서를 여는 중입니다.");
});

test("놓기를 막았으면 단계에 맞는 문구를 덧붙인다", () => {
  const reading = at({ phase: { kind: "reading", name: "a.pdf", loaded: 0, total: 1 }, dropBlocked: true });
  assert.equal(statusText(reading, 0), `파일을 읽는 중입니다. ${blockedDropText("reading")}`);
  const confirm = at({ phase: { kind: "confirm-large", name: "a.pdf", size: 1 }, dropBlocked: true });
  assert.equal(statusText(confirm, 0), blockedDropText("confirm-large"));
  assert.match(blockedDropText("reading"), /읽기가 끝나거나 취소한 뒤/);
  assert.match(blockedDropText("confirm-large"), /\[계속\]이나 \[취소\]를 골라/);
});

test("문서가 열리면 안내 건수를 함께 알린다", () => {
  const doc = { name: "a.pdf" } as OpenDocument;
  assert.equal(statusText(at({ phase: { kind: "ready" }, doc }), 0), "a.pdf 문서를 열었습니다.");
  assert.equal(statusText(at({ phase: { kind: "ready" }, doc }), 2), "a.pdf 문서를 열었습니다. 문서 안내 2건이 있습니다.");
});

test("편집 알림은 새로 생겼을 때 한 번만 읽는다(같은 알림을 두 번 읽지 않는다)", () => {
  const one = { seq: 1, text: "쪽 2개를 삭제했습니다", undoable: true };
  const two = { seq: 2, text: "실행 취소했습니다", undoable: false };
  assert.equal(editNoticeToRead(null, one), "쪽 2개를 삭제했습니다");
  assert.equal(editNoticeToRead(one, one), null);
  assert.equal(editNoticeToRead(one, two), "실행 취소했습니다");
  assert.equal(editNoticeToRead(two, null), null, "알림이 닫혔다");
  // 같은 문구라도 새 편집이면 다시 읽는다
  assert.equal(editNoticeToRead(two, { ...two, seq: 3 }), "실행 취소했습니다");
});

test("편집 알림은 seq 가 아니라 알림 객체로 견준다: 다른 문서의 seq 1 알림도 새 알림이다(seq 는 문서마다 1부터)", () => {
  const oldDoc = { seq: 1, text: "3쪽을 삭제했습니다", undoable: true };
  const newDoc = { seq: 1, text: "3쪽을 삭제했습니다", undoable: true };
  assert.equal(editNoticeToRead(oldDoc, newDoc), "3쪽을 삭제했습니다");
});


test("과제 12 검토 Minor 8: 끼워 넣기가 끝나도 화면 상태 문구가 「문서를 열었습니다」로 바뀌어 다시 읽히지 않는다 — 넣는 중 문구는 일회성 알림으로", async () => {
  const { insertStatusToRead } = await import("./status-text.ts");
  const doc = { name: "a.pdf" } as OpenDocument;
  const insert = { name: "b.pdf", index: 2, total: 3, afterId: "a:0", phase: "checking", wrongPassword: false, attempt: 0, step: 2 } as const;
  const base = statusText(at({ phase: { kind: "ready" }, doc }), 0);
  assert.equal(statusText(at({ phase: { kind: "ready" }, doc, insert }), 0), base, "넣는 중에도 화면 상태 문구는 같다");
  assert.equal(insertStatusToRead(null, insert), "b.pdf 넣는 중 (2/3).");
  assert.equal(insertStatusToRead("b.pdf 넣는 중 (2/3).", insert), null, "같은 문구는 다시 읽지 않는다");
  assert.equal(insertStatusToRead("b.pdf 넣는 중 (2/3).", { ...insert, phase: "reading" }), "b.pdf 읽는 중 (2/3).");
  assert.equal(insertStatusToRead("b.pdf 넣는 중 (2/3).", null), null, "끝나면 아무것도 읽지 않는다(편집 알림이 이어서 읽힌다)");
});

test("최종 검토 Minor 5: 문서가 열린 채 검사·변경 경고·큰 파일 질문으로 갔다가 돌아와도 바탕 문구가 그대로다(「문서를 열었습니다」를 다시 읽지 않는다). 놓기를 막았으면 그 문구", () => {
  const doc = { name: "a.pdf" } as OpenDocument;
  const open = "a.pdf 문서를 열었습니다.";
  assert.equal(statusText(at({ phase: { kind: "checking", name: "b.pdf", under: { kind: "ready" } }, doc }), 0), open);
  assert.equal(statusText(at({ phase: { kind: "confirm-discard", name: "b.pdf" }, doc }), 0), open);
  assert.equal(statusText(at({ phase: { kind: "confirm-large", name: "b.pdf", size: 1 }, doc }), 0), open);
  assert.equal(statusText(at({ phase: { kind: "confirm-discard", name: "b.pdf" }, doc, dropBlocked: true }), 0), blockedDropText("confirm-discard"));
  // 문서가 없을 때(첫 화면에서 연 큰 파일)는 그대로 빈 문구
  assert.equal(statusText(at({ phase: { kind: "confirm-large", name: "b.pdf", size: 1 } }), 0), "");
});
