// 과제 11: 끌어 옮기기·키보드로 옮기기의 순수 계산(drag-plan.ts)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AUTO_SCROLL_BOOST_DELAY_MS,
  AUTO_SCROLL_BOOST_MAX,
  AUTO_SCROLL_BOOST_RAMP_MS,
  AUTO_SCROLL_EDGE_PX,
  AUTO_SCROLL_MAX_FRAME_MS,
  AUTO_SCROLL_MAX_SPEED,
  DRAG_START_PX,
  autoScrollAdvance,
  autoScrollSpeed,
  draggedPages,
  dropSlot,
  isNoopDrop,
  keyMoveBefore,
  movedOrder,
  passedDragStart,
  slotBefore,
  slotLineY,
  stackSpans,
  type Span,
} from "./drag-plan.ts";
import type { Selection } from "./selection.ts";
import { createDocState } from "./doc-state.ts";
import { movePages } from "./page-ops.ts";

const O = ["p0", "p1", "p2", "p3", "p4"];
const spans: Span[] = O.map((_, i) => ({ top: 100 * i, height: 100 }));
const sel = (...ids: string[]): Selection => ({ ids: new Set(ids), anchor: ids[0] ?? null });

test("상수는 brief 값", () => {
  assert.equal(DRAG_START_PX, 4);
  assert.equal(AUTO_SCROLL_EDGE_PX, 48);
  // 과제 11 검토 Minor 4(조정자 결정): 프레임당이 아니라 시간 기준 — 60Hz 의 24px/프레임 = 1,440px/초.
  // 머물면 최대 6배(과제 13 검토 — Ruling(자동 스크롤): 3배로는 777쪽 끝까지 46초), 0.6초 뒤부터 5초에 걸쳐
  assert.equal(AUTO_SCROLL_MAX_SPEED, 24 * 60);
  assert.equal(AUTO_SCROLL_BOOST_MAX, 6);
  assert.equal(AUTO_SCROLL_BOOST_DELAY_MS, 600);
  assert.equal(AUTO_SCROLL_BOOST_RAMP_MS, 5000);
});

test("draggedPages: 누른 쪽이 선택 안이면 선택 전부(문서 순서), 아니면 누른 쪽 하나", () => {
  assert.deepEqual(draggedPages(sel("p3", "p1"), O, "p3"), ["p1", "p3"]);
  assert.deepEqual(draggedPages(sel("p1", "p3"), O, "p0"), ["p0"]);
  assert.deepEqual(draggedPages(sel(), O, "p2"), ["p2"]);
  assert.deepEqual(draggedPages(sel("p1", "gone"), O, "p1"), ["p1"], "순서에 없는 선택은 뺀다");
});

test("dropSlot: 항목 가운데보다 위면 그 앞 틈", () => {
  assert.equal(dropSlot(spans, -5), 0);
  assert.equal(dropSlot(spans, 49), 0);
  assert.equal(dropSlot(spans, 50), 1);
  assert.equal(dropSlot(spans, 249), 2);
  assert.equal(dropSlot(spans, 9999), 5);
  assert.equal(dropSlot([], 10), 0);
});

test("dropSlot: 높이가 다른 항목·간격이 있어도 선형 탐색과 같다(무작위 3,000개)", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const heights = Array.from({ length: 3000 }, () => 60 + Math.floor(rnd() * 200));
  const s = stackSpans(heights, 8, 12);
  const linear = (y: number) => {
    const i = s.findIndex((x) => y < x.top + x.height / 2);
    return i < 0 ? s.length : i;
  };
  const end = s[s.length - 1]!.top + s[s.length - 1]!.height + 20;
  for (let k = 0; k < 2000; k++) {
    const y = -20 + rnd() * (end + 20);
    assert.equal(dropSlot(s, y), linear(y), `y=${y}`);
  }
});

test("stackSpans: 시작 위치 + 높이 + 간격으로 쌓는다", () => {
  assert.deepEqual(stackSpans([10, 20, 30], 5, 3), [
    { top: 3, height: 10 },
    { top: 18, height: 20 },
    { top: 43, height: 30 },
  ]);
  assert.deepEqual(stackSpans([], 5, 3), []);
});

