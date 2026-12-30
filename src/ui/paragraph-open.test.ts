// 문단 열기의 시험(5단계 D 과제 13 — paragraph-open.ts): 세션 열기, 낡은 답(stale)은 한 번 다시 묻고 문구를 보이지 않는다, 막힌 줄의 까닭 문구, 끊김
import assert from "node:assert/strict";
import { test } from "node:test";
import { PARAGRAPH_TEXT, paragraphRefusalText } from "../app/paragraph-text.ts";
import { openedStore } from "../app/test-support/object-fixtures.ts";
import type { LineInfo } from "../core/line-info.ts";
import type { ParagraphCandidate, ParagraphJudgement } from "../core/paragraph-info.ts";
import type { ParagraphWiring } from "./object-host.ts";
import { openParagraph, paragraphFlowOf } from "./paragraph-open.ts";
import { createParagraphSession } from "./paragraph-session.ts";

const P = "a".repeat(16);
const INFOS = [0, 1, 2].map((n) => ({ line: n, print: P, text: `줄${n}` }) as LineInfo);

function wiringOf(candidate: () => ParagraphCandidate | Promise<ParagraphCandidate>, judge: () => Promise<ParagraphJudgement> = async () => { throw new Error("묻지 않는다"); }) {
  const store = openedStore();
  const page = store.getState().doc!.history.present.order[0]!;
  const engine = { paragraphCandidate: async () => candidate(), paragraphJudge: judge };
  const wiring: ParagraphWiring = { store, engine, session: createParagraphSession() };
  let k = 0; // 부를 때마다 다른 글 — 같은 편집은 상태를 바꾸지 않는다
  const bump = () => store.dispatch({ type: "line-commit", page, edit: { line: 2, print: P, text: `끼어듦${k++}`, verdict: { tags: [], erased: 0, overflow: false } }, expected: store.getState().doc!.history.present });
  return { wiring, page, bump };
}

test("받아지면 세션을 열고 null — 처음 상자는 누른 줄과 다음 줄(PARAGRAPH_AUTO_SUGGEST 거짓)", async () => {
  const { wiring, page } = wiringOf(() => ({ chain: [0, 1, 2], refusal: null }));
  assert.equal(await openParagraph(wiring, page, 0, INFOS), null);
  assert.deepEqual(wiring.session.getState(), { page, chain: [0, 1, 2], lines: [0, 1], text: "줄0 줄1", taken: [], reopened: false });
  assert.equal(paragraphFlowOf(wiring), paragraphFlowOf(wiring)); // 연결마다 흐름 하나
});

test("낡은 답(stale)은 한 번 다시 묻는다 — 둘째도 낡으면 문구 없이 빈 글(거절 문구를 보이지 않는다)", async () => {
  let n = 0;
  const once = wiringOf(() => (n++ === 0 && once.bump(), { chain: [0, 1, 2], refusal: null }));
  assert.equal(await openParagraph(once.wiring, once.page, 0, INFOS), null);
  assert.equal(n, 2);
  assert.notEqual(once.wiring.session.getState(), null);
  const always = wiringOf(() => (always.bump(), { chain: [0, 1, 2], refusal: null }));
  assert.equal(await openParagraph(always.wiring, always.page, 0, INFOS), "");
  assert.equal(always.wiring.session.getState(), null);
});

test("막힌 줄이면 문단 문구로 그 까닭을(검토 m7·과제 13 검토 m2 — 가려진 줄은 누른 줄이 아닐 수 있다), 줄 까닭이 없으면 문단 거절 문구", async () => {
  const form = wiringOf(() => ({ chain: [], refusal: "blocked", block: "form" }));
  assert.equal(await openParagraph(form.wiring, form.page, 0, INFOS), "여러 곳에서 함께 쓰는 내용 안의 글이 들어 있어 문단으로 편집할 수 없습니다.");
  const redacted = wiringOf(() => ({ chain: [], refusal: "blocked", block: "redacted" }));
  assert.equal(await openParagraph(redacted.wiring, redacted.page, 0, INFOS), "가린 영역에 든 줄이 있어 문단으로 편집할 수 없습니다.");
  const other = wiringOf(() => ({ chain: [], refusal: "blocked", block: "vertical" }));
  assert.equal(await openParagraph(other.wiring, other.page, 0, INFOS), paragraphRefusalText("blocked"));
  const page = wiringOf(() => ({ chain: [], refusal: "blocked" }));
  assert.equal(await openParagraph(page.wiring, page.page, 0, INFOS), paragraphRefusalText("blocked"));
  const shape = wiringOf(() => ({ chain: [], refusal: "shape" }));
  assert.equal(await openParagraph(shape.wiring, shape.page, 0, INFOS), "이 줄은 문단으로 묶을 수 없습니다.");
  assert.equal(shape.wiring.session.getState(), null);
});

test("기다리는 사이 끊기면(signal) 세션을 열지 않는다", async () => {
  const ctl = new AbortController();
  const { wiring, page } = wiringOf(() => (ctl.abort(), { chain: [0, 1, 2], refusal: null }));
  await openParagraph(wiring, page, 0, INFOS, ctl.signal);
  assert.equal(wiring.session.getState(), null);
});

