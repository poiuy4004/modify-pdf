import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canRedo,
  canUndo,
  commit,
  commitMerged,
  createHistory,
  HISTORY_LIMIT,
  isDirty,
  markSaved,
  MERGE_WINDOW_MS,
  redo,
  rollback,
  undo,
} from "./history.ts";
import type { History, MergeTag } from "./history.ts";

test("createHistory: 빈 이력, present === base", () => {
  const h = createHistory(0);
  assert.equal(h.present, 0);
  assert.equal(h.base, 0);
  assert.equal(canUndo(h), false);
  assert.equal(canRedo(h), false);
  assert.equal(isDirty(h), false);
});

test("commit → undo → redo", () => {
  const h1 = commit(createHistory(0), 1);
  assert.equal(canUndo(h1), true);
  assert.equal(isDirty(h1), true);
  const h2 = undo(h1);
  assert.equal(h2.present, h2.base);
  assert.equal(isDirty(h2), false);
  assert.equal(canRedo(h2), true);
  const h3 = redo(h2);
  assert.equal(h3.present, 1);
  assert.equal(isDirty(h3), true);
});

test("undo 뒤 commit 하면 future 가 비워진다", () => {
  const h = commit(undo(commit(createHistory(0), 1)), 2);
  assert.deepEqual(h.future, []);
  assert.equal(canRedo(h), false);
  assert.equal(h.present, 2);
});

test("commit(h, h.present) 는 같은 h 를 돌려준다", () => {
  const h = commit(createHistory({ a: 1 }), { a: 2 });
  assert.equal(commit(h, h.present), h);
});

test("할 수 없는 undo·redo 는 같은 h 를 돌려준다", () => {
  const h = createHistory(0);
  assert.equal(undo(h), h);
  assert.equal(redo(h), h);
});

test("201번 commit 하면 past 는 200, 밀려나 base 로 못 가도 isDirty 는 참", () => {
  let h = createHistory(0);
  for (let i = 1; i <= HISTORY_LIMIT + 1; i++) h = commit(h, i);
  assert.equal(h.past.length, HISTORY_LIMIT);
  assert.equal(h.past[0], 1); // 0(base)이 밀려났다
  assert.equal(isDirty(h), true);
  while (canUndo(h)) h = undo(h);
  assert.equal(h.present, 1);
  assert.notEqual(h.present, h.base);
  assert.equal(isDirty(h), true);
});

test("이력 조작이 입력 객체를 바꾸지 않는다", () => {
  const h0 = createHistory(0);
  const h1 = commit(h0, 1);
  const h2 = commit(h1, 2);
  const u = undo(h2);
  for (const h of [h0, h1, h2, u]) {
    Object.freeze(h);
    Object.freeze(h.past);
    Object.freeze(h.future);
  }
  // 동결된 입력으로 모든 조작이 throw 없이 돌아야 한다(strict 모드의 ESM)
  commit(u, 9);
  redo(u);
  undo(u);
  undo(h2);
  assert.deepEqual(h2.past, [0, 1]);
  assert.deepEqual(u.future, [2]);
  assert.equal(h0.past.length, 0);
});

function commitAll(values: number[]) {
  let h = createHistory(values[0] as number);
  for (const v of values.slice(1)) h = commit(h, v);
  return h;
}

test("여러 단계 undo 뒤 redo 는 가까운 것부터 되살리고 past 에 쌓는다", () => {
  const h3 = commitAll([0, 1, 2, 3]);
  assert.deepEqual([h3.past, h3.present, h3.future], [[0, 1, 2], 3, []]);

  const u1 = undo(h3);
  assert.deepEqual([u1.past, u1.present, u1.future], [[0, 1], 2, [3]]);
  const u2 = undo(u1);
  assert.deepEqual([u2.past, u2.present, u2.future], [[0], 1, [2, 3]]);

  const r1 = redo(u2);
  assert.deepEqual([r1.past, r1.present, r1.future], [[0, 1], 2, [3]]);
  assert.equal(canUndo(r1), true);
  const r2 = redo(r1);
  assert.deepEqual([r2.past, r2.present, r2.future], [[0, 1, 2], 3, []]);
  assert.equal(canRedo(r2), false);

  // redo 뒤 다시 undo 하면 2 로 돌아온다
  const back = undo(r2);
  assert.deepEqual([back.past, back.present, back.future], [[0, 1], 2, [3]]);
  assert.equal(back.base, 0);
});

// ── 이력 합치기(commitMerged)·롤백(rollback) — 3단계 설계 결정 18·20 ─────────

interface Box { readonly v: number }
const box = (v: number): Box => ({ v });

