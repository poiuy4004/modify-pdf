// [문단으로 편집] 단추의 걸음 시험(5단계 D 과제 13 검토 I1 — paragraph-toggle-steps.ts): 조각 받기 실패·열기 결과·끊김, 막힘, 같은 자리의 문구 우선순위
import assert from "node:assert/strict";
import { test } from "node:test";
import { openWith, TOGGLE_TEXT, toggleBlocked, toggleNote } from "./paragraph-toggle-steps.ts";

const ui = (answer: string | null, onOpen?: () => void) => async () => ({ openParagraph: async () => (onOpen?.(), answer) });

test("openWith: 조각을 받지 못하면 loadFailed, 받으면 열기의 답(null = 열림, 글 = 까닭) 그대로", async () => {
  const live = new AbortController().signal;
  assert.equal(await openWith(async (): Promise<{ openParagraph(): Promise<string | null> }> => { throw new Error("불러오기 실패"); }, (m) => m.openParagraph(), live), TOGGLE_TEXT.loadFailed);
  assert.equal(await openWith(ui(null), (m) => m.openParagraph(), live), null);
  assert.equal(await openWith(ui("이 줄은 문단으로 묶을 수 없습니다."), (m) => m.openParagraph(), live), "이 줄은 문단으로 묶을 수 없습니다.");
  assert.equal(await openWith(ui(""), (m) => m.openParagraph(), live), ""); // 낡은 답 — 보일 것 없음
});

test("openWith: 끊기면(언마운트) 어느 길이든 undefined — 사라진 컴포넌트의 상태를 건드리지 않는다", async () => {
  const ctl = new AbortController();
  assert.equal(await openWith(async () => { ctl.abort(); throw new Error("x"); }, (m: { openParagraph(): Promise<string | null> }) => m.openParagraph(), ctl.signal), undefined);
  const c2 = new AbortController();
  let asked = false;
  assert.equal(await openWith(async () => (c2.abort(), { openParagraph: async () => ((asked = true), null) }), (m) => m.openParagraph(), c2.signal), undefined);
  assert.equal(asked, false); // 받는 사이 끊겼으면 열기를 묻지 않는다
  const c3 = new AbortController();
  assert.equal(await openWith(ui(null, () => c3.abort()), (m) => m.openParagraph(), c3.signal), undefined);
});

test("toggleBlocked: 양식 모드·고치던 글·줄 정보 없음(m4 — 빈 글로 열지 않는다)이면 막힌다", () => {
  assert.equal(toggleBlocked(false, false, 3), false);
  assert.equal(toggleBlocked(true, false, 3), true);
  assert.equal(toggleBlocked(false, true, 3), true);
  assert.equal(toggleBlocked(false, false, 0), true);
});

test("toggleNote: 양식 > 고치던 글 > 바쁨(스피너가 보일 때만) > 남은 문구, 줄 정보 없음은 조용히", () => {
  // 차례: formOn, dirty, busy, spin, note
  assert.equal(toggleNote(true, true, true, true, "까닭"), TOGGLE_TEXT.formOn);
  assert.equal(toggleNote(false, true, true, true, "까닭"), TOGGLE_TEXT.dirty);
  assert.equal(toggleNote(false, false, true, true, "까닭"), TOGGLE_TEXT.busy);
  assert.equal(toggleNote(false, false, true, false, "까닭"), "");
  assert.equal(toggleNote(false, false, false, false, "까닭"), "까닭");
});
