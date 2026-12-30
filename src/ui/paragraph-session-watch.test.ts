// 열린 문단 세션 지키기의 시험(5단계 D 과제 14 — 과제 13 검토 c1): 그 쪽이나 그 줄이 밑에서 바뀌면 세션을 말없이 닫는다
import assert from "node:assert/strict";
import { test } from "node:test";
import { openedStore, presentOf } from "../app/test-support/object-fixtures.ts";
import type { PageId } from "../core/doc-state.ts";
import { createParagraphSession, type ParagraphSession } from "./paragraph-session.ts";
import { PARAGRAPH_TEXT } from "../app/paragraph-text.ts";
import { ownChange, sessionOnPage, watchParagraphPage } from "./paragraph-session-watch.ts";

const P = "a".repeat(16);

function setup(said: string[] = []) {
  const store = openedStore();
  const [page, other] = presentOf(store).order as [PageId, PageId, PageId];
  const session = createParagraphSession();
  const s: ParagraphSession = { page, chain: [0, 1, 2], lines: [0, 1], text: "줄0 줄1", taken: [], reopened: false };
  session.open(s);
  const stop = watchParagraphPage(store, session, page, (t) => void said.push(t));
  const edit = (on: PageId, line: number) =>
    store.dispatch({ type: "line-commit", page: on, edit: { line, print: P, text: `고침${line}`, verdict: { tags: [], erased: 0, overflow: false } }, expected: presentOf(store) });
  return { store, session, page, other, stop, edit };
}

test("그 쪽의 줄 정보 판이 바뀌면(편집·실행 취소) 닫는다 — 다른 쪽의 편집·문서 밖 상태로는 닫지 않는다", () => {
  const a = setup();
  a.edit(a.other, 0);
  a.store.dispatch({ type: "zoom-changed", zoom: 1.5 });
  assert.notEqual(a.session.getState(), null);
  // 그 쪽의 줄 편집이 상태에 들어오면 닫는다 — 지킴의 몫으로는 옳다(그 줄 정보로 판정하던 세션은 낡았다). 사용자가 같은 쪽 줄 칸을 열어 이 길로
  // 문단 글을 잃는 일은 줄 칸 열기를 막아 없앤다(과제 14 검토 I1 — paragraphHoldsPage). 남는 길은 실행 취소·찾아 바꾸기 같은 문서 전체 동작이다
  a.edit(a.page, 2);
  assert.equal(a.session.getState(), null);
  const u = setup();
  u.store.dispatch({ type: "undo" }); // 이력이 비어 그대로 — 닫지 않는다
  assert.notEqual(u.session.getState(), null);
});

test("실행 취소로 그 쪽의 편집이 사라져도 닫는다", () => {
  const store = openedStore();
  const page = presentOf(store).order[0]!;
  store.dispatch({ type: "line-commit", page, edit: { line: 2, print: P, text: "앞 편집", verdict: { tags: [], erased: 0, overflow: false } }, expected: presentOf(store) });
  const session = createParagraphSession();
  session.open({ page, chain: [0, 1, 2], lines: [0, 1], text: "줄0 줄1", taken: [], reopened: false });
  watchParagraphPage(store, session, page);
  store.dispatch({ type: "undo" });
  assert.equal(session.getState(), null);
});

test("쪽 지우기·돌리기·차례 바꾸기면 닫는다", () => {
  const del = setup();
  const s1 = presentOf(del.store);
  del.store.dispatch({ type: "commit", next: { ...s1, order: s1.order.filter((p) => p !== del.page) } });
  assert.equal(del.session.getState(), null);
  const rot = setup();
  const s2 = presentOf(rot.store);
  rot.store.dispatch({ type: "commit", next: { ...s2, pages: { ...s2.pages, [rot.page]: { ...s2.pages[rot.page]!, rotation: 90 } } } });
  assert.equal(rot.session.getState(), null);
  const move = setup();
  const s3 = presentOf(move.store);
  move.store.dispatch({ type: "commit", next: { ...s3, order: [...s3.order].reverse() } });
  assert.equal(move.session.getState(), null);
});

test("세션이 닫히면 지킴을 푼다 — 그 뒤 새로 연 세션은 앞 지킴이 닫지 않는다", () => {
  const a = setup();
  a.session.close();
  const next: ParagraphSession = { page: a.page, chain: [0, 1, 2], lines: [1, 2], text: "새 세션", taken: [], reopened: false };
  a.session.open(next);
  a.edit(a.page, 2);
  assert.equal(a.session.getState(), next);
});

test("문단 글을 고쳐도(세션 update) 닫지 않는다", () => {
  const a = setup();
  assert.equal(a.session.update({ text: "고친 글" }), true);
  assert.equal(a.session.getState()?.text, "고친 글");
});

test("sessionOnPage: 이 쪽의 세션만 — 다른 쪽 세션의 글을 고쳐도 다른 쪽 층의 값은 그대로 null(다시 그리지 않는다, 과제 13 검토 r1)", () => {
  const a = setup();
  assert.equal(sessionOnPage(a.session, a.page), a.session.getState());
  assert.equal(sessionOnPage(a.session, a.other), null);
  a.session.update({ text: "고침" });
  assert.equal(sessionOnPage(a.session, a.other), null);
  assert.equal(sessionOnPage(a.session, a.page)?.text, "고침");
  a.session.close();
  assert.equal(sessionOnPage(a.session, a.page), null);
});

// 과제 14 고침 2회차(G1 — B): 밑에서 바뀌어 닫으면 say 로 알린다. 세션 자신의 끝내기·[원래대로](ownChange 안의 dispatch)는 알리지 않는다
test("밖의 변화(실행 취소로 줄 정보 판이 바뀜)로 닫으면 닫힘 문구를 한 번 알린다", () => {
  const said: string[] = [];
  const store = openedStore();
  const page = presentOf(store).order[0]!;
  store.dispatch({ type: "line-commit", page, edit: { line: 2, print: P, text: "앞 편집", verdict: { tags: [], erased: 0, overflow: false } }, expected: presentOf(store) });
  const session = createParagraphSession();
  session.open({ page, chain: [0, 1, 2], lines: [0, 1], text: "줄0 줄1", taken: [], reopened: false });
  watchParagraphPage(store, session, page, (t) => void said.push(t));
  store.dispatch({ type: "undo" });
  assert.equal(session.getState(), null);
  assert.deepEqual(said, [PARAGRAPH_TEXT.closedByChange]);
});

test("ownChange 안의 동기 dispatch 로 닫히면 알리지 않는다, 끝나면 표지가 걷혀 새 세션의 밖 변화는 알린다(던져도 걷힌다)", () => {
  const said: string[] = [];
  const a = setup(said);
  ownChange(a.session, () => a.edit(a.page, 2));
  assert.equal(a.session.getState(), null);
  assert.equal(said.length, 0);
  a.session.open({ page: a.page, chain: [0, 1, 2], lines: [0, 1], text: "다시", taken: [], reopened: false });
  watchParagraphPage(a.store, a.session, a.page, (t) => void said.push(t));
  assert.throws(() => ownChange(a.session, () => { throw new Error("x"); }));
  a.edit(a.page, 1);
  assert.deepEqual(said, [PARAGRAPH_TEXT.closedByChange]);
});
