import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry, Point } from "../core/coords.ts";
import { quadFromArea } from "../core/mark-geometry.ts";
import { layerToPage } from "../core/object-layer-geometry.ts";
import type { MarkObject } from "../core/objects.ts";
import { markTool, marksFromPages, insertMarks, MARK_AREA_EMPTY_TEXT } from "./mark-tool.ts";
import { listenTools } from "./tool-pointer.ts";
import { GEO, down, move, toolHarness } from "./test-support/tool-harness.ts";

const page = (x: number, y: number, g: PageGeometry = GEO): Point => layerToPage(g, 1, { x, y });
const glyph = { tagName: "SPAN", textContent: "가", closest: (s: string) => (s === ".textLayer" ? {} : null) };

test("형광펜: 글자 없는 곳에서 끌면 덧그리기에 반투명 사각형, 놓으면 그 영역의 글자 표시 하나(quadFromArea)", () => {
  const t = toolHarness("highlight");
  const off = listenTools(t.host as unknown as HTMLElement, () => t.ctx, [markTool], t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointermove", move(220, 130));
  t.flush();
  const shown = t.draft.get("p") as MarkObject;
  assert.equal(shown.kind, "mark");
  assert.equal(shown.style, "highlight", "끄는 동안은 어느 도구든 반투명 사각형(형광펜 모양)");
  t.host.fire("pointerup", move(220, 130));
  assert.equal(t.added.length, 1);
  const o = t.added[0]!.obj as MarkObject;
  assert.deepEqual(o, { kind: "mark", style: "highlight", quads: quadFromArea(page(100, 100), page(220, 130)), color: "#ffeb3b" });
  assert.equal(t.draft.get("p"), null);
  assert.deepEqual(t.selects.at(-1), [null, []], "도구는 켜진 채 — 넣은 표시는 고르지 않는다(그리기와 같다)");
  assert.equal(t.win.count(), 0);
  off();
});

test("밑줄·취소선은 기본 색 #e53935, 돌린 쪽에서도 보이는 방향의 꼭짓점 차례", () => {
  const g90: PageGeometry = { box: [0, 0, 600, 800], rotation: 90, userUnit: 1 };
  const t = toolHarness("underline", { geometry: g90 });
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, [markTool], t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointerup", move(220, 130));
  const o = t.added[0]!.obj as MarkObject;
  assert.equal(o.style, "underline");
  assert.equal(o.color, "#e53935");
  assert.deepEqual(o.quads, quadFromArea(page(100, 100, g90), page(220, 130, g90), 90));
  const s = toolHarness("strike");
  listenTools(s.host as unknown as HTMLElement, () => s.ctx, [markTool], s.env);
  s.host.fire("pointerdown", down(100, 100));
  s.host.fire("pointerup", move(220, 130));
  assert.deepEqual([(s.added[0]!.obj as MarkObject).style, (s.added[0]!.obj as MarkObject).color], ["strike", "#e53935"]);
});

test("3px 미만으로 끌면 아무것도 넣지 않는다. 한 축이 0.5 단위 미만이면(넓이 0) 넣지 않고 알린다", () => {
  const t = toolHarness("highlight");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, [markTool], t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointermove", move(101, 101));
  t.flush();
  assert.equal(t.draft.get("p"), null);
  t.host.fire("pointerup", move(101, 101));
  assert.equal(t.added.length, 0);
  assert.deepEqual(t.said, []);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointerup", move(200, 100));
  assert.equal(t.added.length, 0);
  assert.deepEqual(t.said, [MARK_AREA_EMPTY_TEXT]);
});

test("글자(span) 위 누르기는 도구 틀이 받지 않는다 — 기본 동작(브라우저 글 선택)을 막지 않고 세션도 없다", () => {
  const t = toolHarness("highlight");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, [markTool], t.env);
  const e = down(100, 100, { target: glyph });
  t.host.fire("pointerdown", e);
  assert.equal(e.defaultPrevented, false);
  t.host.fire("pointermove", move(220, 130));
  t.flush();
  t.host.fire("pointerup", move(220, 130));
  assert.equal(t.added.length, 0);
  assert.equal(t.draft.get("p"), null);
  assert.equal(t.win.count(), 0);
});

