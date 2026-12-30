import { test } from "node:test";
import assert from "node:assert/strict";
import type { Rotation } from "./coords.ts";
import { applyLineEnd, lineEndOf, lineEndRange } from "./line-panel.ts";
import type { LineObject } from "./objects.ts";

const SIZE = { width: 600, height: 800 };
const ROTS: readonly Rotation[] = [0, 90, 180, 270];
const line: LineObject = { kind: "line", arrow: false, from: { x: 100, y: 700 }, to: { x: 300, y: 650 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5 };

test("lineEndOf: 보이는 쪽 왼쪽·위 가장자리에서 끝점까지(pt)", () => {
  assert.deepEqual(lineEndOf(line, "from", SIZE, 1, 0), { x: 100, y: 100 });
  assert.deepEqual(lineEndOf(line, "to", SIZE, 1, 0), { x: 300, y: 150 });
  assert.deepEqual(lineEndOf(line, "from", SIZE, 1, 90), { x: 700, y: 100 });
  assert.deepEqual(lineEndOf(line, "from", SIZE, 1, 180), { x: 500, y: 700 });
  assert.deepEqual(lineEndOf(line, "from", SIZE, 1, 270), { x: 100, y: 500 });
  assert.deepEqual(lineEndOf(line, "from", SIZE, 2, 0), { x: 200, y: 200 }, "userUnit 2 면 pt 는 두 배");
});

test("applyLineEnd: 네 회전 × 두 끝 × 두 축 왕복 — 넣은 값이 그대로 읽히고 다른 값은 그대로", () => {
  for (const r of ROTS) {
    for (const end of ["from", "to"] as const) {
      for (const axis of ["x", "y"] as const) {
        const before = lineEndOf(line, end, SIZE, 1, r);
        const next = applyLineEnd(line, end, axis, before[axis] + 12.5, SIZE, 1, r);
        assert.ok(next !== null);
        const after = lineEndOf(next, end, SIZE, 1, r);
        assert.equal(after[axis], before[axis] + 12.5, `R=${r} ${end}.${axis}`);
        const other = axis === "x" ? "y" : "x";
        assert.equal(after[other], before[other], `R=${r} ${end} 다른 축`);
        const otherEnd = end === "from" ? "to" : "from";
        assert.deepEqual(next[otherEnd], line[otherEnd], "다른 끝점은 그대로");
      }
    }
  }
});

test("lineEndRange: 가운데가 보이는 쪽 안에 머무는 범위, 넘는 값은 그 끝으로 자른다", () => {
  // R=0: 다른 끝(to) 의 보이는 x = 300 → from.x ∈ [−300, 2·600 − 300]
  assert.deepEqual(lineEndRange(line, "from", "x", SIZE, 1, 0), [-300, 900]);
  assert.deepEqual(lineEndRange(line, "from", "y", SIZE, 1, 0), [-150, 1450]);
  const far = applyLineEnd(line, "from", "x", 5000, SIZE, 1, 0)!;
  assert.equal(lineEndOf(far, "from", SIZE, 1, 0).x, 900);
  assert.deepEqual(lineEndRange(line, "to", "x", SIZE, 1, 90), [-700, 900], "R=90 보이는 너비 800");
});

test("applyLineEnd: 다른 끝점과 같아지면 null, 수가 아니면 null", () => {
  assert.equal(applyLineEnd(line, "from", "x", 300, { width: 600, height: 800 }, 1, 0) === null, false, "x 만 같으면 괜찮다");
  const flat: LineObject = { ...line, from: { x: 100, y: 650 } };
  assert.equal(applyLineEnd(flat, "from", "x", 300, SIZE, 1, 0), null);
  assert.equal(applyLineEnd(line, "from", "x", Number.NaN, SIZE, 1, 0), null);
});

test("applyLineEnd: 칸이 보이는 자리(0.1pt)에서 다른 끝점과 같아지면 null — 0.04pt 짜리 보이지 않는 선을 받지 않는다(과제 13 브라우저 확인)", () => {
  // 시작 끝이 보이는 쪽 (75, 225.14) 처럼 소수 둘째 자리를 가진 선: 칸은 225.1 로 보이고, 끝을 (75, 225.1) 로 넣으면 0.04pt 선이 되었다
  const odd: LineObject = { ...line, from: { x: 75, y: 800 - 225.14 }, to: { x: 325, y: 800 - 187.6 } };
  assert.equal(applyLineEnd({ ...odd, to: { x: 75, y: 800 - 187.6 } }, "to", "y", 225.1, SIZE, 1, 0), null);
  // 0.1pt 이상 떨어지면 받는다
  assert.notEqual(applyLineEnd({ ...odd, to: { x: 75, y: 800 - 187.6 } }, "to", "y", 225.3, SIZE, 1, 0), null);
});
