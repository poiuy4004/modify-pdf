import { test } from "node:test";
import assert from "node:assert/strict";
import type { Match } from "../core/find.ts";
import { initialFind, isFindAction, reduceFind, refind, revealPending, type FindState } from "./find-reduce.ts";

const m = (page: number, offset = 0): Match => ({ page, start: { item: 0, offset }, end: { item: 0, offset: offset + 1 } });

function searching(query = "ab"): FindState {
  return reduceFind(reduceFind(initialFind, { type: "find-open" }), { type: "find-query", query });
}

test("열기: open, 포커스 요청 번호가 오른다. 검색어가 없으면 찾지 않는다", () => {
  const s = reduceFind(initialFind, { type: "find-open" });
  assert.equal(s.open, true);
  assert.equal(s.focus, initialFind.focus + 1);
  assert.equal(s.status, "idle");
});

test("검색어: 판 번호를 올리고 결과를 비우고 찾는 중이 된다. 접어서 같으면 그대로", () => {
  const s = searching("Ab");
  assert.equal(s.status, "searching");
  assert.equal(s.query, "Ab");
  assert.equal(reduceFind(s, { type: "find-query", query: "Ab" }), s);
  const blank = reduceFind(s, { type: "find-query", query: "   " });
  assert.equal(blank.status, "idle");
  assert.ok(blank.run > s.run);
});

test("쪽 결과: 판 번호가 다르면 버린다(늦은 결과)", () => {
  const s = searching();
  assert.equal(reduceFind(s, { type: "find-page", run: s.run - 1, page: 0, matches: [m(0)], hasText: true }), s);
});

test("쪽 결과는 문서 순서로 끼우고, 첫 일치가 현재가 되어 드러내기를 요청한다", () => {
  let s = searching();
  s = reduceFind(s, { type: "find-page", run: s.run, page: 3, matches: [m(3), m(3, 5)], hasText: true });
  assert.equal(s.current, 0);
  const reveal = s.reveal;
  assert.ok(reveal > initialFind.reveal);
  s = reduceFind(s, { type: "find-page", run: s.run, page: 4, matches: [], hasText: true });
  // 앞으로 돌아와 앞 쪽 결과가 오면 앞에 끼우고 현재 번호를 밀어 같은 일치를 가리킨다
  s = reduceFind(s, { type: "find-page", run: s.run, page: 1, matches: [m(1)], hasText: true });
  assert.deepEqual(s.matches.map((x) => x.page), [1, 3, 3]);
  assert.equal(s.current, 1);
  assert.equal(s.reveal, reveal);
  assert.equal(s.searchedPages, 3);
  assert.equal(s.textPages, 3);
});

test("실패한 쪽과 끝: failedPages, truncated, done", () => {
  let s = searching();
  s = reduceFind(s, { type: "find-page-failed", run: s.run, page: 0 });
  s = reduceFind(s, { type: "find-page", run: s.run, page: 1, matches: [], hasText: false });
  s = reduceFind(s, { type: "find-done", run: s.run, truncated: true });
  assert.equal(s.failedPages, 1);
  assert.equal(s.searchedPages, 2);
  assert.equal(s.textPages, 0);
  assert.equal(s.status, "done");
  assert.equal(s.truncated, true);
});

test("다시 시도: 같은 검색어로 판 번호를 올려 처음부터", () => {
  let s = searching();
  s = reduceFind(s, { type: "find-page-failed", run: s.run, page: 0 });
  s = reduceFind(s, { type: "find-done", run: s.run, truncated: false });
  const r = reduceFind(s, { type: "find-retry" });
  assert.equal(r.status, "searching");
  assert.equal(r.failedPages, 0);
  assert.ok(r.run > s.run);
});

test("이동: 다음·이전, 끝에서 돈다. 드러내기 번호가 오른다", () => {
  let s = searching();
  s = reduceFind(s, { type: "find-page", run: s.run, page: 0, matches: [m(0), m(0, 3)], hasText: true });
  const r0 = s.reveal;
  s = reduceFind(s, { type: "find-move", dir: 1, fromPage: 0 });
  assert.equal(s.current, 1);
  s = reduceFind(s, { type: "find-move", dir: 1, fromPage: 0 });
  assert.equal(s.current, 0);
  assert.equal(s.reveal, r0 + 2);
  s = reduceFind(s, { type: "find-move", dir: -1, fromPage: 0 });
  assert.equal(s.current, 1);
});

