import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState, isPristine, sameSequenceAsBase } from "./doc-state.ts";
import type { DocState } from "./doc-state.ts";
import { editRecordOf } from "./edit-record.ts";
import { deletePages, insertBlank, insertSource, movePages, rotatePages, subsetState } from "./page-ops.ts";
import { addObject, checkObjectInvariants } from "./object-ops.ts";
import { lineEditsOn, putLineEdit, type LineEdit } from "./line-edits.ts";
import { addRedaction, markApplied, redactionsOn } from "./redactions.ts";
import { fastest } from "./test-support/timing.ts";
import type { ShapeObject } from "./objects.ts";
import { putParagraphEdit } from "./paragraph-edit-ops.ts";

const S5 = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 5 });
const S5_JSON = JSON.stringify(S5);
const B = { id: "b", name: "b.pdf", byteLength: 7, pageCount: 2 };
const SIZE = { width: 300, height: 400 };

/** 연산이 입력을 바꾸지 않았는지: 모든 시험 끝에 S5 가 처음 모양 그대로인지 본다 */
function assertS5Untouched(): void {
  assert.equal(JSON.stringify(S5), S5_JSON);
}

// ── movePages ─────────────────────────────────────────────

test("movePages: a:0 을 a:3 앞으로 → 1,2,0,3,4, 기록표 from 0 to 2, 입력은 그대로", () => {
  const next = movePages(S5, ["a:0"], "a:3");
  assert.deepEqual(next.order, ["a:1", "a:2", "a:0", "a:3", "a:4"]);
  assert.deepEqual(editRecordOf(next), { kind: "move", pages: ["a:0"], from: 0, to: 2 });
  assert.equal(next.pages, S5.pages);
  assert.equal(next.sources, S5.sources);
  assert.equal(next.base, "a");
  assertS5Untouched();
});

test("movePages: 문서 순서를 지켜 맨 끝으로 → 0,2,4,1,3, from 1 to 3", () => {
  const next = movePages(S5, ["a:3", "a:1"], null);
  assert.deepEqual(next.order, ["a:0", "a:2", "a:4", "a:1", "a:3"]);
  assert.deepEqual(editRecordOf(next), { kind: "move", pages: ["a:1", "a:3"], from: 1, to: 3 });
  assertS5Untouched();
});

test("movePages: 맨 앞으로", () => {
  const next = movePages(S5, ["a:4"], "a:0");
  assert.deepEqual(next.order, ["a:4", "a:0", "a:1", "a:2", "a:3"]);
  assert.deepEqual(editRecordOf(next), { kind: "move", pages: ["a:4"], from: 4, to: 0 });
});

test("movePages: 떨어진 묶음을 가운데로 모은다(중복·없는 번호는 버린다)", () => {
  const next = movePages(S5, ["a:4", "zz", "a:0", "a:4"], "a:2");
  assert.deepEqual(next.order, ["a:1", "a:0", "a:4", "a:2", "a:3"]);
  assert.deepEqual(editRecordOf(next), { kind: "move", pages: ["a:0", "a:4"], from: 0, to: 1 });
});

test("movePages: before 가 묶음 안 → 그 뒤 묶음 밖 첫 쪽 앞. 결과가 같으면 같은 객체", () => {
  assert.equal(movePages(S5, ["a:1", "a:2"], "a:2"), S5);
});

test("movePages: before 가 묶음 안이고 그 뒤가 모두 묶음이면 맨 끝", () => {
  const next = movePages(S5, ["a:0", "a:3", "a:4"], "a:3");
  assert.deepEqual(next.order, ["a:1", "a:2", "a:0", "a:3", "a:4"]);
  assert.deepEqual(editRecordOf(next), { kind: "move", pages: ["a:0", "a:3", "a:4"], from: 0, to: 2 });
});

test("movePages: before 가 묶음 안이고 떨어진 묶음이면 모인다", () => {
  const next = movePages(S5, ["a:0", "a:2"], "a:2");
  assert.deepEqual(next.order, ["a:1", "a:0", "a:2", "a:3", "a:4"]);
});