/** 태그를 붙여 commit 하고, 다음 호출에 넘길 last 를 함께 돌려준다(앱이 할 일을 흉내) */
function tagged(
  h: History<Box>,
  next: Box,
  tag: MergeTag,
  last: { tag: MergeTag; state: Box } | null,
) {
  const out = commitMerged(h, next, tag, last);
  return { h: out, last: { tag, state: next } };
}

test("MERGE_WINDOW_MS 는 1000", () => {
  assert.equal(MERGE_WINDOW_MS, 1000);
});

test("commitMerged: 같은 key 를 900ms 뒤에 → 한 칸으로 합친다", () => {
  const s0 = box(0), s1 = box(1), s2 = box(2);
  const a = tagged(createHistory(s0), s1, { key: "nudge:a", at: 0 }, null);
  assert.equal(a.h.past.length, 1);
  const b = tagged(a.h, s2, { key: "nudge:a", at: 900 }, a.last);
  assert.equal(b.h.past.length, 1);
  assert.equal(b.h.past[0], s0);
  assert.equal(b.h.present, s2);
  assert.deepEqual(b.h.future, []);
  assert.equal(b.h.base, s0);
  assert.equal(b.h.saved, s0);
});

test("commitMerged: 창은 바로 앞에 합친 commit 의 at 기준으로 민다(0 → 900 → 1800 은 한 칸)", () => {
  const a = tagged(createHistory(box(0)), box(1), { key: "nudge:a", at: 0 }, null);
  const b = tagged(a.h, box(2), { key: "nudge:a", at: 900 }, a.last);
  const c = tagged(b.h, box(3), { key: "nudge:a", at: 1800 }, b.last);
  assert.equal(c.h.past.length, 1);
  assert.equal(c.h.present.v, 3);
});

test("commitMerged: 경계 — 1000ms 는 합치고 1001ms 는 두 칸", () => {
  const a = tagged(createHistory(box(0)), box(1), { key: "nudge:a", at: 0 }, null);
  assert.equal(tagged(a.h, box(2), { key: "nudge:a", at: 1000 }, a.last).h.past.length, 1);
  const far = tagged(a.h, box(2), { key: "nudge:a", at: 1001 }, a.last).h;
  assert.equal(far.past.length, 2);
  assert.equal(far.present.v, 2);
});

test("commitMerged: key 가 다르면 두 칸", () => {
  const a = tagged(createHistory(box(0)), box(1), { key: "nudge:a", at: 0 }, null);
  assert.equal(tagged(a.h, box(2), { key: "nudge:b", at: 100 }, a.last).h.past.length, 2);
  assert.equal(tagged(a.h, box(2), { key: "prop:a:color", at: 100 }, a.last).h.past.length, 2);
});

test("commitMerged: 그 사이 markSaved 했으면 두 칸(저장 지점을 덮지 않는다)", () => {
  const a = tagged(createHistory(box(0)), box(1), { key: "nudge:a", at: 0 }, null);
  const saved = markSaved(a.h, a.h.present);
  const b = tagged(saved, box(2), { key: "nudge:a", at: 100 }, a.last).h;
  assert.equal(b.past.length, 2);
  assert.equal(b.past[1], a.h.present); // 저장한 상태가 이력에 남아 다시 돌아갈 수 있다
  assert.equal(b.saved, a.h.present);
  assert.equal(isDirty(b), true);
  assert.equal(isDirty(undo(b)), false);
});

test("commitMerged: 그 사이 undo 했으면(present 가 그 commit 결과가 아님) 두 칸", () => {
  const s0 = box(0), s1 = box(1), s2 = box(2), s3 = box(3);
  let h = commit(createHistory(s0), s1);
  const a = tagged(h, s2, { key: "nudge:a", at: 0 }, null);
  h = undo(a.h); // present = s1
  const b = commitMerged(h, s3, { key: "nudge:a", at: 100 }, a.last);
  assert.deepEqual(b.past, [s0, s1]);
  assert.equal(b.present, s3);
  assert.deepEqual(b.future, []);
});

test("commitMerged: 그 사이 merge 없는 commit 이 있으면(present 가 그 commit 결과가 아님) 합치지 않는다", () => {
  const s0 = box(0), a = box(1), c = box(2), b = box(3);
  const tagA = tagged(createHistory(s0), a, { key: "nudge:a", at: 0 }, null);
  const h = commit(tagA.h, c); // 평범한 commit
  const out = commitMerged(h, b, { key: "nudge:a", at: 100 }, tagA.last); // last 는 A 가 만든 상태
  assert.equal(out.past.length, 3);
  assert.deepEqual(out.past, [s0, a, c]);
  assert.equal(out.past[2], c);
  assert.equal(out.present, b);
  assert.deepEqual(out.future, []);
});