test("이동: 일치가 없으면 그대로", () => {
  const s = searching();
  assert.equal(reduceFind(s, { type: "find-move", dir: 1, fromPage: 0 }), s);
});

test("닫기: 결과·강조를 버리고 진행 중 검색을 끊는다(판 번호). 검색어는 남긴다", () => {
  let s = searching("계약");
  s = reduceFind(s, { type: "find-page", run: s.run, page: 0, matches: [m(0)], hasText: true });
  const c = reduceFind(s, { type: "find-close" });
  assert.equal(c.open, false);
  assert.equal(c.query, "계약");
  assert.deepEqual(c.matches, []);
  assert.equal(c.current, null);
  assert.equal(c.status, "idle");
  assert.ok(c.run > s.run);
  // 다시 열면 같은 검색어로 다시 찾는다
  const o = reduceFind(c, { type: "find-open" });
  assert.equal(o.status, "searching");
  assert.ok(o.run > c.run);
});

test("이미 열려 있으면 열기는 포커스 요청만", () => {
  const s = searching();
  const o = reduceFind(s, { type: "find-open" });
  assert.equal(o.run, s.run);
  assert.equal(o.focus, s.focus + 1);
});

test("닫혀 있을 때 온 쪽 결과·이동은 버린다", () => {
  const c = reduceFind(searching(), { type: "find-close" });
  assert.equal(reduceFind(c, { type: "find-page", run: c.run, page: 0, matches: [m(0)], hasText: true }), c);
  assert.equal(reduceFind(c, { type: "find-move", dir: 1, fromPage: 0 }), c);
});

test("끝·실패 알림도 판 번호가 다르면 버린다(늦은 결과)", () => {
  const s = searching();
  assert.equal(reduceFind(s, { type: "find-done", run: s.run - 1, truncated: false }), s);
  assert.equal(reduceFind(s, { type: "find-page-failed", run: s.run - 1, page: 0 }), s);
});

test("찾는 중 멈춤: 지금까지 결과는 두고 끝난 상태(stopped)가 된다. 판 번호를 올려 늦은 결과를 버린다", () => {
  let s = searching();
  s = reduceFind(s, { type: "find-page", run: s.run, page: 0, matches: [m(0)], hasText: true });
  const st = reduceFind(s, { type: "find-stop" });
  assert.equal(st.status, "done");
  assert.equal(st.stopped, true);
  assert.equal(st.open, true);
  assert.deepEqual(st.matches, s.matches);
  assert.equal(st.current, 0);
  assert.ok(st.run > s.run);
  assert.equal(reduceFind(st, { type: "find-page", run: s.run, page: 1, matches: [m(1)], hasText: true }), st);
  // 찾는 중이 아니면 멈출 것이 없다
  assert.equal(reduceFind(st, { type: "find-stop" }), st);
  // 다시 시도·검색어 변경은 멈춤 표시를 지운다
  assert.equal(reduceFind(st, { type: "find-retry" }).stopped, false);
});

test("사용자가 스스로 움직이면 기다리던 드러내기를 버린다(pending 거짓). 다음 이동은 새로 요청한다", () => {
  let s = searching();
  s = reduceFind(s, { type: "find-page", run: s.run, page: 0, matches: [m(0), m(0, 3)], hasText: true });
  assert.equal(revealPending(s), true);
  const u = reduceFind(s, { type: "find-user-scroll" });
  assert.equal(revealPending(u), false);
  assert.equal(u.current, 0);
  // 버릴 것이 없으면 같은 상태(휠마다 다시 그리지 않게)
  assert.equal(reduceFind(u, { type: "find-user-scroll" }), u);
  const n = reduceFind(u, { type: "find-move", dir: 1, fromPage: 0 });
  assert.equal(revealPending(n), true);
});