test("movePages: 바뀌지 않는 경우는 모두 같은 객체", () => {
  assert.equal(movePages(S5, ["a:0"], "a:1"), S5); // 자기 자리
  assert.equal(movePages(S5, ["a:4"], null), S5); // 이미 맨 끝
  assert.equal(movePages(S5, [], "a:1"), S5); // 빈 목록
  assert.equal(movePages(S5, ["zz"], "a:1"), S5); // 없는 쪽만
  assert.equal(movePages(S5, ["a:0"], "zz"), S5); // 없는 기준 쪽
  assert.equal(movePages(S5, S5.order, null), S5); // 전부를 맨 끝으로
  // pages 에만 있고 order 에 없는 기준 쪽(어긋난 상태)도 없는 쪽으로 본다
  const stray: DocState = { ...S5, pages: { ...S5.pages, zz: { kind: "blank", id: "zz", width: 1, height: 1, rotation: 0 } } };
  assert.equal(movePages(stray, ["a:0"], "zz"), stray);
  assertS5Untouched();
});

// ── deletePages ───────────────────────────────────────────

test("deletePages: 중복·없는 번호를 버리고 지운다, 기록표 from 1", () => {
  const next = deletePages(S5, ["a:1", "a:1", "zz", "a:3"]);
  assert.deepEqual(next.order, ["a:0", "a:2", "a:4"]);
  assert.equal("a:1" in next.pages, false);
  assert.equal("a:3" in next.pages, false);
  assert.equal(Object.keys(next.pages).length, 3);
  assert.deepEqual(editRecordOf(next), { kind: "delete", pages: ["a:1", "a:3"], from: 1 });
  assert.equal(isPristine(next), false);
  assertS5Untouched();
});

test("deletePages: 문서 순서대로 기록하고 from 은 첫 쪽의 편집 전 자리", () => {
  const next = deletePages(S5, ["a:4", "a:2"]);
  assert.deepEqual(editRecordOf(next), { kind: "delete", pages: ["a:2", "a:4"], from: 2 });
});

test("deletePages: 모든 쪽이면 같은 객체(마지막 한 장은 지울 수 없다)", () => {
  assert.equal(deletePages(S5, [...S5.order]), S5);
  assert.equal(deletePages(S5, ["a:4", ...S5.order, "zz"]), S5);
  const one = createDocState({ id: "o", name: "o.pdf", byteLength: 1, pageCount: 1 });
  assert.equal(deletePages(one, ["o:0"]), one);
});

test("deletePages: 빈 목록·없는 번호만이면 같은 객체", () => {
  assert.equal(deletePages(S5, []), S5);
  assert.equal(deletePages(S5, ["zz", "a:9"]), S5);
});

// ── rotatePages ───────────────────────────────────────────

test("rotatePages: 90 → 회전 90, 차례는 그대로, 되돌리면 구조상 원본 그대로", () => {
  const r = rotatePages(S5, ["a:2"], 90);
  assert.equal(r.pages["a:2"]?.rotation, 90);
  assert.equal(r.pages["a:1"], S5.pages["a:1"]);
  assert.equal(r.order, S5.order);
  assert.equal(isPristine(r), false);
  assert.equal(sameSequenceAsBase(r), true);
  assert.deepEqual(editRecordOf(r), { kind: "rotate", pages: ["a:2"], from: 2, by: 90 });
  const back = rotatePages(r, ["a:2"], -90);
  assert.notEqual(back, S5);
  assert.equal(isPristine(back), true);
  assertS5Untouched();
});

test("rotatePages: 270 에서 +90 → 0, 0 에서 -90 → 270", () => {
  let s: DocState = S5;
  for (let i = 0; i < 3; i++) s = rotatePages(s, ["a:0"], 90);
  assert.equal(s.pages["a:0"]?.rotation, 270);
  assert.equal(rotatePages(s, ["a:0"], 90).pages["a:0"]?.rotation, 0);
  assert.equal(rotatePages(S5, ["a:0"], -90).pages["a:0"]?.rotation, 270);
});