test("끄는 중 Esc 는 넣지 않고 사각형을 걷는다", () => {
  const t = toolHarness("highlight");
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, [markTool], t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointermove", move(220, 130));
  t.flush();
  t.win.fire("keydown", { type: "keydown", key: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.equal(t.draft.get("p"), null);
  t.host.fire("pointerup", move(220, 130));
  assert.equal(t.added.length, 0);
});

test("넣지 못하면(거절) 까닭을 알린다", () => {
  const t = toolHarness("highlight", { reject: true });
  listenTools(t.host as unknown as HTMLElement, () => t.ctx, [markTool], t.env);
  t.host.fire("pointerdown", down(100, 100));
  t.host.fire("pointerup", move(220, 130));
  assert.deepEqual(t.reports, ["넣지 못했습니다: 형광펜. 이 쪽에 넣을 수 없는 값입니다"]);
});

test("marksFromPages: 쪽마다 개체 하나(같은 줄 합침), 사각 영역이 없는 쪽은 빠지고, 쪽 차례는 문서 차례", () => {
  const g = GEO;
  const items = marksFromPages(
    [
      { page: "q", rects: [{ left: 10, top: 10, right: 60, bottom: 22, angle: 0 }], geometry: g, scale: 1 },
      { page: "x", rects: [{ left: 10, top: 10, right: 10.2, bottom: 22, angle: 0 }], geometry: g, scale: 1 },
      { page: "p", rects: [{ left: 10, top: 700, right: 60, bottom: 712, angle: 0 }, { left: 60.5, top: 700, right: 90, bottom: 712, angle: 0 }], geometry: g, scale: 1 },
    ],
    ["p", "x", "q"],
    "highlight",
    "#ffeb3b",
  );
  assert.deepEqual(items.map((i) => i.page), ["p", "q"]);
  assert.equal((items[0]!.obj as MarkObject).quads.length, 8, "같은 줄 두 조각은 하나");
  assert.deepEqual(items[0]!.obj, { kind: "mark", style: "highlight", quads: [10, 100, 90, 100, 10, 88, 90, 88], color: "#ffeb3b" });
});

test("insertMarks: 여러 쪽은 addAcross 한 번(이력 한 칸), 거절되면 까닭을 알리고 false", () => {
  const t = toolHarness("highlight");
  const items = [
    { page: "p", obj: { kind: "mark", style: "highlight", quads: [0, 10, 10, 10, 0, 0, 10, 0], color: "#ffeb3b" } as MarkObject },
    { page: "q", obj: { kind: "mark", style: "highlight", quads: [0, 10, 10, 10, 0, 0, 10, 0], color: "#ffeb3b" } as MarkObject },
  ];
  assert.deepEqual(insertMarks(t.ctx.host, items), ["obj-a1-0", "obj-a1-1"]);
  assert.equal(t.across.length, 1);
  assert.equal(t.across[0]!.length, 2);
  const r = toolHarness("highlight", { reject: true });
  assert.deepEqual(insertMarks(r.ctx.host, items), []);
  assert.deepEqual(r.reports, ["넣지 못했습니다: 형광펜. 이 쪽에 넣을 수 없는 값입니다"]);
  assert.deepEqual(insertMarks(t.ctx.host, []), [], "넣을 것이 없으면 부르지 않는다");
  assert.equal(t.across.length, 1);
});

test("glyphAngle·parseDeg·matrixYScale(과제 16 수정 1회차 I1): 글자층 data-main-rotation + span --rotate, 변환 행렬의 세로 배율", async () => {
  const { glyphAngle, matrixYScale, parseDeg } = await import("./mark-collect.ts");
  assert.equal(glyphAngle("90", ""), 90, "돌린 쪽의 보통 글");
  assert.equal(glyphAngle("0", "90deg"), 90, "세운 글");
  assert.equal(glyphAngle("180", "-30deg"), 150);
  assert.equal(glyphAngle(null, "-14.98deg"), -14.98);
  assert.equal(parseDeg(""), 0);
  assert.equal(parseDeg("abc"), 0);
  assert.equal(parseDeg("1e-5deg"), 1e-5);
  assert.equal(matrixYScale("none"), 1);
  const c = Math.cos(Math.PI / 6), s = Math.sin(Math.PI / 6);
  assert.ok(Math.abs(matrixYScale(`matrix(${c * 1.3}, ${s * 1.3}, ${-s * 2}, ${c * 2}, 0, 0)`) - 2) < 1e-9, "scaleX 는 세로 배율에 들지 않는다");
});