test("검색 시작 뒤 사용자가 움직였으면 첫 결과가 와도 현재로 삼거나 옮기지 않는다(– / N). 다음 판에서는 다시 옮긴다", () => {
  let s = searching();
  s = reduceFind(s, { type: "find-user-scroll" });
  s = reduceFind(s, { type: "find-page", run: s.run, page: 5, matches: [m(5)], hasText: true });
  assert.equal(s.current, null);
  assert.equal(revealPending(s), false);
  // Enter: 현재 쪽 기준으로 다음
  const n = reduceFind(s, { type: "find-move", dir: 1, fromPage: 2 });
  assert.equal(n.current, 0);
  assert.equal(revealPending(n), true);
  // 새 검색어 → 다시 첫 결과로 옮긴다
  let q = reduceFind(s, { type: "find-query", query: "cd" });
  q = reduceFind(q, { type: "find-page", run: q.run, page: 1, matches: [m(1)], hasText: true });
  assert.equal(q.current, 0);
  assert.equal(revealPending(q), true);
});

test("isFindAction: 찾기 동작은 이름 앞머리가 아니라 명시 목록으로 가린다(최종 검토 F11)", () => {
  for (const type of ["find-open", "find-close", "find-query", "find-retry", "find-page", "find-page-failed", "find-done", "find-move", "find-stop", "find-user-scroll"]) {
    assert.equal(isFindAction({ type }), true, type);
  }
  // find- 로 시작해도 목록에 없는 동작은 찾기 리듀서로 가지 않는다
  assert.equal(isFindAction({ type: "find-something-new" }), false);
  assert.equal(isFindAction({ type: "zoom-changed" }), false);
  assert.equal(isFindAction({ type: "toString" }), false);
});

test("다시 찾기(restart)는 settled 를 이어받는다: 사용자가 버린 드러내기가 검색어를 바꾼 뒤 되살아나지 않는다(과제 13 검토 1)", () => {
  let s = searching("ab");
  s = reduceFind(s, { type: "find-page", run: s.run, page: 2, matches: [m(2)], hasText: true });
  assert.equal(revealPending(s), true);
  s = reduceFind(s, { type: "find-user-scroll" });
  assert.equal(revealPending(s), false);
  const settled = s.settled;
  for (const next of [
    reduceFind(s, { type: "find-query", query: "abc" }),
    reduceFind(s, { type: "find-retry" }),
    reduceFind(s, { type: "find-close" }),
  ]) {
    assert.equal(next.settled, settled);
    assert.equal(revealPending(next), false);
  }
});

test("최종 검토 Minor 1: 다음·이전(find-move)은 이동 번호(moves)를 올리고 새 판에서도 이어진다 — 편집 뒤 다시 찾은 판에서 현재가 없을 때의 첫 ⌘G 도 「이동」으로 읽힌다. 첫 결과가 저절로 현재가 될 때는 오르지 않는다", () => {
  let s = reduceFind(reduceFind(initialFind, { type: "find-open" }), { type: "find-query", query: "가" });
  s = reduceFind(s, { type: "find-page", run: s.run, page: 0, matches: [m(0)], hasText: true });
  assert.equal(s.current, 0);
  assert.equal(s.moves, 0); // 저절로 현재가 됨
  s = reduceFind(s, { type: "find-move", dir: 1, fromPage: 0 });
  assert.equal(s.moves, 1);
  // 편집 뒤 다시 찾기: 사용자가 움직인 것처럼(follow 거짓) — 첫 결과가 와도 현재가 없다
  s = reduceFind(reduceFind(s, { type: "find-retry" }), { type: "find-user-scroll" });
  s = reduceFind(s, { type: "find-page", run: s.run, page: 0, matches: [m(0)], hasText: true });
  s = reduceFind(s, { type: "find-done", run: s.run, truncated: false });
  assert.equal(s.current, null);
  assert.equal(s.moves, 1);
  s = reduceFind(s, { type: "find-move", dir: 1, fromPage: 0 });
  assert.equal(s.current, 0);
  assert.equal(s.moves, 2);
});

// 4단계 B 과제 11: 바꾸기 줄(replace·replacement)과 [바꾸기] 뒤 다음 일치(D30 — resume)
const at = (page: number, item: number, offset: number): Match => ({ page, start: { item, offset }, end: { item, offset: offset + 1 } });