test("rotatePages: 여러 쪽을 한 번에, 기록표는 문서 순서", () => {
  const r = rotatePages(S5, ["a:3", "a:1", "a:3"], -90);
  assert.equal(r.pages["a:1"]?.rotation, 270);
  assert.equal(r.pages["a:3"]?.rotation, 270);
  assert.deepEqual(editRecordOf(r), { kind: "rotate", pages: ["a:1", "a:3"], from: 1, by: -90 });
});

test("rotatePages: 빈 목록·없는 번호만이면 같은 객체", () => {
  assert.equal(rotatePages(S5, [], 90), S5);
  assert.equal(rotatePages(S5, ["zz"], 90), S5);
});

test("rotatePages: 빈 쪽도 돈다", () => {
  const withBlank = insertBlank(S5, "a:0", SIZE, "blank-1");
  const r = rotatePages(withBlank, ["blank-1"], 90);
  assert.deepEqual(r.pages["blank-1"], { kind: "blank", id: "blank-1", width: 300, height: 400, rotation: 90 });
});

// ── insertSource ──────────────────────────────────────────

test("insertSource: 자리 2 에 b 두 쪽, 기록표 insert, 원본 사본을 더한다", () => {
  const next = insertSource(S5, B, 2);
  assert.deepEqual(next.order, ["a:0", "a:1", "b:0", "b:1", "a:2", "a:3", "a:4"]);
  assert.deepEqual(Object.keys(next.sources).sort(), ["a", "b"]);
  assert.deepEqual(next.sources["b"], B);
  assert.notEqual(next.sources["b"], B);
  assert.deepEqual(next.pages["b:1"], { kind: "source", id: "b:1", source: "b", sourceIndex: 1, rotation: 0 });
  assert.deepEqual(editRecordOf(next), { kind: "insert", pages: ["b:0", "b:1"], at: 2, source: "b" });
  assert.equal(next.base, "a");
  assert.equal(isPristine(next), false);
  assert.equal(sameSequenceAsBase(next), false);
  assertS5Untouched();
});

test("insertSource: 자리는 [0, 쪽 수] 로 자르고 정수가 아니면 내림", () => {
  assert.deepEqual(insertSource(S5, B, 99).order.slice(-2), ["b:0", "b:1"]);
  assert.deepEqual(editRecordOf(insertSource(S5, B, 99)), { kind: "insert", pages: ["b:0", "b:1"], at: 5, source: "b" });
  assert.deepEqual(insertSource(S5, B, -3).order.slice(0, 2), ["b:0", "b:1"]);
  assert.deepEqual(insertSource(S5, B, 1.9).order.slice(0, 3), ["a:0", "b:0", "b:1"]);
  assert.deepEqual(insertSource(S5, B, Infinity).order.slice(-2), ["b:0", "b:1"]);
});

test("insertSource: 같은 원본 번호·쪽 수 1 미만·정수 아닌 쪽 수·NaN 자리는 RangeError", () => {
  assert.throws(() => insertSource(S5, { ...B, id: "a" }, 0), RangeError);
  assert.throws(() => insertSource(S5, { ...B, pageCount: 0 }, 0), RangeError);
  assert.throws(() => insertSource(S5, { ...B, pageCount: 1.5 }, 0), RangeError);
  assert.throws(() => insertSource(S5, { ...B, pageCount: Number.NaN }, 0), RangeError);
  assert.throws(() => insertSource(S5, B, Number.NaN), RangeError);
  assertS5Untouched();
});

test("insertSource: 새 쪽 번호가 이미 있는 쪽(빈 쪽 등)과 겹치면 RangeError", () => {
  const withBlank = insertBlank(S5, "a:0", SIZE, "b:1");
  assert.throws(() => insertSource(withBlank, B, 0), RangeError);
});

test("insertSource 뒤 그 쪽을 모두 지우면 sources 에서 빠지고 원본 그대로", () => {
  const next = deletePages(insertSource(S5, B, 2), ["b:0", "b:1"]);
  assert.deepEqual(Object.keys(next.sources), ["a"]);
  assert.equal(isPristine(next), true);
  assert.equal(sameSequenceAsBase(next), true);
});

