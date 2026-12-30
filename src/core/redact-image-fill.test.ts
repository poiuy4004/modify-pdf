import { test } from "node:test";
import assert from "node:assert/strict";
import { cellsHold, fillCells, fillValue, to8bit } from "./redact-image-fill.ts";

test("회색 dark: Decode [0 1] → 0, [1 0] → 255", () => {
  assert.deepEqual(fillValue("gray", 1, 8, [0, 1], "dark"), [0]);
  assert.deepEqual(fillValue("gray", 1, 8, [1, 0], "dark"), [255]);
});

test("RGB dark → (0,0,0), CMYK dark → (0,0,0,1)", () => {
  assert.deepEqual(fillValue("rgb", 3, 8, [0, 1, 0, 1, 0, 1], "dark"), [0, 0, 0]);
  assert.deepEqual(fillValue("cmyk", 4, 8, [0, 1, 0, 1, 0, 1, 0, 1], "dark"), [0, 0, 0, 255]);
});

test("Indexed 4비트 Decode [0 15] → 색인 0", () => {
  assert.deepEqual(fillValue("indexed", 1, 4, [0, 15], "dark"), [0]);
});

test("Separation dark → 가득 칠함 255, DeviceN 은 성분마다", () => {
  assert.deepEqual(fillValue("separation", 1, 8, [0, 1], "dark"), [255]);
  assert.deepEqual(fillValue("devicen", 2, 4, [0, 1, 0, 1], "dark"), [15, 15]);
});

test("스텐실 unpainted: Decode [0 1] → 1, [1 0] → 0", () => {
  assert.deepEqual(fillValue("stencil", 1, 1, [0, 1], "unpainted"), [1]);
  assert.deepEqual(fillValue("stencil", 1, 1, [1, 0], "unpainted"), [0]);
});

test("SMask opaque 8비트 → 255", () => {
  assert.deepEqual(fillValue("gray", 1, 8, [0, 1], "opaque"), [255]);
});

test("Lab dark: L 0, a·b 0 을 범위 안 날값으로(반올림)", () => {
  assert.deepEqual(fillValue("lab", 3, 8, [0, 100, -128, 127, -128, 127], "dark"), [0, 128, 128]);
  // 범위에 0 이 없으면 가까운 끝으로 자른다
  assert.deepEqual(fillValue("lab", 3, 8, [0, 100, 10, 20, -128, 127], "dark"), [0, 0, 128]);
});

test("Dmax = Dmin 이면 0, Decode 길이가 2·성분 수가 아니면 RangeError", () => {
  assert.deepEqual(fillValue("gray", 1, 8, [0.5, 0.5], "dark"), [0]);
  assert.throws(() => fillValue("rgb", 3, 8, [0, 1], "dark"), RangeError);
});

/** 행 r 의 비트 문자열(채움 비트 포함) */
const bitsOf = (s: Uint8Array, rowBytes: number, r: number): string =>
  Array.from(s.subarray(r * rowBytes, (r + 1) * rowBytes), (b) => b.toString(2).padStart(8, "0")).join("");

test("fillCells 1비트 10×2: 둘째 행 비트 3·4·5 만 바뀌고 채움 비트·다른 비트·첫 행은 그대로", () => {
  const s = new Uint8Array([0b10100101, 0b11000000, 0b10000001, 0b01111111]);
  const before = s.slice();
  fillCells(s, 10, 1, 1, [{ c0: 3, r0: 1, c1: 5, r1: 1 }], [1]);
  assert.equal(bitsOf(s, 2, 0), bitsOf(before, 2, 0));
  assert.equal(bitsOf(s, 2, 1), "1001110101111111");
  fillCells(s, 10, 1, 1, [{ c0: 3, r0: 1, c1: 5, r1: 1 }], [0]);
  assert.equal(bitsOf(s, 2, 1), "1000000101111111");
});

test("fillCells 4비트 3성분 3×2: 열 1 행 0 의 세 니블만 바뀐다(행 끝 반 바이트 그대로)", () => {
  // 행 바이트 = ceil(3·3·4/8) = 5, 니블 9개 + 채움 니블 1개
  const s = new Uint8Array([0xab, 0xcd, 0xef, 0x12, 0x3f, 0x99, 0x99, 0x99, 0x99, 0x9f]);
  fillCells(s, 3, 3, 4, [{ c0: 1, r0: 0, c1: 1, r1: 0 }], [1, 2, 3]);
  assert.deepEqual(Array.from(s), [0xab, 0xc1, 0x23, 0x12, 0x3f, 0x99, 0x99, 0x99, 0x99, 0x9f]);
});