function found(query = "ab", pages: readonly [number, Match[]][] = [[0, [at(0, 0, 0), at(0, 2, 0)]], [1, [at(1, 0, 3)]]]): FindState {
  let s = searching(query);
  for (const [page, matches] of pages) s = reduceFind(s, { type: "find-page", run: s.run, page, matches, hasText: true });
  return reduceFind(s, { type: "find-done", run: s.run, truncated: false });
}

test("find-replace-open 은 창을 열고 replace 참, 포커스 요청은 바꿀 말 칸으로(focusReplace). find-open 은 찾을 말 칸으로", () => {
  const s = reduceFind(initialFind, { type: "find-replace-open" });
  assert.equal(s.open, true);
  assert.equal(s.replace, true);
  assert.equal(s.focusReplace, true);
  assert.equal(s.focus, initialFind.focus + 1);
  // 이미 열린 창에서 다시 누르면 포커스 요청만 다시
  const again = reduceFind(s, { type: "find-replace-open" });
  assert.equal(again.focus, s.focus + 1);
  assert.equal(again.run, s.run);
  const find = reduceFind(again, { type: "find-open" });
  assert.equal(find.focusReplace, false);
  assert.equal(find.replace, true, "찾기 단축키는 바꾸기 줄을 닫지 않는다");
});

test("find-close 는 replace 거짓(바꿀 말은 기억한다), find-replace-close 는 줄만 닫는다", () => {
  let s = reduceFind(initialFind, { type: "find-replace-open" });
  s = reduceFind(s, { type: "find-replacement", replacement: "새 말" });
  const closed = reduceFind(s, { type: "find-close" });
  assert.equal(closed.replace, false);
  assert.equal(closed.replacement, "새 말");
  const hidden = reduceFind(s, { type: "find-replace-close" });
  assert.equal(hidden.open, true);
  assert.equal(hidden.replace, false);
});

test("find-replacement 는 글만 바꾼다(검색을 다시 하지 않는다). 검색어를 바꿔도 replace·replacement 는 남는다", () => {
  const s = { ...found(), replace: true };
  const r = reduceFind(s, { type: "find-replacement", replacement: "xy" });
  assert.equal(r.replacement, "xy");
  assert.equal(r.run, s.run);
  assert.equal(r.matches, s.matches);
  assert.equal(r.status, "done");
  const q = reduceFind(r, { type: "find-query", query: "zz" });
  assert.equal(q.replace, true);
  assert.equal(q.replacement, "xy");
});

test("D30: find-resume 뒤 다시 찾기가 끝나면 (쪽, 시작) 차례로 그 자리 이상인 첫 일치가 current, 드러내기를 요청하고 resume 을 지운다", () => {
  let s = refind(found(), "");
  s = reduceFind(s, { type: "find-resume", page: 0, start: { item: 1, offset: 0 } });
  assert.deepEqual(s.resume, { page: 0, start: { item: 1, offset: 0 } });
  s = reduceFind(s, { type: "find-page", run: s.run, page: 0, matches: [at(0, 0, 0), at(0, 2, 0)], hasText: true });
  s = reduceFind(s, { type: "find-page", run: s.run, page: 1, matches: [at(1, 0, 3)], hasText: true });
  assert.equal(s.current, null, "다시 찾는 동안은 고르지 않는다");
  const reveal = s.reveal;
  s = reduceFind(s, { type: "find-done", run: s.run, truncated: false });
  assert.equal(s.current, 1);
  assert.equal(s.resume, null);
  assert.equal(s.reveal, reveal + 1);
  // 같은 쪽 같은 항목 안에서는 offset 으로 가른다
  let t = refind(found(), "");
  t = reduceFind(t, { type: "find-resume", page: 1, start: { item: 0, offset: 3 } });
  t = reduceFind(t, { type: "find-page", run: t.run, page: 1, matches: [at(1, 0, 1), at(1, 0, 3), at(1, 0, 9)], hasText: true });
  t = reduceFind(t, { type: "find-done", run: t.run, truncated: false });
  assert.equal(t.current, 1, "그 자리 이상(같은 자리 포함)");
});

