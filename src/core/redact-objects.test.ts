// 5단계 B1 과제 11b: 3단계 개체와 적용된 가리기 영역(D17 알림·M17 메모 흐림의 판정).
import { test } from "node:test";
import assert from "node:assert/strict";
import { addObject, updateObjects } from "./object-ops.ts";
import { createDocState, type DocState } from "./doc-state.ts";
import { noteOverApplied, objectHitsApplied, placedIntoApplied } from "./redact-objects.ts";
import { addRedaction, markApplied } from "./redactions.ts";
import type { Box } from "./coords.ts";
import type { PageObject } from "./objects.ts";

const AREA: Box = [100, 100, 300, 300];
const shape = (cx: number, cy: number, w = 50, h = 30): PageObject => ({ kind: "shape", shape: "rect", frame: { cx, cy, w, h, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1, fill: null });
const img = (cx: number, cy: number): PageObject => ({ kind: "image", frame: { cx, cy, w: 80, h: 60, angle: 0 }, opacity: 1, asset: "x" });
const note = (x: number, y: number): PageObject => ({ kind: "note", at: { x, y }, text: "메모", color: "#ffd54f" });

test("objectHitsApplied: 도형·선·그리기는 다 들 때만(D9), 그림·글·표시·메모는 걸치면(D10·D12)", () => {
  assert.equal(objectHitsApplied(shape(200, 200), [AREA], 0), true);
  assert.equal(objectHitsApplied(shape(300, 200), [AREA], 0), false, "걸친 도형은 남는다");
  assert.equal(objectHitsApplied(img(300, 200), [AREA], 0), true, "걸친 새 그림은 통째로 지운다");
  assert.equal(objectHitsApplied(img(500, 500), [AREA], 0), false);
  assert.equal(objectHitsApplied(shape(200, 200), [], 0), false);
});

test("noteOverApplied: 회전 0 의 /Rect 상자와 그리는 회전의 상자 가운데 하나라도 걸치면(M7)", () => {
  // at(왼위) = (90, 310): 회전 0 상자 [90,290,110,310] — 영역에 걸친다
  assert.equal(noteOverApplied({ x: 90, y: 310 }, [AREA], 0), true);
  // at = (305, 95): 회전 0 상자 [305,75,325,95] 는 밖, 90° 상자([305,95,325,115])도 밖
  assert.equal(noteOverApplied({ x: 305, y: 95 }, [AREA], 0), false);
  assert.equal(noteOverApplied({ x: 305, y: 95 }, [AREA], 90), false);
  // at = (95, 90): 회전 0 상자 [95,70,115,90] 밖, 90° 상자는 at 에서 +x·+y 로 20 — [95,90,115,110] 걸침
  assert.equal(noteOverApplied({ x: 95, y: 90 }, [AREA], 0), false);
  assert.equal(noteOverApplied({ x: 95, y: 90 }, [AREA], 90), true);
});

function withApplied(): DocState {
  const s = createDocState({ id: "a", name: "a.pdf", byteLength: 3, pageCount: 2 });
  const page = s.order[0]!;
  const added = addRedaction(s, page, AREA)!;
  return markApplied(added.state, { [page]: [added.id] });
}

test("placedIntoApplied: 적용된 영역에 새로 놓거나 옮긴 개체가 있으면 참, 자리가 그대로면(색만 바꿈) 거짓", () => {
  const base = withApplied();
  const page = base.order[0]!;
  const rot = () => 0 as const;
  const outside = addObject(base, page, "o1", shape(500, 500));
  assert.equal(placedIntoApplied(base, outside, rot), false, "영역 밖에 놓음");
  const inside = addObject(base, page, "o2", shape(200, 200));
  assert.equal(placedIntoApplied(base, inside, rot), true, "영역 안에 놓음");
  const moved = updateObjects(outside, { o1: shape(200, 200) });
  assert.equal(placedIntoApplied(outside, moved, rot), true, "영역 안으로 옮김");
  const recolored = { ...inside, objects: { ...inside.objects, o2: { ...(inside.objects.o2 as PageObject & { kind: "shape" }), stroke: "#ff0000" } } };
  assert.equal(placedIntoApplied(inside, recolored, rot), false, "자리 그대로 — 알리지 않는다");
  const other = addObject(base, base.order[1]!, "o3", shape(200, 200));
  assert.equal(placedIntoApplied(base, other, rot), false, "영역이 없는 쪽");
  const notePlaced = addObject(base, page, "n1", note(90, 310));
  assert.equal(placedIntoApplied(base, notePlaced, rot), true, "메모");
});
