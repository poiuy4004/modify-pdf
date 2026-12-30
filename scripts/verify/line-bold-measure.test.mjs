// 굵게 획 비율 재기(4단계 B 과제 4 — 계획 D20)의 순수 함수: 잉크 화소 세기와 후보 고르기. 글꼴·pdftoppm 이 필요한 본 재기는 CLI 로 돌린다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inkCount, pickCandidate, readPgm } from "./line-bold-measure.mjs";

/** 손으로 만든 P5(PGM, 최댓값 255) — 머리말에 주석 한 줄 */
function pgm(width, height, pixels) {
  const head = new TextEncoder().encode(`P5\n# 시험\n${width} ${height}\n255\n`);
  const out = new Uint8Array(head.length + pixels.length);
  out.set(head);
  out.set(pixels, head.length);
  return out;
}

test("readPgm: 머리말(주석 포함)과 화소", () => {
  const g = readPgm(pgm(2, 2, [0, 255, 127, 128]));
  assert.deepEqual([g.width, g.height, [...g.data]], [2, 2, [0, 255, 127, 128]]);
  assert.throws(() => readPgm(new TextEncoder().encode("P6\n1 1\n255\n\0\0\0")), /P5/);
  assert.throws(() => readPgm(pgm(2, 2, [0, 0])), /모자람/);
});

test("inkCount: 상자 [x0, y0, x1, y1) 안에서 회색 < 128 인 화소 수(128 은 잉크가 아니다), 상자는 그림 안으로 자른다", () => {
  // 3×3: 첫 줄 0 0 255, 둘째 줄 127 128 0, 셋째 줄 255 255 0
  const bytes = pgm(3, 3, [0, 0, 255, 127, 128, 0, 255, 255, 0]);
  assert.equal(inkCount(bytes, [0, 0, 3, 3]), 5);
  assert.equal(inkCount(bytes, [0, 0, 2, 2]), 3);
  assert.equal(inkCount(bytes, [1, 1, 2, 2]), 0);
  assert.equal(inkCount(bytes, [-5, -5, 99, 99]), 5);
  assert.equal(inkCount(bytes, [2, 0, 3, 3]), 2);
});

test("pickCandidate: 두 글꼴 비의 평균이 1 에 가장 가까운 후보(같으면 앞 후보)", () => {
  const rows = [
    { font: "sans", candidate: 0.02, ratio: 0.8 }, { font: "serif", candidate: 0.02, ratio: 0.9 },
    { font: "sans", candidate: 0.03, ratio: 0.97 }, { font: "serif", candidate: 0.03, ratio: 1.01 },
    { font: "sans", candidate: 0.04, ratio: 1.1 }, { font: "serif", candidate: 0.04, ratio: 0.96 },
  ];
  assert.equal(pickCandidate(rows), 0.03); // 평균 0.02 → 0.85, 0.03 → 0.99, 0.04 → 1.03
  assert.equal(pickCandidate(rows.slice(4)), 0.04);
  assert.equal(pickCandidate([{ font: "a", candidate: 0.02, ratio: 0.75 }, { font: "a", candidate: 0.03, ratio: 1.25 }]), 0.02); // 같은 거리면 앞 후보
  assert.equal(pickCandidate([]), null);
});
