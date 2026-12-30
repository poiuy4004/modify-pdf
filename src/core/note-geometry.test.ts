// 돌린 쪽의 메모 아이콘 자리(덧붙임 A7 — 과제 16 판정): 화면의 아이콘은 규격 뷰어처럼 /Rect 왼위 꼭짓점(at)에서 화면에 똑바로 선다.
// 그래서 맞힘·경계·가운데·고름 테두리·개체 요소가 모두 쪽의 그리는 회전을 받는다(회전 0 은 예전과 같다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyMatrix, type PageGeometry, type Rotation } from "./coords.ts";
import { dragPreview, pickObjectAt } from "./object-drag.ts";
import { clampCenter, hitTest, noteIconBox, objectBounds, objectCenter, objectsInRect, offsetForPaste } from "./object-geometry.ts";
import { layerMatrix, objectHitRect, selectionOutline } from "./object-layer-geometry.ts";
import { pageToVisible } from "./object-panel.ts";
import { createDocState } from "./doc-state.ts";
import { addObject } from "./object-ops.ts";
import { NOTE_ICON_SIZE, type NoteObject } from "./objects.ts";

const S = NOTE_ICON_SIZE;
const note = (x: number, y: number): NoteObject => ({ kind: "note", at: { x, y }, text: "", color: "#ffd54f" });
const SIZE = { width: 600, height: 800 };

test("noteIconBox: at 이 보이는 왼위 꼭짓점이고 보이는 오른쪽·아래로 20 — 네 회전", () => {
  for (const r of [0, 90, 180, 270] as Rotation[]) {
    const at = { x: 200, y: 300 };
    const [x0, y0, x1, y1] = noteIconBox(at, r);
    assert.equal(x1 - x0, S);
    assert.equal(y1 - y0, S);
    const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => pageToVisible({ x: x!, y: y! }, SIZE, r));
    const vx = Math.min(...corners.map((c) => c.x)), vy = Math.min(...corners.map((c) => c.y));
    assert.deepEqual({ x: vx, y: vy }, pageToVisible(at, SIZE, r), `${r}: at = 보이는 왼위`);
  }
  assert.deepEqual(noteIconBox({ x: 200, y: 300 }), [200, 280, 220, 300], "회전 0 은 /Rect 그대로");
  assert.deepEqual(noteIconBox({ x: 200, y: 300 }, 90), [200, 300, 220, 320]);
});

test("돌린 쪽의 메모: 맞힘·경계·가운데·영역 고르기가 화면에 똑바로 선 아이콘을 쓴다", () => {
  const n = note(200, 300);
  assert.equal(hitTest(n, { x: 210, y: 310 }, 0, 90), true, "회전 90: at 위쪽(쪽 y 큼)");
  assert.equal(hitTest(n, { x: 210, y: 290 }, 0, 90), false, "회전 90 에서 /Rect 자리는 아이콘이 아니다");
  assert.equal(hitTest(n, { x: 210, y: 290 }, 0), true, "회전 0 은 예전 그대로");
  assert.deepEqual(objectBounds(n, 180), [180, 300, 200, 320]);
  assert.deepEqual(objectCenter(n, 270), { x: 190, y: 290 });
  assert.deepEqual(objectsInRect([{ id: "n", obj: n }], [205, 305, 206, 306], 90), ["n"]);
  assert.deepEqual(objectsInRect([{ id: "n", obj: n }], [205, 305, 206, 306]), []);
  assert.equal(pickObjectAt([{ id: "n", obj: n }], { x: 210, y: 310 }, 0, null, 90), "n");
});

test("화면 요소·고름 테두리: 회전 90 쪽의 메모는 화면에서 at 의 자리에서 오른쪽·아래로 20×배율", () => {
  const g: PageGeometry = { box: [0, 0, 600, 800], rotation: 90, userUnit: 1 };
  const m = layerMatrix(g, 2);
  const n = note(200, 300);
  const a = applyMatrix(m, n.at);
  const r = objectHitRect(n, m, 90);
  assert.ok(Math.abs(r.cx - (a.x + S)) < 1e-9 && Math.abs(r.cy - (a.y + S)) < 1e-9, "가운데 = at + (20, 20)×2");
  assert.deepEqual([r.w, r.h, r.deg], [2 * S, 2 * S, 0]);
  const xs = selectionOutline(n, m, 90).map((p) => p.x), ys = selectionOutline(n, m, 90).map((p) => p.y);
  assert.ok(Math.abs(Math.min(...xs) - a.x) < 1e-9 && Math.abs(Math.min(...ys) - a.y) < 1e-9);
});

test("가운데 가두기·붙여넣기 비켜 놓기·끌기는 회전한 아이콘 가운데로 판단한다", () => {
  // 회전 90: 아이콘은 [x, x+20] × [y, y+20] — at.y = 790 이면 가운데 y 800 → 안
  const kept = clampCenter(note(100, 790), SIZE, 90) as NoteObject;
  assert.deepEqual(kept.at, { x: 100, y: 790 }, "가운데 (110, 800) 는 쪽 안");
  const pushed = clampCenter(note(100, 795), SIZE, 90) as NoteObject;
  assert.deepEqual(pushed.at, { x: 100, y: 790 });
  const pasted = offsetForPaste([note(100, 100)], SIZE, 1, 1, 90)[0] as NoteObject;
  assert.deepEqual(pasted.at, { x: 110, y: 90 });
  let s = createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount: 1 });
  s = addObject(s, "a:0", "n", note(100, 795));
  const moved = dragPreview(s, "a:0", { kind: "move", ids: ["n"] }, { x: 0, y: 0 }, { x: 0, y: 1 }, false, SIZE, 1, 90)["n"] as NoteObject;
  assert.deepEqual(moved.at, { x: 100, y: 790 }, "끄는 동안에도 같은 가두기");
});
