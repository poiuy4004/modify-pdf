import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "../core/coords.ts";
import { layerToPage } from "../core/object-layer-geometry.ts";
import { REDACT_AREA_TEXT } from "../app/redact-text.ts";
import { redactPreview, redactTool } from "./redact-gesture.ts";
import { listenTools } from "./tool-pointer.ts";
import { down, move } from "./test-support/tool-harness.ts";
import { redactHarness, type RedactHarnessOptions } from "./test-support/redact-harness.ts";

/** 쪽 요소에 가리기 처리기를 단 틀. drag(a, b): a 에서 눌러 b 로 끌어 놓는다(층 px = 화면 px, 배율 1) */
function rig(opts: RedactHarnessOptions = {}) {
  const t = redactHarness(opts);
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, [redactTool], t.env);
  const drag = (a: readonly [number, number], b: readonly [number, number], shift = false) => {
    t.host.fire("pointerdown", down(a[0], a[1], { shiftKey: shift }));
    t.host.fire("pointermove", move(b[0], b[1]));
    t.flush();
    t.host.fire("pointerup", move(b[0], b[1]));
  };
  return { ...t, drag };
}

// 쪽 600×800, 회전 0, 배율 1: 층 (x, y) → 쪽 공간 (x, 800 − y)

test("(1) 빈 자리를 끌면 redact-add 한 번 — 쪽 공간 사각형(정렬), 넣었다고 읽는다", () => {
  const t = rig();
  t.drag([100, 700], [300, 600]);
  assert.deepEqual(t.sent, [{ type: "redact-add", page: "p", rect: [100, 100, 300, 200] }]);
  assert.deepEqual(t.areas().map((r) => r.rect), [[100, 100, 300, 200]]);
  assert.deepEqual(t.said, [REDACT_AREA_TEXT.added]);
});

test("(1) 1pt 보다 작게 끌거나 누르기만 하면 넣지 않는다", () => {
  const t = rig();
  t.drag([100, 700], [100.5, 600]);
  t.drag([100, 700], [100, 700]);
  assert.deepEqual(t.sent, []);
  assert.deepEqual(t.said, []);
});

test("(1) 쪽 밖으로 끌어도 쪽 안으로 죈 사각형", () => {
  const t = rig();
  t.drag([500, 100], [900, -50]);
  assert.deepEqual(t.sent, [{ type: "redact-add", page: "p", rect: [500, 700, 600, 800] }]);
});

test("(1) 돌린 쪽(90°)에서도 저장 사각형은 돌리기 전 쪽 공간(D2) — 화면 대각선 두 점의 쪽 공간 경계 상자", () => {
  const g: PageGeometry = { box: [0, 0, 600, 800], rotation: 90, userUnit: 1 };
  const t = rig({ geometry: g });
  t.drag([100, 50], [300, 250]);
  const a = layerToPage(g, 1, { x: 100, y: 50 }), b = layerToPage(g, 1, { x: 300, y: 250 });
  const want = [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y)];
  assert.equal(t.sent.length, 1);
  const got = (t.sent[0] as { rect: readonly number[] }).rect;
  got.forEach((v, i) => assert.ok(Math.abs(v - want[i]!) < 1e-9, `${i}: ${v} ≠ ${want[i]}`));
  // 90° 쪽에서 화면 가로는 쪽 공간 세로다: 화면 200px 너비 → 쪽 공간 높이 200
  assert.ok(Math.abs(got[3]! - got[1]! - 200) < 1e-9 && Math.abs(got[2]! - got[0]! - 200) < 1e-9);
  assert.deepEqual(want, [50, 100, 250, 300]);
});

test("(1) 끄는 동안 미리보기(redactPreview)가 따라가고 놓거나 취소하면 걷힌다", () => {
  const t = rig();
  t.host.fire("pointerdown", down(100, 700));
  t.host.fire("pointermove", move(200, 650));
  t.flush();
  assert.deepEqual(redactPreview.get("p"), { id: null, rect: [100, 100, 200, 150] });
  t.host.fire("pointerup", move(200, 650));
  assert.equal(redactPreview.get("p"), null);
  t.host.fire("pointerdown", down(100, 700));
  t.host.fire("pointermove", move(200, 650));
  t.flush();
  t.host.fire("pointercancel", move(200, 650));
  assert.equal(redactPreview.get("p"), null);
  assert.equal(t.sent.length, 1);
});

test("(2) 적용 전 영역 몸통을 끌면 옮기기(redact-move) — 크기 그대로, 쪽 안으로", () => {
  const t = rig({ areas: [{ rect: [100, 100, 300, 200] }] });
  t.drag([200, 650], [250, 600]);
  assert.deepEqual(t.sent, [{ type: "redact-move", page: "p", id: 1, rect: [150, 150, 350, 250] }]);
  assert.deepEqual(t.said, [REDACT_AREA_TEXT.moved]);
  t.drag([200, 600], [-500, 600]);
  assert.deepEqual(t.sent[1], { type: "redact-move", page: "p", id: 1, rect: [0, 150, 200, 250] });
});

