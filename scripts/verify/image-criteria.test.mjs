// 5단계 A 과제 12: verify:images 의 기준 함수(image-criteria.mjs)와 고르기(image-pick.mjs)를 만든 값으로 본다 — 경계(0.1pt·0.5%·차이 1화소)와 결정성.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkCorners, checkFit, checkGlyphs, checkHash, checkPixels, combine, extentOf, stats } from "./image-criteria.mjs";
import { pickDraws } from "./image-pick.mjs";

const quad = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
const nudge = (q, dx) => q.map((p, i) => (i === 2 ? { x: p.x + dx, y: p.y } : p));

test("꼭짓점: 0.1pt 안이면 PASS, 넘으면 FAIL(행렬 기대와 손잡이 상자 둘 다)", () => {
  const want = quad(10, 10, 50, 30);
  assert.equal(checkCorners(nudge(want, 0.099), want, null).status, "PASS");
  assert.equal(checkCorners(nudge(want, 0.101), want, null).status, "FAIL");
  // 손잡이 상자는 차례와 무관하게 같은 네 점이면 된다
  const frame = [want[2], want[0], want[3], want[1]];
  assert.equal(checkCorners(want, want, frame).status, "PASS");
  assert.equal(checkCorners(want, want, nudge(frame, 0.2)).status, "FAIL");
});

test("갈기 맞춤: 비율 오차 0.5% 경계, 상자 안, 가운데, 화면에서 바로 섬", () => {
  const box = quad(0, 0, 200, 100);
  const fitted = (r) => quad(100 - 50 * r, 0, 100 + 50 * r, 100); // 높이 100 에 맞춘 너비 100r
  assert.equal(checkFit(fitted(1.5), box, 1.5 * 1.0049, null).status, "PASS");
  assert.equal(checkFit(fitted(1.5), box, 1.5 * 1.0051, null).status, "FAIL");
  assert.equal(checkFit(quad(-1, 0, 149, 100), box, 1.5, null).status, "FAIL"); // 상자 밖 + 가운데 아님
  assert.equal(checkFit(quad(25.5, 0, 175.5, 100), box, 1.5, null).status, "FAIL"); // 가운데에서 0.5pt
  // 화면 사각형: 그림 왼쪽 위(차례 3)가 화면 왼쪽 위여야 한다(화면 y 는 아래로)
  const screenUp = [{ x: 0, y: 10 }, { x: 15, y: 10 }, { x: 15, y: 0 }, { x: 0, y: 0 }];
  const screenDown = [{ x: 15, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 10 }, { x: 15, y: 10 }];
  assert.equal(checkFit(fitted(1.5), box, 1.5, screenUp).status, "PASS");
  assert.equal(checkFit(fitted(1.5), box, 1.5, screenDown).status, "FAIL");
});

test("화소: 두 그리개 모두 0 이면 PASS, 한 화소라도 다르거나 못 그리면 FAIL", () => {
  assert.equal(checkPixels({ count: 0 }, { count: 0 }).status, "PASS");
  assert.equal(checkPixels({ count: 1 }, { count: 0 }).status, "FAIL");
  assert.equal(checkPixels({ count: 0 }, { count: 1 }).status, "FAIL");
  assert.equal(checkPixels({ count: 0 }, null).status, "FAIL");
});

test("글자 원점: 같으면 PASS, 하나라도 움직이거나 수가 다르면 FAIL, 읽지 못하면 SKIP", () => {
  const a = [{ x: 1, y: 2 }, { x: 3, y: 4 }];
  assert.equal(checkGlyphs(a, a.map((g) => ({ ...g }))).status, "PASS");
  assert.equal(checkGlyphs(a, [a[0], { x: 3.001, y: 4 }]).status, "FAIL");
  assert.equal(checkGlyphs(a, [a[0]]).status, "FAIL");
  assert.equal(checkGlyphs(null, a).status, "SKIP");
});

