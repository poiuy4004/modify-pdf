// 5단계 B3 과제 16: 찾기 창 [찾은 곳 가리기 표시]의 보기 — 단추 막힘, 진행률 바 값, 10초 문구, 끝·실패 줄.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { FindMarkState } from "../app/redact-find-state.ts";
import { findReady } from "../app/test-support/find-mark.ts";
import { findMarkBlockedWhy, findMarkView } from "./find-mark-view.ts";

const key = { expected: {} as never, fp: "f", pdfjs: 2, truncated: false };
const idle: FindMarkState = { kind: "idle", run: 0 };
const running = (phase: "open" | "work" | "find", next: number, total: number): FindMarkState => ({ kind: "running", run: 1, key, progress: { phase, next, total } });

test("찾은 곳이 없거나 막혔으면 단추는 비활성, 막힌 까닭은 제목에", () => {
  assert.equal(findMarkView(idle, "none", null, false).button.off, true);
  const b = findMarkView(idle, "blocked", "보기 전용 문서입니다", false).button;
  assert.equal(b.off, true);
  assert.equal(b.title, "찾은 곳 가리기 표시 — 보기 전용 문서입니다");
  assert.equal(findMarkView(idle, null, null, false).button.off, false);
});

test("덩어리 받는 중: 단추 막힘·안쪽 스피너 대상, 진행률 바 없음", () => {
  const v = findMarkView({ kind: "loading-chunk", run: 1, key }, "busy", null, false);
  assert.equal(v.button.off, true);
  assert.equal(v.button.spinner, true);
  assert.equal(v.progress, null);
  assert.equal(v.cancel, true);
});

test("계산 중: 총량 전에는 0/1 「문서를 여는 중」, 뒤에는 실제 n/N, 10초 뒤 문구", () => {
  assert.deepEqual(findMarkView(running("open", 0, 0), "busy", null, false).progress, { label: "찾은 곳 가리기 표시", value: 0, max: 1, detail: "문서를 여는 중" });
  const v = findMarkView(running("find", 6, 9), "busy", null, true);
  assert.deepEqual(v.progress, { label: "찾은 곳 가리기 표시", value: 6, max: 9, detail: "찾은 곳 표시 6/9" });
  assert.equal(v.button.spinner, false);
  assert.equal(v.slow, "문서가 커서 시간이 걸립니다");
  assert.equal(findMarkView(running("work", 2, 9), "busy", null, false).slow, null);
});

test("끝: 줄과 알림, 실패: 문구와 다시 시도", () => {
  const done: FindMarkState = {
    kind: "done", run: 1, fp: "f", present: {} as never, spoken: false,
    counts: { matches: 2, added: 2, already: 0, capped: 0, unplaced: 0, unreadPages: 0, pdfjs: 2, truncated: false },
  };
  const v = findMarkView(done, null, null, false);
  assert.deepEqual(v.lines, ["찾은 곳 2곳을 가리기 영역으로 표시했습니다"]);
  assert.equal(v.announce, "찾은 곳 2곳을 가리기 영역으로 표시했습니다");
  assert.equal(v.failed, null);
  // 다시 찾기의 lead 로 넘겼으면 화면은 알리지 않는다(찾기 창의 결과 알림이 이어 읽는다 — 고침 1 I3)
  assert.equal(findMarkView({ ...done, spoken: true }, null, null, false).announce, "");
  const f = findMarkView({ kind: "failed", run: 1, fp: "f", why: "error" }, null, null, false);
  assert.equal(f.failed, "영역을 표시하지 못했습니다");
  assert.equal(f.retry, true);
  assert.equal(f.announce, "영역을 표시하지 못했습니다");
  assert.equal(findMarkView(idle, null, null, false).announce, "");
});

test("막힌 까닭: 보기 전용이 먼저, 가리기 적용 확인 창이 열려 있으면 그 문구", () => {
  const s = findReady().getState();
  assert.equal(findMarkBlockedWhy(s), null);
  const dialog = { ...s, redactUi: { ...s.redactUi, apply: { kind: "error" as const, message: "x" } } };
  assert.equal(findMarkBlockedWhy(dialog), "가리기 적용 확인 창을 닫은 뒤 쓸 수 있습니다");
  assert.notEqual(findMarkBlockedWhy({ ...dialog, doc: { ...s.doc!, viewOnly: "encrypted" as never } }), "가리기 적용 확인 창을 닫은 뒤 쓸 수 있습니다");
});