test("slotLineY: 틈의 가운데(맨 앞·맨 뒤는 간격의 절반 바깥)", () => {
  const s = stackSpans([100, 100, 100], 10, 20); // top 20, 130, 240
  assert.equal(slotLineY(s, 0, 10), 15);
  assert.equal(slotLineY(s, 1, 10), 125);
  assert.equal(slotLineY(s, 2, 10), 235);
  assert.equal(slotLineY(s, 3, 10), 345);
  assert.equal(slotLineY([], 0, 10), 0);
});

test("slotBefore: 틈 → movePages 의 before(맨 뒤는 null)", () => {
  assert.equal(slotBefore(O, 0), "p0");
  assert.equal(slotBefore(O, 5), null);
  assert.equal(slotBefore(O, 2), "p2");
  assert.equal(slotBefore(O, 99), null);
});

test("isNoopDrop: 순서가 그대로인 놓기", () => {
  assert.equal(isNoopDrop(O, ["p1"], 1), true);
  assert.equal(isNoopDrop(O, ["p1"], 2), true);
  assert.equal(isNoopDrop(O, ["p1"], 3), false);
  for (const slot of [1, 2, 3]) assert.equal(isNoopDrop(O, ["p1", "p2"], slot), true, `slot ${slot}`);
  assert.equal(isNoopDrop(O, ["p1", "p3"], 2), false, "떨어진 쪽은 모인다");
  assert.equal(isNoopDrop(O, ["p0"], 0), true);
  assert.equal(isNoopDrop(O, ["p4"], 5), true);
  assert.equal(isNoopDrop(O, ["p0"], 5), false);
  assert.equal(isNoopDrop(O, [], 3), true);
});

test("movedOrder: movePages 와 같은 규칙(기준 쪽이 묶음 안이면 묶음 밖 다음 쪽)", () => {
  assert.deepEqual(movedOrder(O, ["p1", "p3"], "p2"), ["p0", "p1", "p3", "p2", "p4"]);
  assert.deepEqual(movedOrder(O, ["p1", "p3"], "p1"), ["p0", "p1", "p3", "p2", "p4"]);
  assert.deepEqual(movedOrder(O, ["p0"], null), ["p1", "p2", "p3", "p4", "p0"]);
  assert.deepEqual(movedOrder(O, ["p3", "p1"], "p0"), ["p1", "p3", "p0", "p2", "p4"], "옮기는 쪽은 문서 순서로");
});

test("autoScrollSpeed: 가운데 0, 위 끝 음수, 아래 끝 양수, 밖은 기본 최고 속도(머문 시간 0)", () => {
  assert.equal(autoScrollSpeed(100, 0, 600, 0), 0);
  assert.ok(autoScrollSpeed(10, 0, 600, 0) < 0);
  assert.ok(autoScrollSpeed(590, 0, 600, 0) > 0);
  assert.equal(autoScrollSpeed(-50, 0, 600, 0), -AUTO_SCROLL_MAX_SPEED);
  assert.equal(autoScrollSpeed(700, 0, 600, 0), AUTO_SCROLL_MAX_SPEED);
  assert.equal(autoScrollSpeed(AUTO_SCROLL_EDGE_PX, 0, 600, 0), 0, "끝 띠의 경계는 움직이지 않는다");
});

test("autoScrollSpeed: 끝에 가까울수록 빠르거나 같다(단조), 머문 시간 0 이면 기본 최고 속도를 넘지 않는다", () => {
  let prevTop = 0;
  let prevBottom = 0;
  for (let d = AUTO_SCROLL_EDGE_PX + 10; d >= -100; d -= 0.5) {
    const top = Math.abs(autoScrollSpeed(100 + d, 100, 700, 0));
    const bottom = Math.abs(autoScrollSpeed(700 - d, 100, 700, 0));
    assert.ok(top >= prevTop && bottom >= prevBottom, `d=${d}`);
    assert.ok(top <= AUTO_SCROLL_MAX_SPEED && bottom <= AUTO_SCROLL_MAX_SPEED);
    prevTop = top;
    prevBottom = bottom;
  }
});