test("commitMerged: 시각이 거꾸로 가면(at 차이가 음수) 합치지 않는다", () => {
  const a = tagged(createHistory(box(0)), box(1), { key: "nudge:a", at: 500 }, null);
  const back = commitMerged(a.h, box(2), { key: "nudge:a", at: 499 }, a.last);
  assert.equal(back.past.length, 2);
  assert.equal(back.present.v, 2);
  assert.equal(commitMerged(a.h, box(2), { key: "nudge:a", at: -500 }, a.last).past.length, 2);
});

test("commitMerged: last 가 null 이면 commit 과 같고, next === present 면 같은 이력", () => {
  const h0 = createHistory(box(0));
  const s1 = box(1);
  const h1 = commitMerged(h0, s1, { key: "k", at: 0 }, null);
  assert.deepEqual([h1.past, h1.present, h1.future], [[h0.present], s1, []]);
  assert.equal(commitMerged(h1, h1.present, { key: "k", at: 10 }, { tag: { key: "k", at: 0 }, state: s1 }), h1);
  assert.equal(commitMerged(h1, h1.present, { key: "x", at: 10 }, null), h1);
});

test("commitMerged: 합칠 수 없을 때는 HISTORY_LIMIT 도 commit 과 같이 지킨다", () => {
  let h = createHistory(box(0));
  for (let i = 1; i <= HISTORY_LIMIT + 1; i++) h = commitMerged(h, box(i), { key: `k${i}`, at: i }, null);
  assert.equal(h.past.length, HISTORY_LIMIT);
  assert.equal(h.past[0]?.v, 1);
});

test("commitMerged: 입력 이력을 바꾸지 않는다", () => {
  const a = tagged(createHistory(box(0)), box(1), { key: "k", at: 0 }, null);
  Object.freeze(a.h);
  Object.freeze(a.h.past);
  Object.freeze(a.h.future);
  const b = commitMerged(a.h, box(2), { key: "k", at: 1 }, a.last);
  assert.equal(a.h.present.v, 1);
  assert.equal(b.present.v, 2);
});

test("rollback: commit 한 상태를 expected 로 → 앞 상태로, future 는 빈 배열", () => {
  const s0 = box(0), s1 = box(1), s2 = box(2);
  const h = commit(commit(createHistory(s0), s1), s2);
  const r = rollback(h, s2);
  assert.equal(r.present, s1);
  assert.deepEqual(r.past, [s0]);
  assert.deepEqual(r.future, []);
  assert.equal(r.base, s0);
  assert.equal(r.saved, s0);
});

test("rollback: expected 가 present 가 아니면 같은 이력 객체", () => {
  const s0 = box(0), s1 = box(1);
  const h = commit(createHistory(s0), s1);
  assert.equal(rollback(h, s0), h);
  assert.equal(rollback(h, box(1)), h); // 값이 같아도 다른 객체면 아니다
  const u = undo(h);
  assert.equal(rollback(u, s1), u); // 실행 취소로 이미 떠난 상태
});

test("rollback: past 가 없으면 같은 이력 객체", () => {
  const h = createHistory(box(0));
  assert.equal(rollback(h, h.present), h);
});

test("rollback: 한도 가득 찬 이력에서도 한 칸 물러나기만 한다(HISTORY_LIMIT 와 무관)", () => {
  let h = createHistory(box(0));
  for (let i = 1; i <= HISTORY_LIMIT + 5; i++) h = commit(h, box(i));
  const r = rollback(h, h.present);
  assert.equal(r.past.length, HISTORY_LIMIT - 1);
  assert.equal(r.present.v, HISTORY_LIMIT + 4);
  assert.deepEqual(r.future, []);
});

test("commitMerged: hold(색 고르기 창에서 끄는 중) — 앞뒤가 모두 hold 이고 같은 key 면 시간 창 없이 한 칸, 한쪽만 hold 면 1초 창 그대로(과제 13 검토 Minor 1)", () => {
  const a = tagged(createHistory(box(0)), box(1), { key: "prop:a:stroke:live1", at: 0, hold: true }, null);
  const b = tagged(a.h, box(2), { key: "prop:a:stroke:live1", at: 5000, hold: true }, a.last);
  assert.equal(b.h.past.length, 1);
  assert.equal(b.h.present.v, 2);
  const plain = tagged(createHistory(box(0)), box(1), { key: "prop:a:stroke", at: 0 }, null);
  assert.equal(tagged(plain.h, box(2), { key: "prop:a:stroke", at: 5000, hold: true }, plain.last).h.past.length, 2, "앞이 hold 가 아니면 창을 지킨다");
});
