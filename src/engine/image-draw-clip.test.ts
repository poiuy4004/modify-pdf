// 그림 목록의 클립·소프트 마스크 추적기(5단계 A 과제 2 — 계획 D7·D8) 시험. 추적기를 연산자 목록으로 직접 몬다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Matrix } from "../core/coords.ts";
import { iterateContentOps } from "./content-tokens.ts";
import { ClipDepthError, ClipTracker, type GsLookup } from "./image-draw-clip.ts";
import { Q_DEPTH_LIMIT } from "./line-limits.ts";

const ID: Matrix = [1, 0, 0, 1, 0, 0];
const bytes = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
const noGs: GsLookup = () => "keep";

/** 내용 문자열의 연산자를 모두 추적기에 넣는다(CTM 은 고정) */
function run(content: string, ctm: Matrix = ID, gs: GsLookup = noGs): ClipTracker {
  const t = new ClipTracker(gs);
  for (const op of iterateContentOps(bytes(content))) t.op(op.op, op.operands, ctm);
  return t;
}

test("사각 경로 하나의 클립은 사용자 공간 상자", () => {
  assert.deepEqual(run("10 20 100 50 re W n").current().clip, { kind: "rect", box: [10, 20, 110, 70] });
});

test("두 사각 클립은 교집합", () => {
  assert.deepEqual(run("10 20 100 50 re W n 0 0 60 60 re W n").current().clip, { kind: "rect", box: [10, 20, 60, 60] });
});

test("선으로 만든 경로의 클립은 복잡", () => {
  assert.deepEqual(run("0 0 m 10 0 l 10 10 l h W n").current().clip, { kind: "complex" });
});

test("사각 경로 둘의 클립은 복잡", () => {
  assert.deepEqual(run("0 0 5 5 re 10 10 5 5 re W n").current().clip, { kind: "complex" });
});

test("Q 가 클립을 되돌린다", () => {
  assert.deepEqual(run("q 0 0 5 5 re W n Q").current().clip, { kind: "none" });
});

test("기운 CTM 의 re 클립은 복잡, 90° 돌린 CTM 은 상자", () => {
  assert.deepEqual(run("0 0 10 10 re W n", [0.7, 0.7, -0.7, 0.7, 0, 0]).current().clip, { kind: "complex" });
  // (x,y) → (−y + 100, x): (0,0)~(10,20) 의 상은 x 80~100, y 0~10
  assert.deepEqual(run("0 0 10 20 re W n", [0, 1, -1, 0, 100, 0]).current().clip, { kind: "rect", box: [80, 0, 100, 10] });
});

test("CTM 을 모르면 re 클립은 복잡", () => {
  const t = new ClipTracker(noGs);
  for (const op of iterateContentOps(bytes("0 0 10 10 re W n"))) t.op(op.op, op.operands, null);
  assert.deepEqual(t.current().clip, { kind: "complex" });
});

test("W 없이 칠한 경로는 클립을 바꾸지 않는다", () => {
  assert.deepEqual(run("0 0 m 10 10 l S 0 0 5 5 re f").current().clip, { kind: "none" });
});

test("글자 클립(Tr 4~7)은 ET 에서 복잡, 보이는 모드는 그대로", () => {
  const t = new ClipTracker(noGs);
  let inside: unknown = null;
  for (const op of iterateContentOps(bytes("BT 7 Tr (a) Tj ET"))) {
    if (op.op === "ET") inside = t.current().clip;
    t.op(op.op, op.operands, ID);
  }
  assert.deepEqual(inside, { kind: "none" });
  assert.deepEqual(t.current().clip, { kind: "complex" });
  assert.deepEqual(run("BT 3 Tr (a) Tj ET").current().clip, { kind: "none" });
  // BT 앞에서 정한 클립 모드도 그 글자 덩이에 걸린다
  assert.deepEqual(run("5 Tr BT (a) Tj ET").current().clip, { kind: "complex" });
});

test("소프트 마스크: /SMask 사전이면 켬, /None 이면 끔, 없으면 그대로", () => {
  const gs: GsLookup = (name) => (name === "On" ? "on" : name === "Off" ? "off" : "keep");
  assert.equal(run("/On gs", ID, gs).current().softMask, true);
  assert.equal(run("/On gs /Off gs", ID, gs).current().softMask, false);
  assert.equal(run("/On gs /Plain gs", ID, gs).current().softMask, true);
  assert.equal(run("q /On gs Q", ID, gs).current().softMask, false);
  // 이름이 아닌 피연산자는 어느 사전인지 모른다 — 켠 것으로(안전 쪽)
  assert.equal(run("1 gs", ID, gs).current().softMask, true);
});

test("q 중첩이 상한을 넘으면 ClipDepthError", () => {
  assert.throws(() => run("q ".repeat(Q_DEPTH_LIMIT + 1)), ClipDepthError);
  assert.doesNotThrow(() => run("q ".repeat(Q_DEPTH_LIMIT)));
});

test("쪽 수준의 남는 Q 는 무시한다", () => {
  assert.deepEqual(run("Q 0 0 5 5 re W n").current().clip, { kind: "rect", box: [0, 0, 5, 5] });
});