test("insertSource 뒤 바탕 쪽을 모두 지워도 바탕 원본은 남는다", () => {
  const next = deletePages(insertSource(S5, B, 2), [...S5.order]);
  assert.deepEqual(next.order, ["b:0", "b:1"]);
  assert.deepEqual(Object.keys(next.sources).sort(), ["a", "b"]);
  assert.equal(next.base, "a");
  assert.equal(isPristine(next), false);
  assert.equal(sameSequenceAsBase(next), false);
});

test("deletePages: 원본을 하나도 지우지 않으면 sources 참조를 그대로 둔다", () => {
  const withB = insertSource(S5, B, 2);
  const next = deletePages(withB, ["a:0", "b:0"]);
  assert.equal(next.sources, withB.sources);
});

// ── insertBlank ───────────────────────────────────────────

test("insertBlank: a:1 바로 뒤에 빈 쪽, 기록표 blank at 2", () => {
  const next = insertBlank(S5, "a:1", SIZE, "blank-1");
  assert.deepEqual(next.order, ["a:0", "a:1", "blank-1", "a:2", "a:3", "a:4"]);
  assert.deepEqual(next.pages["blank-1"], { kind: "blank", id: "blank-1", width: 300, height: 400, rotation: 0 });
  assert.equal(next.sources, S5.sources);
  assert.equal(isPristine(next), false);
  assert.equal(sameSequenceAsBase(next), false);
  assert.deepEqual(editRecordOf(next), { kind: "blank", pages: ["blank-1"], at: 2 });
  assertS5Untouched();
});

test("insertBlank: 맨 끝 쪽 뒤", () => {
  const next = insertBlank(S5, "a:4", SIZE, "blank-1");
  assert.deepEqual(next.order.slice(-2), ["a:4", "blank-1"]);
  assert.deepEqual(editRecordOf(next), { kind: "blank", pages: ["blank-1"], at: 5 });
});

test("insertBlank: 같은 번호·잘못된 크기는 RangeError, 없는 afterId 는 같은 객체", () => {
  const once = insertBlank(S5, "a:1", SIZE, "blank-1");
  assert.throws(() => insertBlank(once, "a:0", SIZE, "blank-1"), RangeError);
  assert.throws(() => insertBlank(S5, "a:0", SIZE, "a:3"), RangeError);
  for (const bad of [0, -1, Number.NaN, Infinity]) {
    assert.throws(() => insertBlank(S5, "a:0", { width: bad, height: 400 }, "blank-2"), RangeError);
    assert.throws(() => insertBlank(S5, "a:0", { width: 300, height: bad }, "blank-2"), RangeError);
  }
  assert.equal(insertBlank(S5, "zz", SIZE, "blank-1"), S5);
  assertS5Untouched();
});

test("insertBlank 뒤 그 쪽을 지우면 원본 그대로", () => {
  const next = deletePages(insertBlank(S5, "a:1", SIZE, "blank-1"), ["blank-1"]);
  assert.equal(isPristine(next), true);
});

test("insertBlank: size 객체를 나중에 고쳐도 상태가 오염되지 않는다", () => {
  const size = { width: 300, height: 400 };
  const next = insertBlank(S5, "a:0", size, "blank-1");
  size.width = 1;
  assert.equal((next.pages["blank-1"] as { width: number }).width, 300);
});

// ── subsetState ───────────────────────────────────────────

test("subsetState: 고른 쪽만 지금 순서대로, 기록표 없음", () => {
  const sub = subsetState(S5, ["a:3", "a:1"]);
  assert.deepEqual(sub.order, ["a:1", "a:3"]);
  assert.deepEqual(Object.keys(sub.pages).sort(), ["a:1", "a:3"]);
  assert.equal(editRecordOf(sub), undefined);
  assertS5Untouched();
});

test("subsetState: 모든 쪽이면 같은 객체, 비면 RangeError", () => {
  assert.equal(subsetState(S5, [...S5.order].reverse()), S5);
  assert.throws(() => subsetState(S5, []), RangeError);
  assert.throws(() => subsetState(S5, ["zz"]), RangeError);
});

