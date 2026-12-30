// 7② 측정(measurePush)을 손으로 센 펜 원점으로 고정한다(과제 15 수정 1 — 엔진과 독립인 정의).
// 펜 글자는 { text, x, y, ex, ey, em, isSpace } — ex 는 원점 + 전진(폭·크기·장평 + Tc, 공백이면 + Tw). 모두 y 0, em 10(문턱 2pt).
import { test } from "node:test";
import assert from "node:assert/strict";
import { measurePush } from "./line-measure.mjs";

const g = (text, x, ex, isSpace = false) => ({ text, x, y: 0, ex, ey: 0, em: 10, isSpace });
const near = (a, b) => Math.abs(a - b) < 1e-9;

test("7②: 폭 큰 치환 — 뒤 글자가 새·옛 구간 길이 차(9 − 6 = 3)만큼 밀리면 통과, 제자리면 실패", () => {
  const before = [g("A", 0, 6), g("B", 6, 12), g("C", 12, 18)];
  const after = [g("A", 0, 6), g("W", 6, 15), g("C", 15, 21)];
  const r = measurePush(before, after, { first: 1, prev: 0, follow: [2], newChars: ["W"] });
  assert.equal(r.status, "PASS");
  assert.ok(near(r.expected, 3) && near(r.own, 0) && near(r.worst, 0), JSON.stringify(r));
  assert.equal(r.exception, false);
  // 기대를 0 으로 두는 구현은 이 경우를 통과시키지 못한다: 뒤 글자가 밀리지 않은 결과는 실패
  const stuck = [g("A", 0, 6), g("W", 6, 15), g("C", 12, 18)];
  assert.equal(measurePush(before, stuck, { first: 1, prev: 0, follow: [2], newChars: ["W"] }).status, "FAIL");
});

test("7②: 폭 작은 치환 — 뒤 글자가 3pt 당겨지면 통과, 1pt 어긋나면 실패", () => {
  const before = [g("A", 0, 6), g("B", 6, 12), g("C", 12, 18), g("D", 18, 24)];
  const ok = [g("A", 0, 6), g("i", 6, 9), g("C", 9, 15), g("D", 15, 21)];
  const r = measurePush(before, ok, { first: 1, prev: 0, follow: [2, 3], newChars: ["i"] });
  assert.equal(r.status, "PASS");
  assert.ok(near(r.expected, -3) && r.checked === 2, JSON.stringify(r));
  const off = [g("A", 0, 6), g("i", 6, 9), g("C", 10, 16), g("D", 16, 22)];
  const bad = measurePush(before, off, { first: 1, prev: 0, follow: [2, 3], newChars: ["i"] });
  assert.equal(bad.status, "FAIL");
  assert.ok(near(bad.worst, 1), String(bad.worst));
});

test("7②: Tc 줄 — 구간 길이에 Tc 가 든다(옛 6+1, 새 9+1 → 3). Tc 를 뺀 틈으로 놓으면 실패", () => {
  const before = [g("A", 0, 7), g("B", 7, 14), g("C", 14, 21)];
  const after = [g("A", 0, 7), g("W", 7, 17), g("C", 17, 24)];
  assert.equal(measurePush(before, after, { first: 1, prev: 0, follow: [2], newChars: ["W"] }).status, "PASS");
  const lost = [g("A", 0, 7), g("W", 7, 17), g("C", 16, 23)];
  assert.equal(measurePush(before, lost, { first: 1, prev: 0, follow: [2], newChars: ["W"] }).status, "FAIL");
});

test("7②: Tw 줄 — 뒤 공백 글자의 전진(3 + Tw 2)은 구간 밖이라 공백과 그 뒤 글자가 모두 3 밀린다", () => {
  const before = [g("X", 0, 6), g(" ", 6, 11, true), g("Y", 11, 17)];
  const after = [g("W", 0, 9), g(" ", 9, 14, true), g("Y", 14, 20)];
  const r = measurePush(before, after, { first: 0, prev: -1, follow: [1, 2], newChars: ["W"] });
  assert.equal(r.status, "PASS");
  assert.equal(r.exception, false);
  assert.ok(near(r.expected, 3), String(r.expected));
});

test("7②: 넓은 자간(Tc 3) — 끝에 Tc 가 들어 틈은 0 이고 예외가 아니다", () => {
  const before = [g("A", 0, 9), g("B", 9, 18), g("C", 18, 27)];
  const after = [g("A", 0, 9), g("W", 9, 21), g("C", 21, 30)];
  const r = measurePush(before, after, { first: 1, prev: 0, follow: [2], newChars: ["W"] });
  assert.equal(r.status, "PASS");
  assert.equal(r.exception, false);
});

test("7②: 바꾼 글자 자신이 0.5pt 움직이면 뒤 글자가 맞아도 실패(a)", () => {
  const before = [g("A", 0, 6), g("B", 6, 12), g("C", 12, 18)];
  const after = [g("A", 0, 6), g("W", 6.5, 15.5), g("C", 15, 21)];
  const r = measurePush(before, after, { first: 1, prev: 0, follow: [2], newChars: ["W"] });
  assert.equal(r.status, "FAIL");
  assert.ok(near(r.own, 0.5), String(r.own));
});

test("7②: 뒤 글자가 없으면 NONE(통과가 아니다)", () => {
  const before = [g("A", 0, 6), g("B", 6, 12)];
  const after = [g("A", 0, 6), g("W", 6, 15)];
  const r = measurePush(before, after, { first: 1, prev: 0, follow: [], newChars: ["W"] });
  assert.equal(r.status, "NONE");
  assert.equal(r.checked, 0);
});

test("7②: 가상 공백 예외 — 앞 경계 틈 4pt ≥ 0.2em(2pt), 공백 글자 바꾸기", () => {
  const before = [g("A", 0, 6), g("B", 10, 16), g("C", 16, 22)];
  const after = [g("A", 0, 6), g("W", 8, 17), g("C", 17, 23)];
  const r = measurePush(before, after, { first: 1, prev: 0, follow: [2], newChars: ["W"] });
  assert.equal(r.exception, true);
  assert.match(r.why, /앞 경계/u);
  const trail = measurePush([g("A", 0, 6), g("B", 6, 12), g("C", 15, 21)], [g("A", 0, 6), g("W", 6, 15), g("C", 18, 24)], { first: 1, prev: 0, follow: [2], newChars: ["W"] });
  assert.equal(trail.exception, true);
  assert.equal(trail.status, "PASS");
  const space = measurePush([g("A", 0, 6), g(" ", 6, 9, true), g("C", 9, 15)], [g("A", 0, 6), g("x", 6, 11), g("C", 11, 17)], { first: 1, prev: 0, follow: [2], newChars: ["x"] });
  assert.equal(space.exception, true);
  assert.match(space.why, /공백 글자/u);
});

test("7②: 뒤 글자의 결과 짝이 없으면 FAIL(NONE 이 아니다 — 과제 15 재검토 Minor 3, 과제 16)", () => {
  const before = [g("A", 0, 6), g("B", 6, 12), g("C", 12, 18)];
  const after = [g("A", 0, 6), g("W", 6, 15)]; // C 가 결과에서 사라짐
  const r = measurePush(before, after, { first: 1, prev: 0, follow: [2], newChars: ["W"] });
  assert.equal(r.status, "FAIL");
  assert.match(r.why, /짝 없음/u);
});
