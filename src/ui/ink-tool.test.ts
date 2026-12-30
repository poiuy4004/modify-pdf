import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry, Point } from "../core/coords.ts";
import type { InkObject, PageObject } from "../core/objects.ts";
import { INK_MAX_POINTS } from "../core/shape-draw.ts";
import { createDraftStore } from "./draft-store.ts";
import { INK_TOO_LONG_TEXT, inkTool } from "./ink-tool.ts";
import type { GestureCtx } from "./object-gesture.ts";
import { resetToolDefaults } from "./tool-defaults.ts";

function setup(geometry: PageGeometry = { box: [0, 0, 600, 800], rotation: 0, userUnit: 1 }) {
  resetToolDefaults();
  const added: PageObject[] = [];
  const reports: string[] = [];
  const draft = createDraftStore();
  const host = {
    draft,
    report: (t: string) => void reports.push(t),
    objects: { add: (_p: string, o: PageObject) => (added.push(o), `obj-${added.length}`), select: () => {}, blockReason: () => null },
  };
  const ctx = { page: "p", geometry, host } as unknown as GestureCtx;
  return { ctx, added, reports, draft };
}

/** 처음 누른 점을 포함해 n 점짜리 지그재그(줄이기로 사라지지 않게) */
function zigzag(n: number): Point[] {
  return Array.from({ length: n }, (_, i) => ({ x: 10 + (i % 500), y: 10 + (i % 2) * 30 + Math.floor(i / 500) }));
}

function drag(t: ReturnType<typeof setup>, pts: readonly Point[], chunk = 997) {
  const s = inkTool.begin(t.ctx, "draw", pts[0]!, false);
  for (let i = 1; i < pts.length; i += chunk) {
    const part = pts.slice(i, i + chunk);
    s.move(part, false, true, part);
  }
  return s;
}

test("그리기: 상한 점 수(INK_MAX_POINTS)까지는 알림 없이 한 개체", () => {
  const t = setup();
  drag(t, zigzag(INK_MAX_POINTS)).finish(false, true);
  assert.equal(t.added.length, 1);
  assert.deepEqual(t.reports, []);
});

test("그리기: 상한을 넘는 획은 놓을 때 개체 하나(꼬리 개체 없음), 넘은 순간 한 번 알린다(과제 13 검토 I2)", () => {
  const t = setup();
  const s = drag(t, zigzag(INK_MAX_POINTS + 1));
  assert.equal(t.added.length, 0, "놓기 전에는 넣지 않는다(이력 한 칸)");
  assert.deepEqual(t.reports, [INK_TOO_LONG_TEXT]);
  const shown = t.draft.get("p");
  s.move([{ x: 590, y: 790 }], false, true, [{ x: 590, y: 790 }]);
  assert.equal(t.draft.get("p"), shown, "상한 뒤 점은 받지 않는다(그리는 중 = 놓은 뒤)");
  s.finish(false, true);
  assert.equal(t.added.length, 1);
  assert.deepEqual(t.added[0], shown);
  assert.deepEqual(t.reports, [INK_TOO_LONG_TEXT], "알림은 한 번");
});

test("그리기: 아주 긴 획(4만 점)도 개체 하나·알림 한 번", () => {
  const t = setup();
  drag(t, zigzag(INK_MAX_POINTS * 2)).finish(false, true);
  assert.equal(t.added.length, 1);
  assert.equal(t.reports.length, 1);
});

test("그리기: 돌린 쪽에서는 상자 각이 uprightAngle(R) — 화면에서 똑바르다(A10)", () => {
  for (const [rotation, angle] of [[0, 0], [90, 270], [180, 180], [270, 90]] as const) {
    const t = setup({ box: [0, 0, 600, 800], rotation, userUnit: 1 });
    drag(t, [{ x: 100, y: 100 }, { x: 160, y: 100 }, { x: 160, y: 300 }]).finish(false, true);
    assert.equal((t.added[0] as InkObject).frame.angle, angle, `R=${rotation}`);
  }
});

test("그리기: 취소하면 넣지 않고 덧그리기를 걷는다", () => {
  const t = setup();
  drag(t, zigzag(50)).cancel();
  assert.equal(t.added.length, 0);
  assert.equal(t.draft.get("p"), null);
});