test("subsetState: 가리키는 쪽이 없는 원본은 빼되 바탕은 남긴다", () => {
  const withB = insertSource(S5, B, 2);
  const onlyA = subsetState(withB, ["a:0"]);
  assert.deepEqual(Object.keys(onlyA.sources), ["a"]);
  const onlyB = subsetState(withB, ["b:1"]);
  assert.deepEqual(Object.keys(onlyB.sources).sort(), ["a", "b"]);
  assert.equal(onlyB.base, "a");
});

test("subsetState: 편집된 순서를 따른다", () => {
  const moved = movePages(S5, ["a:4"], "a:0");
  assert.deepEqual(subsetState(moved, ["a:0", "a:4"]).order, ["a:4", "a:0"]);
});

// ── 쪽 연산과 개체(3단계) ─────────────────────────────────

function rect(cx: number): ShapeObject {
  return { kind: "shape", shape: "rect", frame: { cx, cy: 50, w: 20, h: 10, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null };
}

/** a:0 에 a·b·c·d, a:1 에 e */
function withObjects(): DocState {
  let s: DocState = S5;
  for (const [i, id] of ["a", "b", "c", "d"].entries()) s = addObject(s, "a:0", id, rect(i));
  return addObject(s, "a:1", "e", rect(5));
}

test("deletePages: 개체 있는 쪽을 지우면 그 개체도 빠지고 불변식 지킴, 지우기 전 상태는 그대로", () => {
  const s = withObjects();
  const before = JSON.stringify(s);
  const next = deletePages(s, ["a:0"]);
  assert.equal(Object.hasOwn(next.layers, "a:0"), false);
  assert.deepEqual(Object.keys(next.objects), ["e"]);
  assert.deepEqual(next.layers, { "a:1": ["e"] });
  assert.equal(checkObjectInvariants(next), null);
  // 구조 공유: 남은 개체는 같은 객체, 남은 쪽 목록은 같은 배열
  assert.equal(next.objects["e"], s.objects["e"]);
  assert.equal(next.layers["a:1"], s.layers["a:1"]);
  // 실행 취소는 이력의 일 — 여기서는 지우기 전 상태 객체가 그대로인지만 본다
  assert.equal(JSON.stringify(s), before);
  assert.deepEqual(s.layers["a:0"], ["a", "b", "c", "d"]);
  assertS5Untouched();
});

test("deletePages: 개체 없는 쪽만 지우면 objects·layers 참조 그대로", () => {
  const s = withObjects();
  const next = deletePages(s, ["a:2"]);
  assert.equal(next.objects, s.objects);
  assert.equal(next.layers, s.layers);
});

test("subsetState: 개체 있는 쪽 하나만 남기면 다른 쪽 개체 없음", () => {
  const s = withObjects();
  const sub = subsetState(s, ["a:1"]);
  assert.deepEqual(sub.layers, { "a:1": ["e"] });
  assert.deepEqual(Object.keys(sub.objects), ["e"]);
  assert.equal(checkObjectInvariants(sub), null);
  // 구조 공유: 남은 개체는 같은 객체, 남은 쪽 목록은 같은 배열
  assert.equal(sub.objects["e"], s.objects["e"]);
  assert.equal(sub.layers["a:1"], s.layers["a:1"]);
  const two = subsetState(s, ["a:0", "a:3"]);
  for (const id of ["a", "b", "c", "d"]) assert.equal(two.objects[id], s.objects[id]);
  assert.equal(two.layers["a:0"], s.layers["a:0"]);
  const none = subsetState(s, ["a:3"]);
  assert.deepEqual(none.layers, {});
  assert.deepEqual(none.objects, {});
  // 모두 남기면 같은 상태
  assert.equal(subsetState(s, [...s.order]), s);
});

test("movePages·rotatePages·insertSource·insertBlank: objects·layers 를 그대로 넘긴다", () => {
  const s = withObjects();
  const results = [
    movePages(s, ["a:0"], null),
    rotatePages(s, ["a:0"], 90),
    insertSource(s, B, 1),
    insertBlank(s, "a:0", SIZE, "blank-1"),
  ];
  for (const r of results) {
    assert.notEqual(r, s);
    assert.equal(r.objects, s.objects);
    assert.equal(r.layers, s.layers);
    assert.equal(checkObjectInvariants(r), null);
  }
});

// ── 3,000쪽에서 한 번의 연산 시간(스펙 6.3: 편집 한 번 100ms 안) ─────────

test("3,000쪽 상태에서 연산 하나가 100ms 안(시험 한도: 다섯 번 중 가장 빠른 값 300ms)", () => {
  const big = createDocState({ id: "a", name: "big.pdf", byteLength: 1, pageCount: 3000 });
  const half = big.order.filter((_, i) => i % 2 === 0); // 1,500쪽
  const ops: Array<[string, () => DocState]> = [
    ["move", () => movePages(big, half, "a:2999")],
    ["delete", () => deletePages(big, half)],
    ["rotate", () => rotatePages(big, half, 90)],
    ["insert", () => insertSource(big, { id: "b", name: "b.pdf", byteLength: 1, pageCount: 3000 }, 1500)],
    ["blank", () => insertBlank(big, "a:1500", SIZE, "blank-1")],
    ["subset", () => subsetState(big, half)],
  ];
  // 스펙 6.3 의 100ms 는 부하 없는 기계의 목표다. 시험은 다섯 번 중 가장 빠른 값을 회귀 감시 한도 300ms 와 견준다(과제 6 검토 M3 —
  // 부하에 흔들리지 않게. 제곱 시간이면 모든 회차가 수 초라 여전히 잡는다)
  for (const [name, run] of ops) {
    const { ms, out } = fastest(run);
    assert.notEqual(out, big, name);
    assert.ok(ms < 300, `${name}: ${ms.toFixed(1)}ms`);
  }
});

// ── 글 편집(4단계 A — 스펙 4장: 쪽 고유 번호에 묶인다) ──

const lineEdit = (line: number): LineEdit =>
  ({ line, print: line.toString(16).padStart(16, "0"), text: "x", verdict: { tags: [], erased: 0, overflow: false } });

/** a:1 과 a:3 에 글 편집 */
function withLineEdits(): DocState {
  return putLineEdit(putLineEdit(S5, "a:1", lineEdit(0)), "a:3", lineEdit(4));
}

test("글 편집(4단계 A): 옮기기·돌리기·끼워 넣기·빈 쪽 넣기는 lineEdits 를 같은 참조로 넘긴다", () => {
  const s = withLineEdits();
  assert.equal(movePages(s, ["a:1"], null).lineEdits, s.lineEdits);
  assert.equal(rotatePages(s, ["a:1", "a:3"], 90).lineEdits, s.lineEdits);
  assert.equal(insertSource(s, B, 2).lineEdits, s.lineEdits);
  assert.equal(insertBlank(s, "a:1", SIZE, "blank-1").lineEdits, s.lineEdits);
});

test("글 편집(4단계 A): 쪽을 지우면 그 쪽 편집만 빠지고, 편집 없는 쪽만 지우면 같은 참조", () => {
  const s = withLineEdits();
  const del = deletePages(s, ["a:1", "a:2"]);
  assert.deepEqual(Object.keys(del.lineEdits), ["a:3"]);
  assert.equal(del.lineEdits["a:3"], s.lineEdits["a:3"]);
  assert.equal(deletePages(s, ["a:0", "a:4"]).lineEdits, s.lineEdits);
  assert.equal(editRecordOf(del)?.kind, "delete");
});

test("글 편집(4단계 A): subsetState 는 남는 쪽의 편집을 가져가고, 끼워 넣은 원본의 쪽에도 편집을 둘 수 있다", () => {
  const s = withLineEdits();
  const sub = subsetState(s, ["a:3", "a:0"]);
  assert.deepEqual(Object.keys(sub.lineEdits), ["a:3"]);
  assert.deepEqual(lineEditsOn(sub, "a:3").map((e) => e.line), [4]);
  const inserted = putLineEdit(insertSource(s, B, 0), "b:1", lineEdit(2));
  assert.deepEqual(lineEditsOn(subsetState(inserted, ["b:1"]), "b:1").map((e) => e.line), [2]);
  // 끼워 넣은 원본의 쪽을 모두 지우면 그 쪽 편집도 원본도 빠진다
  const dropped = deletePages(inserted, ["b:0", "b:1"]);
  assert.equal(Object.hasOwn(dropped.lineEdits, "b:1"), false);
  assert.equal(Object.hasOwn(dropped.sources, "b"), false);
});

// ── 쪽 연산과 가리기 영역(5단계 B1) ───────────────────────

/** a:1 에 영역 둘(둘째는 적용), a:3 에 영역 하나 */
function withRedactions(): DocState {
  let s: DocState = S5;
  for (const [page, rect] of [["a:1", [0, 0, 10, 10]], ["a:1", [20, 20, 40, 40]], ["a:3", [5, 5, 9, 9]]] as const) {
    const out = addRedaction(s, page, rect);
    assert.ok(out !== null);
    s = out.state;
  }
  return markApplied(s, { "a:1": [2] });
}

test("가리기(5단계 B1): 옮기기·돌리기·끼워 넣기·빈 쪽 넣기는 redactions 를 같은 참조로 넘긴다", () => {
  const s = withRedactions();
  assert.equal(movePages(s, ["a:1"], null).redactions, s.redactions);
  assert.equal(rotatePages(s, ["a:1", "a:3"], 90).redactions, s.redactions);
  assert.equal(insertSource(s, B, 2).redactions, s.redactions);
  assert.equal(insertBlank(s, "a:1", SIZE, "blank-1").redactions, s.redactions);
});

test("가리기(5단계 B1): 쪽을 지우면 그 쪽 영역만 빠지고, 영역 없는 쪽만 지우면 같은 참조", () => {
  const s = withRedactions();
  const del = deletePages(s, ["a:1", "a:2"]);
  assert.deepEqual(Object.keys(del.redactions), ["a:3"]);
  assert.equal(del.redactions["a:3"], s.redactions["a:3"]);
  assert.equal(isPristine(del), false, "쪽을 지웠으니 pristine 아님(영역 판단과 별개)");
  assert.equal(deletePages(s, ["a:0", "a:4"]).redactions, s.redactions);
});

test("가리기(5단계 B1): subsetState 는 남는 쪽의 영역만 가져간다", () => {
  const s = withRedactions();
  const sub = subsetState(s, ["a:3", "a:0"]);
  assert.deepEqual(Object.keys(sub.redactions), ["a:3"]);
  assert.deepEqual(redactionsOn(sub, "a:3").map((r) => r.id), [1]);
  const sub1 = subsetState(s, ["a:1"]);
  assert.deepEqual(redactionsOn(sub1, "a:1").map((r) => [r.id, r.applied]), [[1, false], [2, true]]);
});

test("쪽을 지우거나 추리면 그 쪽의 문단 편집도 빠진다(5단계 D)", () => {
  const P = "0123456789abcdef";
  const para = (l: number[]) => ({ lines: l, prints: l.map(() => P), text: "가 나", verdict: { lines: 2, grown: 0, overlap: false } });
  const two = createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 2 });
  const s = putParagraphEdit(putParagraphEdit(two, "s:1", para([0, 1])), "s:0", para([2, 3]));
  assert.deepEqual(Object.keys(deletePages(s, ["s:1"]).paragraphEdits), ["s:0"]);
  assert.equal(deletePages(s, ["s:1"]).paragraphEdits["s:0"], s.paragraphEdits["s:0"]);
  assert.deepEqual(Object.keys(subsetState(s, ["s:0"]).paragraphEdits), ["s:0"]);
  const only1 = putParagraphEdit(two, "s:1", para([0, 1]));
  assert.deepEqual(deletePages(only1, ["s:1"]).paragraphEdits, {});
  assert.deepEqual(subsetState(only1, ["s:0"]).paragraphEdits, {});
});
