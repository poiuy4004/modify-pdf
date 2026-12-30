import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "../core/doc-state.ts";
import { addObjects, updateObjects } from "../core/object-ops.ts";
import type { ShapeObject } from "../core/objects.ts";
import { pageItems } from "./object-host.ts";

const rect = (cx: number): ShapeObject => ({
  kind: "shape", shape: "rect", frame: { cx, cy: 100, w: 40, h: 20, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null,
});

// 성능 규칙(과제 12): 다른 쪽이 바뀌어도 그 쪽 개체 목록은 같은 배열 — 쪽마다 개체 층이 다시 그리지 않는다
test("pageItems: 그 쪽이 그대로면 앞 배열 그대로, 그 쪽 개체가 바뀌면 새 배열", () => {
  const base = createDocState({ id: "a", name: "a.pdf", byteLength: 3, pageCount: 2 });
  const s1 = addObjects(base, "a:0", [{ id: "r", obj: rect(100) }]);
  const s2 = addObjects(s1, "a:1", [{ id: "q", obj: rect(50) }]);
  const first = pageItems(s1, "a:0", []);
  assert.deepEqual(first.map((it) => it.id), ["r"]);
  assert.equal(pageItems(s2, "a:0", first), first, "다른 쪽에 넣어도 같은 배열");
  const s3 = updateObjects(s2, { r: rect(120) });
  const moved = pageItems(s3, "a:0", first);
  assert.notEqual(moved, first);
  assert.equal((moved[0]!.obj as ShapeObject).frame.cx, 120);
  assert.deepEqual(pageItems(undefined, "a:0", first), []);
  assert.equal(pageItems(s3, "a:9", []), pageItems(s3, "a:8", []), "개체 없는 쪽은 같은 빈 배열");
});