test("(2) 모서리를 끌면 크기(redact-move) — 반대편 모서리 고정, 뒤집혀도 정렬", () => {
  const t = rig({ areas: [{ rect: [100, 100, 300, 200] }] });
  // 오른쪽 위 꼭짓점(쪽 300,200 = 층 300,600)
  t.drag([301, 601], [400, 500]);
  assert.deepEqual(t.sent, [{ type: "redact-move", page: "p", id: 1, rect: [100, 100, 400, 300] }]);
  assert.deepEqual(t.said, [REDACT_AREA_TEXT.resized]);
  // 왼쪽 아래 꼭짓점(100,100 = 층 100,700)을 반대편 너머로
  t.drag([100, 700], [500, 400]);
  assert.deepEqual(t.sent[1], { type: "redact-move", page: "p", id: 1, rect: [400, 300, 500, 400] });
});

test("(2) 크기를 1pt 보다 작게 줄이면 바꾸지 않고 까닭을 알린다", () => {
  const t = rig({ areas: [{ rect: [100, 100, 300, 200] }] });
  t.drag([300, 600], [100.2, 700]);
  assert.deepEqual(t.sent, []);
  assert.deepEqual(t.reports, [REDACT_AREA_TEXT.tooSmall]);
});

test("(2) 적용된 영역은 고르기만 — 끌어도 보내지 않고 까닭을 알린다, 누르기만 하면 조용히", () => {
  const t = rig({ areas: [{ rect: [100, 100, 300, 200], applied: true }] });
  t.drag([200, 650], [400, 400]);
  assert.deepEqual(t.sent, []);
  assert.deepEqual(t.reports, [REDACT_AREA_TEXT.appliedFixed]);
  t.drag([200, 650], [200, 650]);
  assert.deepEqual(t.reports.length, 1);
  // 꼭짓점도 크기가 아니다
  t.drag([300, 600], [500, 500]);
  assert.deepEqual(t.sent, []);
});

test("(2) 겹친 영역은 위(나중에 그린 것)를 잡는다", () => {
  const t = rig({ areas: [{ rect: [100, 100, 300, 300] }, { rect: [150, 150, 250, 250] }] });
  t.drag([200, 600], [210, 600]);
  assert.equal((t.sent[0] as { id: number }).id, 2);
});

test("편집이 막혔으면 끌기를 시작하지 않고 까닭을 알린다(tool-pointer 의 막힘)", () => {
  const t = rig({ blocked: "보기 전용 문서입니다" });
  t.drag([100, 700], [300, 600]);
  assert.deepEqual(t.sent, []);
  assert.deepEqual(t.reports, ["보기 전용 문서입니다"]);
});

test("쪽당 상한에 닿았으면 넣지 않고 까닭을 알린다", async () => {
  const { REDACT_AREAS_PER_PAGE } = await import("../core/redact-limits.ts");
  const areas = Array.from({ length: REDACT_AREAS_PER_PAGE }, (_, i) => ({ rect: [i, 0, i + 1, 1] as const }));
  const t = rig({ areas });
  t.drag([100, 300], [300, 100]);
  assert.deepEqual(t.sent, []);
  assert.equal(t.reports.length, 1);
  assert.match(t.reports[0]!, /200개까지/);
});

test("(수정 1차) 새로 그린 영역은 다음 프레임에 그 영역 요소로 포커스 — 넣지 못하면 옮기지 않는다", () => {
  const frames: (() => void)[] = [];
  const saved = globalThis.requestAnimationFrame;
  const g = globalThis as { document?: unknown };
  const savedDoc = g.document;
  g.document = { activeElement: null }; // 빈 자리 누르기의 고름 풀기가 지금 포커스를 본다
  globalThis.requestAnimationFrame = ((f: () => void) => (frames.push(f), frames.length)) as typeof requestAnimationFrame;
  try {
    const t = rig();
    const focused: string[] = [];
    Object.assign(t.ctx.layer, { querySelector: (sel: string) => ({ focus: () => void focused.push(sel) }) });
    t.drag([100, 700], [300, 600]);
    const id = t.areas()[0]!.id;
    assert.deepEqual(focused, [], "그려지기 전에는 옮기지 않는다");
    frames.splice(0).forEach((f) => f());
    assert.deepEqual(focused, [`[data-redact-id="${id}"]`]);
    t.drag([10, 10], [10.5, 10.5]);
    assert.equal(frames.length, 0, "1pt 보다 작아 넣지 않으면 포커스 부탁도 없다");
  } finally {
    globalThis.requestAnimationFrame = saved;
    g.document = savedDoc;
  }
});
