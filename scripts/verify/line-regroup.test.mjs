// 지움 뒤 다시 묶임(judgeRegroup)의 허용 꼴과 실패 꼴(과제 15 수정 2)
import { test } from "node:test";
import assert from "node:assert/strict";
import { judgeRegroup } from "./line-regroup.mjs";

const L = (line, text, print = `p${line}`) => ({ line, text, print });
const pen = (s) => [...s].map((text, i) => ({ text, x: 10 * i, y: 0 }));
// 화면: 줄 0 "가나", 줄 1 "**"(통째로 지움), 줄 2 "다라", 줄 3 "마"
const before = [L(0, "가나"), L(1, ""), L(2, "다라"), L(3, "마")];
const edited = new Map([[1, ""]]);
const merged = [L(0, "가나 다라", "pX"), L(1, "마", "p3")];
const base = { before, saved: merged, edited, pixels: 0, screenPen: pen("가나다라마"), savedPen: pen("가나다라마") };

test("다시 묶임: 지운 줄의 앞·뒤 이웃이 한 줄로 합쳐지고 나머지는 같으면 허용", () => {
  assert.deepEqual(judgeRegroup(base), { ok: true, regrouped: 1, reason: null });
});

test("다시 묶임: 지운 줄과 맞닿지 않은 이웃이 합쳐지면 실패", () => {
  const r = judgeRegroup({ ...base, saved: [L(0, "가나"), L(1, "다라마", "pY")] });
  assert.equal(r.ok, false);
  assert.match(r.reason, /이웃이 아닌데/u);
});

test("다시 묶임: 합쳐진 줄에서 글자 하나가 빠지면 실패", () => {
  assert.equal(judgeRegroup({ ...base, saved: [L(0, "가나 다", "pX"), L(1, "마", "p3")] }).ok, false);
  assert.equal(judgeRegroup({ ...base, savedPen: pen("가나다마") }).ok, false);
});

test("다시 묶임: 화소 차·원점 차가 있으면 실패", () => {
  assert.match(judgeRegroup({ ...base, pixels: 3 }).reason, /화소/u);
  const moved = pen("가나다라마").map((g, i) => (i === 2 ? { ...g, x: g.x + 0.01 } : g));
  assert.equal(judgeRegroup({ ...base, savedPen: moved }).ok, false);
});

test("다시 묶임: 그 밖의 줄 지문이 달라지면 실패, 통째로 지운 줄이 없으면 실패", () => {
  assert.equal(judgeRegroup({ ...base, saved: [L(0, "가나 다라", "pX"), L(1, "마", "pZ")] }).ok, false);
  assert.equal(judgeRegroup({ ...base, edited: new Map([[1, "x"]]) }).ok, false);
});

test("다시 묶임: 화면 줄이 저장본에서 빠지면 실패", () => {
  assert.match(judgeRegroup({ ...base, saved: [L(0, "가나 다라", "pX")] }).reason, /저장본에 없음/u);
});

test("다시 묶임: 합쳐진 줄의 글이 읽는 차례와 다르면(다라가나) 실패 — 순서를 고정한다(과제 15 재검토 Minor 1 — 과제 16)", () => {
  assert.equal(judgeRegroup({ ...base, saved: [L(0, "다라 가나", "pX"), L(1, "마", "p3")] }).ok, false);
});
