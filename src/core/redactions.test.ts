import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState, isPristine, type DocState } from "./doc-state.ts";
import {
  addRedaction,
  appliedKey,
  appliedOn,
  hasApplied,
  isRedaction,
  markApplied,
  moveRedaction,
  normalizeRect,
  pendingCount,
  redactionsKept,
  redactionsOn,
  removeRedaction,
  type Redaction,
} from "./redactions.ts";
import { REDACT_AREAS_PER_PAGE } from "./redact-limits.ts";
import { addCounts, emptyCounts, emptyPageFacts, redactAreaReport, totalCounts, type RedactCounts, type RedactPlanResult } from "./redact-report.ts";
import { EMPTY_REMNANTS } from "./remnant-report.ts";

const base = (): DocState => createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 3 });

/** 쪽 p 에 사각형을 더하고 새 상태를 돌려준다(시험 도우미 — null 이면 실패) */
function add(state: DocState, page: string, rect: readonly [number, number, number, number] = [10, 10, 50, 30]): { state: DocState; id: number } {
  const out = addRedaction(state, page, rect);
  assert.ok(out !== null, "영역을 더하지 못함");
  return out;
}

test("createDocState 직후 redactions 는 빈 표, isPristine 참", () => {
  const s = base();
  assert.deepEqual(s.redactions, {});
  assert.equal(isPristine(s), true);
  assert.equal(hasApplied(s), false);
  assert.equal(pendingCount(s), 0);
  assert.deepEqual(redactionsOn(s, "a:0"), []);
});

test("addRedaction: id 는 그 쪽에 남은 최댓값 + 1 — 같은 상태 안에서 겹치지 않고 목록은 id 오름차순(D1)", () => {
  const r1 = add(base(), "a:0");
  assert.equal(r1.id, 1);
  assert.deepEqual(redactionsOn(r1.state, "a:0"), [{ id: 1, rect: [10, 10, 50, 30], applied: false, origin: "drawn" }]);
  const r2 = add(r1.state, "a:0", [60, 60, 80, 80]);
  assert.equal(r2.id, 2);
  const r3 = add(removeRedaction(r2.state, "a:0", 1), "a:0");
  assert.equal(r3.id, 3);
  assert.deepEqual(redactionsOn(r3.state, "a:0").map((r) => r.id), [2, 3]);
  const r4 = add(removeRedaction(r3.state, "a:0", 3), "a:0");
  assert.equal(r4.id, 3);
  const ids = redactionsOn(r4.state, "a:0").map((r) => r.id);
  assert.deepEqual(ids, [2, 3]);
  assert.equal(new Set(ids).size, ids.length);
  // 다른 쪽은 따로 센다
  assert.equal(add(r4.state, "a:1").id, 1);
  // 입력 상태는 그대로
  assert.deepEqual(r1.state.redactions["a:0"]!.map((r) => r.id), [1]);
});

test("addRedaction: 거꾸로 준 사각형은 정렬, 1 보다 좁거나 유한하지 않으면 null, 없는 쪽도 null", () => {
  const r = add(base(), "a:0", [50, 30, 10, 10]);
  assert.deepEqual(redactionsOn(r.state, "a:0")[0]!.rect, [10, 10, 50, 30]);
  assert.equal(addRedaction(base(), "a:0", [10, 10, 10.5, 30]), null);
  assert.equal(addRedaction(base(), "a:0", [10, 10, 50, 10.5]), null);
  assert.equal(addRedaction(base(), "a:0", [Number.NaN, 10, 50, 30]), null);
  assert.equal(addRedaction(base(), "a:0", [10, 10, Infinity, 30]), null);
  assert.equal(addRedaction(base(), "zz", [10, 10, 50, 30]), null);
  assert.deepEqual(normalizeRect([10, 10, 11, 11]), [10, 10, 11, 11]);
  assert.equal(normalizeRect([10, 10, 10.999, 11]), null);
});

test("addRedaction: 쪽당 상한을 넘으면 null", () => {
  let s = base();
  for (let i = 0; i < REDACT_AREAS_PER_PAGE; i++) s = add(s, "a:0", [i, 0, i + 1, 1]).state;
  assert.equal(redactionsOn(s, "a:0").length, REDACT_AREAS_PER_PAGE);
  assert.equal(addRedaction(s, "a:0", [0, 0, 5, 5]), null);
  assert.ok(addRedaction(s, "a:1", [0, 0, 5, 5]) !== null, "다른 쪽은 따로 센다");
});

