import { test } from "node:test";
import assert from "node:assert/strict";
import { planRenders, renderKey, sameRotation, type SlotState } from "./render-plan.ts";

const K = renderKey(1.333, 2, 0, "");
const slots = (entries: [string, SlotState][]) => new Map(entries);
const all = (key: string) => () => key;

test("renderKey: 배율·출력 배율·회전이 같으면 같은 키, 형식은 scale@dpr@rotation", () => {
  assert.equal(renderKey(1.5, 2, 90, ""), "1.5@2@90@");
  assert.equal(renderKey(1.333, 2, 0, ""), renderKey(1.333, 2, 0, ""));
  assert.notEqual(renderKey(1.333, 2, 0, ""), renderKey(1.333, 1, 0, ""));
  assert.notEqual(renderKey(1.333, 2, 0, ""), renderKey(2, 2, 0, ""));
  assert.notEqual(renderKey(1.5, 2, 0, ""), renderKey(1.5, 2, 90, ""), "회전만 다르면 다른 키");
});

test("sameRotation: 두 키의 회전만 견준다", () => {
  assert.equal(sameRotation(renderKey(1, 1, 90, ""), renderKey(2, 3, 90, "")), true);
  assert.equal(sameRotation(renderKey(1, 1, 90, ""), renderKey(1, 1, 180, "")), false);
});

test("처음: 보이는 쪽을 먼저, 그다음 앞뒤 쪽을 그린다", () => {
  const p = planRenders(["a", "b", "c", "d"], ["b", "c"], slots([]), all(K));
  assert.deepEqual(p.start, ["b", "c", "a", "d"]);
  assert.deepEqual(p.cancel, []);
  assert.deepEqual(p.release, []);
});

test("같은 쪽·같은 키는 두 번 그리지 않는다(그리는 중·그린 뒤·실패한 뒤)", () => {
  const s = slots([
    ["a", { kind: "rendering", key: K }],
    ["b", { kind: "done", key: K }],
    ["c", { kind: "failed", key: K }],
  ]);
  const p = planRenders(["a", "b", "c"], ["a", "b", "c"], s, all(K));
  assert.deepEqual(p, { start: [], cancel: [], release: [] });
});

test("순서만 바뀐 요청: 이미 그린 쪽은 다시 그리지 않는다", () => {
  const s = slots([
    ["x", { kind: "done", key: K }],
    ["y", { kind: "done", key: K }],
  ]);
  assert.deepEqual(planRenders(["y", "x"], ["y", "x"], s, all(K)), { start: [], cancel: [], release: [] });
});

test("범위 밖으로 나간 쪽: 그리는 중이면 취소하고, 모두 놓는다", () => {
  const s = slots([
    ["p0", { kind: "rendering", key: K }],
    ["p1", { kind: "done", key: K }],
    ["p2", { kind: "failed", key: K }],
    ["p5", { kind: "done", key: K }],
  ]);
  const p = planRenders(["p5", "p6"], ["p5"], s, all(K));
  assert.deepEqual(p.cancel, ["p0"]);
  assert.deepEqual(p.release, ["p0", "p1", "p2"]);
  assert.deepEqual(p.start, ["p6"]);
});

test("배율이 바뀌면 그리는 중인 것은 취소하고 다시, 그린 것은 놓지 않고 새로 그린다", () => {
  const s = slots([
    ["a", { kind: "rendering", key: K }],
    ["b", { kind: "done", key: K }],
    ["c", { kind: "failed", key: K }],
  ]);
  const p = planRenders(["a", "b", "c"], ["a", "b", "c"], s, all(renderKey(2, 2, 0, "")));
  assert.deepEqual(p.cancel, ["a"]);
  assert.deepEqual(p.release, []);
  assert.deepEqual(p.start, ["a", "b", "c"]);
});

test("회전이 바뀐 쪽: 옛 그림을 바로 놓고(늘려 보이지 않는다) 다시 그린다. 다른 쪽은 그대로", () => {
  const s = slots([
    ["x", { kind: "done", key: K }],
    ["y", { kind: "done", key: K }],
    ["z", { kind: "rendering", key: K }],
  ]);
  const turned = renderKey(1.333, 2, 90, "");
  const keyOf = (id: string) => (id === "y" ? K : turned);
  const p = planRenders(["x", "y", "z"], ["x", "y", "z"], s, keyOf);
  assert.deepEqual(p.cancel, ["z"]);
  assert.deepEqual(p.release, ["x", "z"]);
  assert.deepEqual(p.start, ["x", "z"]);
});

test("그릴 것이 없으면(빈 문서·보이는 쪽 없음) 모두 놓는다", () => {
  const s = slots([["c", { kind: "rendering", key: K }]]);
  assert.deepEqual(planRenders([], [], s, all(K)), { start: [], cancel: ["c"], release: ["c"] });
});

// 3단계 과제 9: 그림 키에 내용 판
test("renderKey: 네 번째 칸은 내용 판(scale@dpr@rotation@content)", () => {
  assert.equal(renderKey(1, 2, 90, "a.b"), "1@2@90@a.b");
  assert.notEqual(renderKey(1, 2, 90, "a"), renderKey(1, 2, 90, "b"), "내용 판만 달라도 다른 키");
});

test("sameRotation: 세 번째 칸(회전)만 견준다 — 내용 판·배율이 달라도 회전이 같으면 참", () => {
  assert.equal(sameRotation("1@2@90@a", "2@2@90@b"), true);
  assert.equal(sameRotation("1@2@90@a", "1@2@180@a"), false);
  assert.equal(sameRotation("1@2@90@", "1@2@90@a.b"), true);
});

test("planRenders: 내용 판만 바뀐 쪽은 놓지 않고(옛 그림을 보이며) 새로 그린다", () => {
  const s = slots([["x", { kind: "done", key: renderKey(1, 2, 0, "1") }]]);
  const p = planRenders(["x"], ["x"], s, () => renderKey(1, 2, 0, "1.2"));
  assert.deepEqual(p.release, []);
  assert.deepEqual(p.start, ["x"]);
  const r = planRenders(["x"], ["x"], s, () => renderKey(1, 2, 90, "1.2"));
  assert.deepEqual(r.release, ["x"], "회전이 바뀌면 그대로 놓는다");
});
