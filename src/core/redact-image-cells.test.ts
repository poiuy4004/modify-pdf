import { test } from "node:test";
import assert from "node:assert/strict";
import { areaCells, cellsKey } from "./redact-image-cells.ts";

// 10×10 표본 그림을 (100,100)~(200,200) 에 그림: cm [100 0 0 100 100 100]
const M = [100, 0, 0, 100, 100, 100] as const;

// 기대값은 D6 식(닫힌 구간)으로 셈한 값이다 — 개정 1 I3, 검토 탐침 cells.mjs 로 확인
test("왼쪽 아래 사분면 영역 → 경계 x=150·y=150 에 닿는 칸까지: 열 0~5, 행 4~9(첫 행이 위)", () => {
  assert.deepEqual(areaCells(M, 10, 10, [100, 100, 150, 150]), { c0: 0, r0: 4, c1: 5, r1: 9 });
});

test("ε 의 뜻: 경계를 넘으면 그 칸까지, 경계 안이면 거기까지", () => {
  assert.deepEqual(areaCells(M, 10, 10, [100, 100, 150.000001, 150]), { c0: 0, r0: 4, c1: 5, r1: 9 });
  assert.deepEqual(areaCells(M, 10, 10, [100, 100, 149.99, 150]), { c0: 0, r0: 4, c1: 4, r1: 9 });
});

test("칸 안쪽에서 시작한 영역도 그 칸부터(floor — round 면 1 이 된다, 변이 R22)", () => {
  assert.deepEqual(areaCells(M, 10, 10, [105.6, 100, 149.99, 150]), { c0: 0, r0: 4, c1: 4, r1: 9 });
});

test("그림 밖으로 넘친 영역은 그림 안으로 자르고, 겹치지 않으면 null", () => {
  assert.deepEqual(areaCells(M, 10, 10, [0, 0, 120, 120]), { c0: 0, r0: 7, c1: 2, r1: 9 });
  assert.equal(areaCells(M, 10, 10, [300, 300, 310, 310]), null);
});

test("뒤집힌 그림(cm [100 0 0 -100 100 200])은 행이 거꾸로", () => {
  assert.deepEqual(areaCells([100, 0, 0, -100, 100, 200], 10, 10, [100, 100, 150, 150]), { c0: 0, r0: 0, c1: 5, r1: 5 });
});

test("90° 돌린 그림(cm [0 100 -100 0 200 100])", () => {
  // 그림 공간 u 축이 사용자 +y, v 축이 사용자 −x. 경계에 닿는 칸까지(닫힌 구간)
  assert.deepEqual(areaCells([0, 100, -100, 0, 200, 100], 10, 10, [100, 100, 150, 150]), { c0: 0, r0: 0, c1: 5, r1: 5 });
});

test("넓이 0 행렬은 degenerate, 칸 열쇠는 차례와 무관", () => {
  assert.equal(areaCells([0, 0, 0, 0, 5, 5], 10, 10, [0, 0, 10, 10]), "degenerate");
  assert.equal(cellsKey([{ c0: 5, r0: 0, c1: 6, r1: 1 }, { c0: 0, r0: 0, c1: 1, r1: 1 }]), cellsKey([{ c0: 0, r0: 0, c1: 1, r1: 1 }, { c0: 5, r0: 0, c1: 6, r1: 1 }]));
});

// 아래는 브리프 밖에서 더한 경계 확인
test("칸 열쇠의 꼴: 정렬한 c0.r0.c1.r1 을 _ 로 잇는다", () => {
  assert.equal(cellsKey([{ c0: 5, r0: 0, c1: 6, r1: 1 }, { c0: 0, r0: 2, c1: 1, r1: 3 }]), "0.2.1.3_5.0.6.1");
  assert.equal(cellsKey([]), "");
});

test("끝없는 영역(EVERYWHERE)·NaN 이 나오는 셈은 그림 전체(더 지우는 쪽)", () => {
  assert.deepEqual(areaCells(M, 10, 10, [-Infinity, -Infinity, Infinity, Infinity]), { c0: 0, r0: 0, c1: 9, r1: 9 });
});

test("그림 경계에 꼭 닿기만 한 영역도 닫힌 구간이라 가장자리 칸을 채운다", () => {
  assert.deepEqual(areaCells(M, 10, 10, [200, 100, 250, 200]), { c0: 9, r0: 0, c1: 9, r1: 9 });
});

// 검토 Minor 1: 겹침 판정도 칸 단위 ε 의 닫힌 구간
test("그림 가장자리에 부동소수 오차만큼 못 미친 영역도 ε 안이면 가장자리 칸을 채운다", () => {
  assert.deepEqual(areaCells(M, 10, 10, [50, 100, 100 - 1e-9, 200]), { c0: 0, r0: 0, c1: 0, r1: 9 });
  assert.deepEqual(areaCells(M, 10, 10, [100, 200 + 1e-9, 200, 300]), { c0: 0, r0: 0, c1: 9, r1: 0 });
  // ε 를 넘게 떨어지면 겹치지 않음
  assert.equal(areaCells(M, 10, 10, [50, 100, 99.99, 200]), null);
});

// 검토 Minor 2: 한 축만 끝없는 영역은 그림 경계 상자와 먼저 교차시켜 셈한다
test("한 축만 끝없는 띠: 그림과 겹치지 않으면 null, 겹치면 그 띠의 칸만", () => {
  assert.equal(areaCells(M, 10, 10, [-Infinity, 300, Infinity, 310]), null);
  assert.deepEqual(areaCells(M, 10, 10, [-Infinity, 100, Infinity, 150]), { c0: 0, r0: 4, c1: 9, r1: 9 });
  assert.deepEqual(areaCells([0, 100, -100, 0, 200, 100], 10, 10, [120, -Infinity, 130, Infinity]), { c0: 0, r0: 1, c1: 9, r1: 3 });
});

test("(과제 12 앞 고침) 겹침 판정은 그림 크기와 무관하다: 그림 넓이의 ε 안쪽 밖의 영역은 어느 크기에서도 칸 하나(가장자리), 그 밖이면 어느 크기에서도 null", () => {
  // 그림 [100,200] 의 왼쪽 경계 x=100 보다 그림 넓이의 5×10⁻⁷ 만큼 왼쪽에서 끝나는 영역
  const near: readonly [number, number, number, number] = [50, 120, 100 - 5e-5, 130];
  for (const w of [1, 10, 1000]) assert.deepEqual(areaCells(M, w, 10, near), { c0: 0, r0: 6, c1: 0, r1: 8 }, `넓이 ${w}`);
  const far: readonly [number, number, number, number] = [50, 120, 100 - 2e-4, 130];
  for (const w of [1, 10, 1000]) assert.equal(areaCells(M, w, 10, far), null, `넓이 ${w}`);
});