test("autoScrollSpeed: 끝 띠에 계속 머물면 빨라진다 — 늦춤 전에는 그대로, 그 뒤 단조 증가, 최대 6배에서 멈춤", () => {
  const at = (ms: number) => autoScrollSpeed(700, 0, 600, ms);
  assert.equal(at(AUTO_SCROLL_BOOST_DELAY_MS), AUTO_SCROLL_MAX_SPEED);
  let prev = 0;
  for (let ms = 0; ms <= AUTO_SCROLL_BOOST_DELAY_MS + AUTO_SCROLL_BOOST_RAMP_MS + 2000; ms += 50) {
    assert.ok(at(ms) >= prev, `${ms}ms`);
    prev = at(ms);
  }
  assert.equal(at(AUTO_SCROLL_BOOST_DELAY_MS + AUTO_SCROLL_BOOST_RAMP_MS), AUTO_SCROLL_MAX_SPEED * AUTO_SCROLL_BOOST_MAX);
  assert.equal(at(1e9), AUTO_SCROLL_MAX_SPEED * AUTO_SCROLL_BOOST_MAX);
  assert.equal(autoScrollSpeed(-10, 0, 600, 1e9), -AUTO_SCROLL_MAX_SPEED * AUTO_SCROLL_BOOST_MAX, "위로도 같게");
  assert.equal(autoScrollSpeed(300, 0, 600, 1e9), 0, "가운데는 머문 시간과 상관없이 0");
});

test("autoScrollSpeed: 가속은 점증 — 첫 1초는 다루기 쉬운 빠르기(1.5배 이하), 2.6초에 3배(옛 상한과 같은 때), 5.6초에 6배", () => {
  const at = (ms: number) => autoScrollSpeed(700, 0, 600, ms) / AUTO_SCROLL_MAX_SPEED;
  assert.equal(at(0), 1);
  assert.ok(at(1000) <= 1.5, `${at(1000)}`);
  assert.ok(Math.abs(at(2600) - 3) < 1e-9, `${at(2600)}`);
  assert.ok(Math.abs(at(5600) - 6) < 1e-9, `${at(5600)}`);
});

test("autoScrollSpeed: 낮은 패널(끝 띠가 겹침)은 가까운 끝 쪽으로, 높이 0 도 NaN 없이", () => {
  assert.ok(autoScrollSpeed(10, 0, 60, 0) < 0);
  assert.ok(autoScrollSpeed(50, 0, 60, 0) > 0);
  assert.ok(Number.isFinite(autoScrollSpeed(0, 0, 0, 0)));
  assert.equal(autoScrollSpeed(Number.NaN, 0, 600, 0), 0);
});

test("autoScrollAdvance: 실제 경과 시간으로 적분 — 주사율과 상관없이 1초에 같은 거리, 남은 소수는 다음 프레임으로", () => {
  for (const hz of [30, 60, 120, 144, 240]) {
    let carry = 0;
    let total = 0;
    for (let i = 0; i < hz; i++) {
      const r = autoScrollAdvance(AUTO_SCROLL_MAX_SPEED, 1000 / hz, carry);
      assert.ok(Number.isInteger(r.px));
      carry = r.carry;
      total += r.px;
    }
    assert.ok(Math.abs(total - AUTO_SCROLL_MAX_SPEED) <= 1, `${hz}Hz: ${total}`);
  }
  // 아주 느린 속도도 쌓여서 움직인다(한 프레임 0.3px)
  let carry = 0;
  let total = 0;
  for (let i = 0; i < 60; i++) {
    const r = autoScrollAdvance(-20, 1000 / 60, carry);
    carry = r.carry;
    total += r.px;
  }
  assert.ok(total <= -19 && total >= -20, `${total}`);
});