test("fillCells 2비트 1성분 5×2: 열 1~2 행 0~1 만 바뀐다", () => {
  // 행 바이트 = ceil(5·2/8) = 2, 값 10개 비트 + 채움 6비트
  const s = new Uint8Array([0b00000000, 0b00111111, 0b11111111, 0b11111111]);
  fillCells(s, 5, 1, 2, [{ c0: 1, r0: 0, c1: 2, r1: 1 }], [2]);
  assert.equal(bitsOf(s, 2, 0), "0010100000111111");
  assert.equal(bitsOf(s, 2, 1), "1110101111111111");
});

test("fillCells 8비트는 바로 대입, 그림 밖 열·음수 색인은 그림 안으로 자른다", () => {
  const s = new Uint8Array(2 * 2 * 3).fill(9);
  fillCells(s, 2, 3, 8, [{ c0: 1, r0: -1, c1: 5, r1: 1 }], [1, 2, 3]);
  assert.deepEqual(Array.from(s), [9, 9, 9, 1, 2, 3, 9, 9, 9, 1, 2, 3]);
});

// 검토 Minor 3: 부르는 쪽 실수를 삼키지 않는다
test("fillCells: 표본에 없는 행을 칸이 요구하면(표본이 짧으면) RangeError, 표본은 그대로", () => {
  const s = new Uint8Array(2 * 3 * 2).fill(9); // 너비 2·성분 3·8비트 → 2행
  assert.throws(() => fillCells(s, 2, 3, 8, [{ c0: 0, r0: 1, c1: 1, r1: 2 }], [1, 2, 3]), RangeError);
  assert.deepEqual(Array.from(s), new Array(12).fill(9));
  const b = new Uint8Array(3); // 1비트 10×2 는 4바이트가 필요
  assert.throws(() => fillCells(b, 10, 1, 1, [{ c0: 0, r0: 1, c1: 0, r1: 1 }], [1]), RangeError);
});

test("to8bit: 16비트 표본의 위 바이트", () => {
  assert.deepEqual(Array.from(to8bit(new Uint8Array([0x12, 0x34, 0xff, 0x00, 0x00, 0xff]))), [0x12, 0xff, 0x00]);
});

test("cellsHold(과제 12 앞 고침 1 — 검토 I5): 칸 안 표본이 모두 값과 같을 때만 참 — 8비트·1비트, 칸 없음은 참, 짧은 표본은 거짓", () => {
  const g8 = Uint8Array.from([0, 0, 9, 7, 0, 0, 5, 5]); // 4×2 회색
  assert.equal(cellsHold(g8, 4, 1, 8, [{ c0: 0, r0: 0, c1: 1, r1: 1 }], [0]), true);
  assert.equal(cellsHold(g8, 4, 1, 8, [{ c0: 0, r0: 0, c1: 2, r1: 0 }], [0]), false);
  assert.equal(cellsHold(g8, 4, 1, 8, [], [0]), true);
  assert.equal(cellsHold(g8, 4, 1, 8, [{ c0: 0, r0: 0, c1: 0, r1: 5 }], [0]), false, "짧은 표본");
  const bits = Uint8Array.from([0xfd, 0x00]); // 8×2 1비트: 0행 = 11111101
  assert.equal(cellsHold(bits, 8, 1, 1, [{ c0: 0, r0: 0, c1: 2, r1: 0 }], [1]), true);
  assert.equal(cellsHold(bits, 8, 1, 1, [{ c0: 5, r0: 0, c1: 6, r1: 0 }], [1]), false, "6열은 0");
  // fillCells 가 바꾸는 것이 없음과 같다
  for (const cells of [[{ c0: 0, r0: 0, c1: 2, r1: 0 }], [{ c0: 0, r0: 0, c1: 7, r1: 1 }]]) {
    const copy = bits.slice();
    fillCells(copy, 8, 1, 1, cells, [1]);
    assert.equal(cellsHold(bits, 8, 1, 1, cells, [1]), copy.every((v, i) => v === bits[i]));
  }
});