test("엔진이 실패하면 던지지 않고 실패 문구(과제 13 검토 V1 — 첫 화면에 문구를 두지 않는다), 끊겼으면 null", async () => {
  const failing = wiringOf(async () => { throw new Error("엔진 오류"); });
  assert.equal(await openParagraph(failing.wiring, failing.page, 0, INFOS), PARAGRAPH_TEXT.openFailed);
  assert.equal(PARAGRAPH_TEXT.openFailed, "문단을 찾지 못했습니다. 다시 눌러 주세요.");
  assert.equal(failing.wiring.session.getState(), null);
  const ctl = new AbortController();
  const cut = wiringOf(async () => { ctl.abort(); throw new Error("끊김"); });
  assert.equal(await openParagraph(cut.wiring, cut.page, 0, INFOS, ctl.signal), null);
});

test("문단 세션이 이미 열려 있으면 둘째 열기를 받지 않는다 — 앞 세션(고치던 글)을 말없이 바꾸지 않는다(과제 13 검토 c3)", async () => {
  let asked = 0;
  const { wiring, page } = wiringOf(() => (asked++, { chain: [0, 1, 2], refusal: null }));
  const first = { page, chain: [0, 1, 2], lines: [0, 1], text: "고치던 글", taken: [], reopened: false };
  wiring.session.open(first);
  assert.equal(await openParagraph(wiring, page, 1, INFOS), PARAGRAPH_TEXT.openBusy);
  assert.equal(PARAGRAPH_TEXT.openBusy, "고치던 문단을 끝내거나 취소한 뒤 다시 눌러 주세요.");
  assert.equal(asked, 0); // 엔진에 묻지도 않는다
  assert.equal(wiring.session.getState(), first);
  // 기다리는 사이에 다른 세션이 열렸어도 덮지 않는다
  const late = wiringOf(() => (late.wiring.session.open(first), { chain: [0, 1, 2], refusal: null }));
  assert.equal(await openParagraph(late.wiring, late.page, 0, INFOS), PARAGRAPH_TEXT.openBusy);
  assert.equal(late.wiring.session.getState(), first);
});

test("연 세션은 그 쪽이 밑에서 바뀌면 닫힌다(과제 13 검토 c1 — paragraph-session-watch.ts 를 건다)", async () => {
  const { wiring, page, bump } = wiringOf(() => ({ chain: [0, 1, 2], refusal: null }));
  const said: string[] = [];
  assert.equal(await openParagraph(wiring, page, 0, INFOS, undefined, undefined, (t) => void said.push(t)), null);
  assert.notEqual(wiring.session.getState(), null);
  bump();
  assert.equal(wiring.session.getState(), null);
  assert.deepEqual(said, [PARAGRAPH_TEXT.closedByChange]); // 받은 say 로 닫힘을 알린다(과제 14 고침 2회차 G1)
});

test("기다리는 사이 줄 입력 칸에 글을 쳤으면(clean 이 거짓) 세션을 열지 않고 빈 글 — 친 글을 말없이 버리지 않는다(과제 13 검토 m1)", async () => {
  const { wiring, page } = wiringOf(() => ({ chain: [0, 1, 2], refusal: null }));
  let clean = true;
  const typed = openParagraph(wiring, page, 0, INFOS, undefined, () => clean);
  clean = false; // 답을 기다리는 사이에 친다
  assert.equal(await typed, "");
  assert.equal(wiring.session.getState(), null);
  assert.equal(await openParagraph(wiring, page, 0, INFOS, undefined, () => true), null);
});

// 과제 14 고침 3회차(R2-m1): 자기 끝내기·[원래대로]의 표지는 흐름의 commit(동기 dispatch 한 번)에만 선다
const OK: ParagraphJudgement = { ok: true, verdict: { lines: 2, grown: 0, overlap: false }, unchanged: false, flow: [], overlaps: [], box: [0, 0, 1, 1] };
const CHAIN = (): ParagraphCandidate => ({ chain: [0, 1, 2], refusal: null });

test("자기 끝내기로 넣으면 지킴이 닫아도 알리지 않는다 — 그 뒤 [원래대로]도 알리지 않는다", async () => {
  const { wiring, page } = wiringOf(CHAIN, async () => OK);
  const said: string[] = [];
  assert.equal(await openParagraph(wiring, page, 0, INFOS, undefined, undefined, (t) => void said.push(t)), null);
  const j = await paragraphFlowOf(wiring).finish(page, { lines: [0, 1], prints: [P, P], text: "고친 문단" }, false);
  assert.equal(j.ok, true);
  assert.equal(wiring.session.getState(), null);
  assert.equal(said.length, 0);
  assert.equal(await openParagraph(wiring, page, 0, INFOS, undefined, undefined, (t) => void said.push(t)), null);
  assert.notEqual(wiring.session.getState(), null);
  paragraphFlowOf(wiring).revert(page, 0);
  assert.equal(wiring.session.getState(), null);
  assert.equal(said.length, 0);
});

test("끝내기 판정을 기다리는 동안 밖에서 그 쪽이 바뀌면 닫힘을 알린다(표지는 판정 동안 서지 않는다)", async () => {
  let answer: (j: ParagraphJudgement) => void = () => {};
  const { wiring, page, bump } = wiringOf(CHAIN, () => new Promise((r) => { answer = r; }));
  const said: string[] = [];
  assert.equal(await openParagraph(wiring, page, 0, INFOS, undefined, undefined, (t) => void said.push(t)), null);
  const finishing = paragraphFlowOf(wiring).finish(page, { lines: [0, 1], prints: [P, P], text: "고친 문단" }, false);
  await Promise.resolve();
  bump();
  assert.equal(wiring.session.getState(), null);
  assert.deepEqual(said, [PARAGRAPH_TEXT.closedByChange]);
  answer(OK);
  assert.deepEqual(await finishing, { ok: false, reason: "stale" });
});