test("해시(수로 판정): 양성 대조 수가 0 이면 INVALID, 그 그리기뿐이면 지운 수만큼 줄고 dataKept 0, 다른 곳에서도 그리면 줄지 않고 dataKept ≥ 1·알림", () => {
  const h = (before, after, expectGone, dataKept, shared) => checkHash({ before, after, removed: 1, expectGone, dataKept, shared }).status;
  assert.equal(h(0, 0, true, 0, false), "INVALID");
  // 해시가 하나뿐인 그림을 지움: 1 → 0
  assert.equal(h(1, 0, true, 0, false), "PASS");
  // 같은 바이트의 다른 그림 객체가 있음(ecma·icbc): 12 → 11 이면 PASS, 그대로면 자료가 남은 것
  assert.equal(h(12, 11, true, 0, false), "PASS");
  assert.equal(h(2, 2, true, 0, false), "FAIL");
  // 지운 것보다 더 줄면 다른 것이 빠졌다
  assert.equal(h(12, 10, true, 0, false), "FAIL");
  // 줄었어도 dataKept 가 있거나 판정이 알렸으면 FAIL
  assert.equal(h(1, 0, true, 1, false), "FAIL");
  assert.equal(h(1, 0, true, 0, true), "FAIL");
  // 다른 곳에서도 그림: 수가 그대로·dataKept ≥ 1·알림이면 PASS
  assert.equal(h(1, 1, false, 1, true), "PASS");
  assert.equal(h(1, 1, false, 0, true), "FAIL");
  assert.equal(h(1, 0, false, 1, true), "FAIL");
  assert.equal(h(1, 1, false, 1, false), "FAIL");
});

test("행 합치기: FAIL > INVALID > PASS > SKIP, 빈 목록은 SKIP", () => {
  const v = (status) => ({ status, reason: status });
  assert.equal(combine([v("PASS"), v("SKIP")]).status, "PASS");
  assert.equal(combine([v("PASS"), v("INVALID")]).status, "INVALID");
  assert.equal(combine([v("INVALID"), v("FAIL")]).status, "FAIL");
  assert.equal(combine([v("SKIP")]).status, "SKIP");
  assert.equal(combine([]).status, "SKIP");
});

test("상자 합과 여유, 통계(중앙값·최대)", () => {
  assert.deepEqual(extentOf([quad(10, 10, 20, 20), quad(15, 5, 30, 18)], 2), [8, 3, 32, 22]);
  assert.deepEqual(stats([5, 1, 3]), { n: 3, median: 3, max: 5 });
  assert.deepEqual(stats([4, 1, 3, 2]), { n: 4, median: 2.5, max: 4 });
  assert.deepEqual(stats([]), { n: 0, median: null, max: null });
});

const draw = (draw, transform, ref, extra = {}) => ({ draw, ctm: [10, 0, 0, 10, draw * 20, 0], ref, abilities: { transform, remove: true, replace: true }, ...extra });

test("고르기: 쪽 차례로 갈래마다 첫 그리기, 한 그리기는 한 번, 퇴화는 빼고, 같은 입력에 같은 결과", () => {
  const pages = [
    { index: 0, draws: [draw(0, "free", "1 0", { ctm: [0, 0, 0, 0, 0, 0] }), draw(1, "free", "2 0"), draw(2, "inside-clip", "3 0")] },
    { index: 1, draws: [draw(0, "free", "9 0"), draw(1, "move-only", "4 0", { abilities: { transform: "move-only", remove: true, replace: false } }), draw(2, "free", "8 0"), draw(3, "free", "9 0")] },
  ];
  const usage = new Map([["1 0", 1], ["2 0", 1], ["3 0", 2], ["4 0", 1], ["8 0", 1], ["9 0", 2]]);
  const picks = pickDraws(pages, usage);
  assert.deepEqual(picks.map((p) => `${p.kind}@${p.index}:${p.draw}`), ["free@0:1", "inside-clip@0:2", "move-only@1:1", "replace@1:0", "remove-only@1:2", "remove-shared@1:3"]);
  assert.deepEqual(pickDraws(pages, usage), picks);
  // 없는 갈래는 건너뛴다(그 그리기뿐인 그림이 없으면 remove-only 없음)
  const none = pickDraws([{ index: 0, draws: [draw(0, "none", "9 0", { abilities: { transform: "none", remove: true, replace: false } })] }], usage);
  assert.deepEqual(none.map((p) => p.kind), ["remove-shared"]);
});