test("D30: 그 사이 find-move 가 오면 resume 을 버린다", () => {
  let s = refind(found(), "");
  s = reduceFind(s, { type: "find-resume", page: 1, start: { item: 0, offset: 0 } });
  s = reduceFind(s, { type: "find-page", run: s.run, page: 0, matches: [at(0, 0, 0)], hasText: true });
  s = reduceFind(s, { type: "find-move", dir: 1, fromPage: 0 });
  assert.equal(s.resume, null);
  const moved = s.current;
  s = reduceFind(s, { type: "find-done", run: s.run, truncated: false });
  assert.equal(s.current, moved);
});

test("D30: 다음 일치가 없으면 첫 일치, 일치가 없으면 null", () => {
  let s = refind(found(), "");
  s = reduceFind(s, { type: "find-resume", page: 5, start: { item: 0, offset: 0 } });
  s = reduceFind(s, { type: "find-page", run: s.run, page: 0, matches: [at(0, 0, 0)], hasText: true });
  s = reduceFind(s, { type: "find-done", run: s.run, truncated: false });
  assert.equal(s.current, 0);
  let e = refind(found(), "");
  e = reduceFind(e, { type: "find-resume", page: 0, start: { item: 0, offset: 0 } });
  e = reduceFind(e, { type: "find-done", run: e.run, truncated: false });
  assert.equal(e.current, null);
  assert.equal(e.resume, null);
});

test("D30: 찾기가 이미 끝난 뒤 온 find-resume 은 곧바로 고른다(다시 찾기가 없었던 경우), 닫힌 창이면 받지 않는다", () => {
  const s = reduceFind(found(), { type: "find-resume", page: 0, start: { item: 1, offset: 0 } });
  assert.equal(s.current, 1);
  assert.equal(s.resume, null);
  const closed = reduceFind(found(), { type: "find-close" });
  assert.equal(reduceFind(closed, { type: "find-resume", page: 0, start: { item: 0, offset: 0 } }), closed);
});

test("isFindAction: 바꾸기 동작도 찾기 리듀서로", () => {
  for (const type of ["find-replace-open", "find-replace-close", "find-replacement", "find-resume"]) assert.equal(isFindAction({ type }), true, type);
});

// 과제 11 수정 1
test("find-stop 은 기다리던 resume 을 버린다(멈춘 일부 결과에서 고르지 않는다)", () => {
  let s = refind(found(), "");
  s = reduceFind(s, { type: "find-resume", page: 0, start: { item: 0, offset: 0 } });
  s = reduceFind(s, { type: "find-stop" });
  assert.equal(s.resume, null);
  assert.equal(s.current, null);
});

test("find-reveal: 지금 일치를 다시 드러내 달라는 요청(reveal+1 — 사용자가 버린 드러내기도 다시 pending). 현재가 없거나 닫혔으면 그대로", () => {
  let s = found();
  s = reduceFind(s, { type: "find-user-scroll" });
  assert.equal(revealPending(s), false);
  const r = reduceFind(s, { type: "find-reveal" });
  assert.equal(r.reveal, s.reveal + 1);
  assert.equal(revealPending(r), true);
  assert.equal(r.current, s.current);
  const none = { ...s, current: null };
  assert.equal(reduceFind(none, { type: "find-reveal" }), none);
  const closed = reduceFind(found(), { type: "find-close" });
  assert.equal(reduceFind(closed, { type: "find-reveal" }), closed);
  assert.equal(isFindAction({ type: "find-reveal" }), true);
});

test("가린 쪽 건너뜀(5단계 B1 과제 10): redactSkipped 를 세고 살펴본 쪽에 넣는다. 다시 시도·새 검색어면 0, 앞 판은 버린다", () => {
  let s = searching();
  s = reduceFind(s, { type: "find-page-skipped", run: s.run, page: 0 });
  s = reduceFind(s, { type: "find-page-skipped", run: s.run, page: 2 });
  assert.equal(s.redactSkipped, 2);
  assert.equal(s.searchedPages, 2);
  assert.equal(s.failedPages, 0);
  assert.equal(reduceFind(s, { type: "find-page-skipped", run: s.run - 1, page: 1 }), s);
  s = reduceFind(s, { type: "find-done", run: s.run, truncated: false });
  assert.equal(reduceFind(s, { type: "find-retry" }).redactSkipped, 0);
});