test("markApplied: 적용하면 pristine 아님, appliedOn·pendingCount 가 바뀐다. 적용 전 영역만 있으면 pristine(약속 16-①·③)", () => {
  const a = add(base(), "a:0");
  const b = add(a.state, "a:0", [60, 60, 80, 80]);
  const c = add(b.state, "a:2");
  assert.equal(isPristine(c.state), true, "적용 전 영역은 파일을 바꾸지 않는다");
  assert.equal(pendingCount(c.state), 3);
  const applied = markApplied(c.state, { "a:0": [b.id] });
  assert.equal(isPristine(applied), false);
  assert.equal(hasApplied(applied), true);
  assert.deepEqual(appliedOn(applied, "a:0").map((r) => r.id), [b.id]);
  assert.deepEqual(appliedOn(applied, "a:2"), []);
  assert.equal(pendingCount(applied), 2);
  // 없는 id·없는 쪽·이미 적용된 것만이면 같은 객체
  assert.equal(markApplied(applied, { "a:0": [b.id, 99], "zz": [1] }), applied);
  // 적용된 영역을 지우면(= 되돌림) 다시 pristine
  assert.equal(isPristine(removeRedaction(applied, "a:0", b.id)), true);
});

test("moveRedaction: 적용된 영역은 같은 객체, 적용 전 영역은 새 사각형(정렬), 잘못된 사각형·없는 id 는 같은 객체", () => {
  const a = add(base(), "a:0");
  const moved = moveRedaction(a.state, "a:0", a.id, [100, 100, 20, 20]);
  assert.deepEqual(redactionsOn(moved, "a:0")[0]!.rect, [20, 20, 100, 100]);
  assert.equal(moveRedaction(a.state, "a:0", a.id, [0, 0, 0.5, 5]), a.state);
  assert.equal(moveRedaction(a.state, "a:0", 42, [0, 0, 5, 5]), a.state);
  const applied = markApplied(a.state, { "a:0": [a.id] });
  assert.equal(moveRedaction(applied, "a:0", a.id, [0, 0, 5, 5]), applied);
});

test("removeRedaction: 마지막 영역을 지우면 쪽 키가 빠진다, 없는 id 는 같은 객체", () => {
  const a = add(base(), "a:0");
  const gone = removeRedaction(a.state, "a:0", a.id);
  assert.equal(Object.hasOwn(gone.redactions, "a:0"), false);
  assert.equal(removeRedaction(a.state, "a:0", 7), a.state);
});

test("redactionsKept: pred 가 참인 쪽만, 빠지는 쪽이 없으면 같은 참조", () => {
  const s = add(add(base(), "a:0").state, "a:1").state;
  assert.equal(redactionsKept(s, () => true), s.redactions);
  assert.deepEqual(Object.keys(redactionsKept(s, (p) => p !== "a:0")), ["a:1"]);
});

test("isRedaction: 꼴 검사 — rect 성분이 유한하지 않거나 origin 이 다르거나 필드가 다르면 거짓", () => {
  const ok: Redaction = { id: 1, rect: [0, 0, 10, 10], applied: false, origin: "drawn" };
  assert.equal(isRedaction(ok), true);
  assert.equal(isRedaction({ ...ok, applied: true }), true);
  assert.equal(isRedaction({ ...ok, rect: [0, 0, Number.NaN, 10] }), false);
  assert.equal(isRedaction({ ...ok, rect: [0, 0, Infinity, 10] }), false);
  assert.equal(isRedaction({ ...ok, rect: [10, 0, 0, 10] }), false, "정렬되지 않음");
  assert.equal(isRedaction({ ...ok, rect: [0, 0, 10] }), false);
  assert.equal(isRedaction({ ...ok, origin: "auto" }), false);
  assert.equal(isRedaction({ ...ok, id: 0 }), false);
  assert.equal(isRedaction({ ...ok, id: 1.5 }), false);
  assert.equal(isRedaction({ ...ok, applied: "yes" }), false);
  assert.equal(isRedaction({ ...ok, extra: 1 }), false);
  assert.equal(isRedaction(null), false);
});

