import { test } from "node:test";
import assert from "node:assert/strict";
import { dropDegenerate, hasInk, type EmPath } from "./em-path.ts";

test("dropDegenerate: 모든 점이 시작점과 같은 부분 경로를 빼고 나머지를 지킨다", () => {
  const p: EmPath = [["M", 0, 0], ["L", 0, 0], ["M", 1, 1], ["L", 2, 1], ["L", 2, 2], ["Z"], ["M", 3, 3], ["Z"]];
  assert.deepEqual(dropDegenerate(p), [["M", 1, 1], ["L", 2, 1], ["L", 2, 2], ["Z"]]);
});

test("dropDegenerate: 곡선 인자까지 시작점과 같으면 뺀다, 하나라도 다르면 지킨다", () => {
  assert.deepEqual(dropDegenerate([["M", 1, 2], ["C", 1, 2, 1, 2, 1, 2]]), []);
  const keep: EmPath = [["M", 1, 2], ["C", 1, 2, 1, 2, 1, 3]];
  assert.equal(dropDegenerate(keep), keep);
});

test("hasInk: 이동 명령 유무", () => {
  assert.equal(hasInk([]), false);
  assert.equal(hasInk([["Z"]]), false);
  assert.equal(hasInk([["M", 0, 0]]), true);
});