test("autoScrollAdvance: 프레임 사이가 아주 길어도(탭이 가려졌다 돌아옴) 한 번에 AUTO_SCROLL_MAX_FRAME_MS 만큼만, 음수 경과는 0", () => {
  assert.equal(autoScrollAdvance(1000, 5000, 0).px, Math.trunc((1000 * AUTO_SCROLL_MAX_FRAME_MS) / 1000));
  assert.deepEqual(autoScrollAdvance(1000, -5, 0), { px: 0, carry: 0 });
  assert.deepEqual(autoScrollAdvance(0, 16, 0.5), { px: 0, carry: 0 }, "멈추면 남은 소수도 버린다");
});

test("passedDragStart: DRAG_START_PX 를 넘게 움직여야 끌기", () => {
  assert.equal(passedDragStart(0, 0, 3, 0), false);
  assert.equal(passedDragStart(0, 0, 4, 0), false);
  assert.equal(passedDragStart(0, 0, 3, 3), true);
  assert.equal(passedDragStart(10, 10, 10, 5), true);
});

test("keyMoveBefore: brief 사례", () => {
  assert.equal(keyMoveBefore(O, ["p2"], "up"), "p1");
  assert.equal(keyMoveBefore(O, ["p0"], "up"), "p1");
  assert.equal(keyMoveBefore(O, ["p2"], "down"), "p4");
  assert.equal(keyMoveBefore(O, ["p3"], "down"), null);
  assert.equal(keyMoveBefore(O, ["p1", "p3"], "up"), "p0");
  assert.equal(keyMoveBefore(O, ["p1", "p3"], "down"), null);
  assert.equal(keyMoveBefore(O, ["p2", "p4"], "start"), "p0");
  assert.equal(keyMoveBefore(O, ["p0", "p2"], "start"), "p1");
  assert.equal(keyMoveBefore(O, ["p1"], "end"), null);
  assert.equal(keyMoveBefore(O, [], "up"), undefined);
  assert.equal(keyMoveBefore(O, O, "up"), undefined);
  // 모든 쪽이 대상이면 어느 방향도 옮길 수 없다
  assert.equal(keyMoveBefore(O, O, "down"), undefined);
  assert.equal(keyMoveBefore(O, O, "start"), undefined);
  assert.equal(keyMoveBefore(O, O, "end"), undefined);
  assert.equal(keyMoveBefore(O, [], "end"), undefined);
});

test("movedOrder 는 movePages 와 같은 결과(규칙이 하나): 모든 대상 조합 × 모든 before", () => {
  const state = createDocState({ id: "p", name: "p.pdf", byteLength: 1, pageCount: 5 });
  const ids = state.order;
  for (let mask = 1; mask < 1 << ids.length; mask++) {
    const moving = ids.filter((_, i) => mask & (1 << i));
    for (const before of [...ids, null]) {
      assert.deepEqual([...movedOrder(ids, moving, before)], [...movePages(state, moving, before).order], `${moving} → ${before}`);
    }
  }
});

test("keyMoveBefore: 결과 순서(movedOrder)로 본 묶음 이동", () => {
  const after = (ids: string[], m: "up" | "down" | "start" | "end") => movedOrder(O, ids, keyMoveBefore(O, ids, m) as string | null);
  assert.deepEqual(after(["p1", "p3"], "up"), ["p1", "p3", "p0", "p2", "p4"]);
  assert.deepEqual(after(["p1", "p3"], "down"), ["p0", "p2", "p4", "p1", "p3"]);
  assert.deepEqual(after(["p0", "p2"], "down"), ["p1", "p3", "p0", "p2", "p4"]);
  assert.deepEqual(after(["p4"], "down"), O, "맨 뒤에서 아래는 그대로");
  assert.deepEqual(after(["p3"], "start"), ["p3", "p0", "p1", "p2", "p4"]);
  assert.deepEqual(after(["p0"], "end"), ["p1", "p2", "p3", "p4", "p0"]);
  assert.equal(keyMoveBefore(O, ["없는쪽"], "up"), undefined, "순서에 없는 대상은 뺀다");
});