test("appliedKey: 적용된 것만, id·rect 를 0.001 격자로 36진 — 글자는 [0-9a-z.], 음수도 표현, 적용된 것이 없으면 빈 글", () => {
  const pending: Redaction = { id: 1, rect: [0, 0, 10, 10], applied: false, origin: "drawn" };
  const applied: Redaction = { id: 2, rect: [10.0004, 20, 30.5, 40], applied: true, origin: "drawn" };
  assert.equal(appliedKey([]), "");
  assert.equal(appliedKey([pending]), "");
  const k = appliedKey([pending, applied]);
  assert.match(k, /^[0-9a-z.]+$/);
  // 영역마다 다섯 수(id·x0·y0·x1·y1)
  assert.equal(k.split(".").length, 5);
  // 0.001 격자 안의 차이는 같은 키, 격자를 넘으면 다른 키
  assert.equal(appliedKey([{ ...applied, rect: [10, 20, 30.5, 40] }]), k);
  assert.notEqual(appliedKey([{ ...applied, rect: [10.002, 20, 30.5, 40] }]), k);
  assert.notEqual(appliedKey([{ ...applied, id: 3 }]), k);
  // 음수 좌표도 글자 집합 안에서, 부호가 다르면 다른 키
  const neg = appliedKey([{ ...applied, rect: [-5, -5, 1, 1] }]);
  assert.match(neg, /^[0-9a-z.]+$/);
  assert.notEqual(neg, appliedKey([{ ...applied, rect: [5, 5, 11, 11] }]));
  // 값이 같으면 객체가 달라도 같은 키(구조화 복제 뒤 엔진에서 다시 셈해도 같다)
  assert.equal(appliedKey([structuredClone(applied)]), appliedKey([applied]));
});

test("redact-report: emptyCounts·addCounts·totalCounts 가 모든 쪽·영역의 셈을 더한다", () => {
  const zero = emptyCounts();
  assert.deepEqual(Object.keys(zero).sort(), ["altTexts", "annots", "glyphs", "images", "imagesKept", "imagesPartial", "imagesWhole", "newImages", "shadings", "shapes", "shapesCrossing"]);
  assert.ok(Object.values(zero).every((v) => v === 0));
  const c = (glyphs: number, annots: number): RedactCounts => ({ ...emptyCounts(), glyphs, annots });
  assert.deepEqual(addCounts(c(1, 2), c(3, 4)), c(4, 6));
  const result: RedactPlanResult = {
    pages: [
      { page: "a:0", areas: [redactAreaReport(1, null, c(5, 0)), redactAreaReport(2, null, c(1, 1))], pageBlocked: null, extrasRemoved: ["Thumb"], ...emptyPageFacts() },
      { page: "a:2", areas: [redactAreaReport(1, "glyph-unknown", emptyCounts())], pageBlocked: "glyph-unknown", extrasRemoved: [], ...emptyPageFacts() },
      { page: "a:1", areas: [redactAreaReport(1, null, { ...c(0, 0), shapes: 2 })], pageBlocked: null, extrasRemoved: [], ...emptyPageFacts() },
    ],
    imageObjectsKept: 0,
    formObjectsKept: 0, remnants: EMPTY_REMNANTS,
  };
  assert.deepEqual(totalCounts(result), { ...c(6, 1), shapes: 2 });
  assert.deepEqual(totalCounts({ pages: [] }), emptyCounts());
});

test("isRedaction(5단계 B3 D22): origin 은 drawn·found·remnant 셋, 같은 사각형·다른 origin 이면 appliedKey 같음", () => {
  const ok: Redaction = { id: 1, rect: [0, 0, 10, 10], applied: true, origin: "drawn" };
  assert.equal(isRedaction({ ...ok, origin: "found" }), true);
  assert.equal(isRedaction({ ...ok, origin: "remnant" }), true);
  assert.equal(isRedaction({ ...ok, origin: "other" }), false);
  assert.equal(appliedKey([{ ...ok, origin: "found" }]), appliedKey([ok]));
  assert.equal(appliedKey([{ ...ok, origin: "remnant" }]), appliedKey([ok]));
});
