import { test } from "node:test";
import assert from "node:assert/strict";
import { colorToRgb01, formatEmpty, isLineFormat, normalFormat, sameFormat } from "./line-format.ts";

test("정규형: 빈 값·배율 1·굵게 거짓은 뺀다", () => {
  assert.equal(normalFormat(undefined), undefined);
  assert.equal(normalFormat({ color: null, scale: 1, bold: false }), undefined);
  assert.deepEqual(normalFormat({ color: "#ff0000", scale: 1.5, bold: true }), { color: "#ff0000", scale: 1.5, bold: true });
  assert.deepEqual(normalFormat({ scale: 2 }), { scale: 2 });
});

test("꼴 검사: 빈 객체·모르는 키·범위 밖 배율·bold false 는 아니다", () => {
  assert.equal(isLineFormat({}), false);
  assert.equal(isLineFormat({ color: "#00ff00", x: 1 }), false);
  assert.equal(isLineFormat({ scale: 1 }), false);
  assert.equal(isLineFormat({ scale: 0 }), false);
  assert.equal(isLineFormat({ scale: 101 }), false);
  assert.equal(isLineFormat({ scale: Number.NaN }), false);
  assert.equal(isLineFormat({ bold: false }), false);
  assert.equal(isLineFormat({ color: "#FF0000" }), false); // 소문자만(core/objects.ts isColor)
  assert.equal(isLineFormat({ color: "#ff0000", scale: 0.5, bold: true }), true);
});

test("같은 서식: 필드 집합과 값", () => {
  assert.equal(sameFormat(undefined, undefined), true);
  assert.equal(sameFormat({ bold: true }, undefined), false);
  assert.equal(sameFormat({ color: "#123456", scale: 2 }, { scale: 2, color: "#123456" }), true);
  assert.equal(sameFormat({ scale: 2 }, { scale: 2.0000001 }), false);
});

test("배율 경계: 0.01·100 은 받고, 바로 밖·Infinity·NaN 은 거절(과제 1 검토 Minor 1)", () => {
  assert.equal(isLineFormat({ scale: 0.01 }), true);
  assert.equal(isLineFormat({ scale: 100 }), true);
  assert.equal(isLineFormat({ scale: 0.0099 }), false);
  assert.equal(isLineFormat({ scale: 100.0001 }), false);
  assert.equal(isLineFormat({ scale: Number.POSITIVE_INFINITY }), false);
  assert.equal(isLineFormat({ scale: Number.NEGATIVE_INFINITY }), false);
  assert.equal(isLineFormat({ scale: Number.NaN }), false);
});

test("같은 서식: 색만 다르면 다르다(과제 1 검토 Minor 2)", () => {
  assert.equal(sameFormat({ color: "#123456" }, { color: "#123457" }), false);
  assert.equal(sameFormat({ color: "#123456" }, undefined), false);
  assert.equal(sameFormat({ color: "#123456", bold: true }, { color: "#123456", bold: true }), true);
});

test("색 → 0~1 세 값, 빈 서식", () => {
  assert.deepEqual(colorToRgb01("#ff8000"), [1, 128 / 255, 0]);
  assert.equal(formatEmpty(undefined), true);
  assert.equal(formatEmpty({ bold: true }), false);
});
