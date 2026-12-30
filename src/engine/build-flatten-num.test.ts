// 엔진 재검토 r4 Minor 7: 굳히기 행렬(cm)을 전체 정밀도로 적는다 — 소수 6자리 반올림은 PDF.js 에서 위젯 사각형 안 화소를 ±1 바꿨다
// (nps 표본의 /Matrix 0.9999541788834788). 지수 표기는 내용 스트림 문법에 없으므로 쓰지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { num } from "./build-flatten-geom.ts";

test("num: 전체 정밀도로 적고(다시 읽으면 같은 수) 지수 표기·-0 을 쓰지 않는다", () => {
  for (const x of [0.9999541788834788, 1.000007469029797, 757.065, -12.5, 3, 0.1 + 0.2, 1e-7, -2.5e-9, 123456789.123456]) {
    const s = num(x);
    assert.doesNotMatch(s, /e/i, s);
    assert.ok(Math.abs(Number(s) - x) <= Math.abs(x) * 1e-15 || (Math.abs(x) < 1e-6 && Math.abs(Number(s) - x) < 1e-20), `${x} → ${s}`);
  }
  assert.equal(num(0.9999541788834788), "0.9999541788834788");
  assert.equal(num(-0), "0");
  assert.equal(num(1e-7), "0.0000001");
  assert.equal(num(2e21), "2000000000000000000000");
});
