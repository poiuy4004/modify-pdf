import { test } from "node:test";
import assert from "node:assert/strict";
import { contentKey, objectSerial } from "./content-key.ts";
import { createDocState, type DocState } from "./doc-state.ts";
import { addObjects } from "./object-ops.ts";
import { moveObject } from "./object-geometry.ts";
import type { ImageObject, InkObject, LineObject, MarkObject, NoteObject, PageObject, ShapeObject } from "./objects.ts";
import { MIN_OBJECT_SIZE } from "./objects.ts";
import {
  DRAG_THRESHOLD_PX, dragPreview, handlePoint, keepRatioDefault, passedThreshold, pickObjectAt, sketchTargets, withoutObjects,
} from "./object-drag.ts";

const PAGE = "a:0";
const SIZE = { width: 595, height: 842 };
const base = (): DocState => createDocState({ id: "a", name: "a.pdf", byteLength: 3, pageCount: 2 });

const rect = (cx = 100, cy = 100, w = 50, h = 30, angle = 0): ShapeObject => ({
  kind: "shape", shape: "rect", frame: { cx, cy, w, h, angle }, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null,
});
const image = (cx = 200, cy = 200, w = 80, h = 40): ImageObject => ({ kind: "image", frame: { cx, cy, w, h, angle: 0 }, opacity: 1, asset: "img-1" });
const ink = (): InkObject => ({ kind: "ink", frame: { cx: 300, cy: 300, w: 40, h: 20, angle: 0 }, opacity: 1, strokes: [[0, 0, 1, 1]], color: "#000000", width: 2 });
const line = (): LineObject => ({ kind: "line", arrow: false, from: { x: 10, y: 10 }, to: { x: 60, y: 10 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5 });
const mark = (): MarkObject => ({ kind: "mark", style: "highlight", quads: [10, 30, 50, 30, 10, 20, 50, 20], color: "#ffeb3b" });
const note = (): NoteObject => ({ kind: "note", at: { x: 400, y: 400 }, text: "메모", color: "#ffd54f" });

function stateWith(objs: Record<string, PageObject>): DocState {
  return addObjects(base(), PAGE, Object.entries(objs).map(([id, obj]) => ({ id, obj })));
}

test("DRAG_THRESHOLD_PX 는 3, passedThreshold 는 3px 부터 끌기", () => {
  assert.equal(DRAG_THRESHOLD_PX, 3);
  assert.equal(passedThreshold({ x: 0, y: 0 }, { x: 2, y: 2 }), false);
  assert.equal(passedThreshold({ x: 0, y: 0 }, { x: 3, y: 0 }), true);
  assert.equal(passedThreshold({ x: 0, y: 0 }, { x: 0, y: -3 }), true);
});

test("dragPreview move = moveObject, 글자 표시는 그대로(같은 객체)", () => {
  const s = stateWith({ r: rect(), m: mark(), l: line(), n: note() });
  const out = dragPreview(s, PAGE, { kind: "move", ids: ["r", "m", "l", "n"] }, { x: 10, y: 10 }, { x: 25, y: 5 }, false, SIZE, 1);
  assert.deepEqual(out["r"], moveObject(s.objects["r"]!, 15, -5));
  assert.deepEqual(out["l"], moveObject(s.objects["l"]!, 15, -5));
  assert.deepEqual(out["n"], moveObject(s.objects["n"]!, 15, -5));
  assert.equal(out["m"], s.objects["m"], "글자 표시는 옮기지 않는다");
  assert.equal((s.objects["r"] as ShapeObject).frame.cx, 100, "상태는 바꾸지 않는다");
});

test("dragPreview move 는 가운데가 쪽 밖으로 나가지 않게 가둔다", () => {
  const s = stateWith({ r: rect(100, 100) });
  const out = dragPreview(s, PAGE, { kind: "move", ids: ["r"] }, { x: 0, y: 0 }, { x: -500, y: 2000 }, false, SIZE, 1);
  const f = (out["r"] as ShapeObject).frame;
  assert.equal(f.cx, 0);
  assert.equal(f.cy, SIZE.height);
});

test("dragPreview move: 그 쪽에 없는 번호는 담지 않는다", () => {
  const s = stateWith({ r: rect() });
  const out = dragPreview(s, "a:1", { kind: "move", ids: ["r"] }, { x: 0, y: 0 }, { x: 5, y: 5 }, false, SIZE, 1);
  assert.deepEqual(Object.keys(out), []);
});

test("resize + Shift: 이미지는 비율을 풀고, 사각형은 비율을 고정", () => {
  const s = stateWith({ i: image(200, 200, 80, 40), r: rect(100, 100, 50, 30) });
  // 이미지: 기본 비율 고정 → 오른쪽 위(ne)를 가로로만 끌면 높이도 비율대로
  const ihp = handlePoint((s.objects["i"] as ImageObject).frame, "ne");
  const keep = dragPreview(s, PAGE, { kind: "resize", id: "i", handle: "ne" }, ihp, { x: ihp.x + 40, y: ihp.y }, false, SIZE, 1)["i"] as ImageObject;
  assert.ok(Math.abs(keep.frame.w / keep.frame.h - 2) < 1e-9, "Shift 없이 비율 유지");
  const free = dragPreview(s, PAGE, { kind: "resize", id: "i", handle: "ne" }, ihp, { x: ihp.x + 40, y: ihp.y }, true, SIZE, 1)["i"] as ImageObject;
  assert.ok(Math.abs(free.frame.w - 120) < 1e-9 && Math.abs(free.frame.h - 40) < 1e-9, "Shift 면 비율을 푼다");
  // 사각형: 기본 자유 → Shift 면 비율 고정
  const rhp = handlePoint((s.objects["r"] as ShapeObject).frame, "ne");
  const rfree = dragPreview(s, PAGE, { kind: "resize", id: "r", handle: "ne" }, rhp, { x: rhp.x + 50, y: rhp.y }, false, SIZE, 1)["r"] as ShapeObject;
  assert.ok(Math.abs(rfree.frame.w - 100) < 1e-9 && Math.abs(rfree.frame.h - 30) < 1e-9);
  const rkeep = dragPreview(s, PAGE, { kind: "resize", id: "r", handle: "ne" }, rhp, { x: rhp.x + 50, y: rhp.y }, true, SIZE, 1)["r"] as ShapeObject;
  assert.ok(Math.abs(rkeep.frame.w / rkeep.frame.h - 50 / 30) < 1e-9, "Shift 면 비율 고정");
});

test("resize: 손잡이를 잡은 자리에서 시작해 움직인 만큼만(누른 자리가 손잡이 중심이 아니어도 튀지 않는다)", () => {
  const s = stateWith({ r: rect(100, 100, 50, 30) });
  const hp = handlePoint((s.objects["r"] as ShapeObject).frame, "e");
  const grabbed = { x: hp.x + 3, y: hp.y - 2 };
  const same = dragPreview(s, PAGE, { kind: "resize", id: "r", handle: "e" }, grabbed, grabbed, false, SIZE, 1)["r"] as ShapeObject;
  assert.ok(Math.abs(same.frame.w - 50) < 1e-9 && Math.abs(same.frame.cx - 100) < 1e-9);
});

test("resize: 최소 크기는 MIN_OBJECT_SIZE / userUnit", () => {
  const s = stateWith({ r: rect(100, 100, 50, 30) });
  const hp = handlePoint((s.objects["r"] as ShapeObject).frame, "e");
  const out = dragPreview(s, PAGE, { kind: "resize", id: "r", handle: "e" }, hp, { x: hp.x - 500, y: hp.y }, false, SIZE, 2)["r"] as ShapeObject;
  assert.ok(Math.abs(out.frame.w - MIN_OBJECT_SIZE / 2) < 1e-9);
});

test("rotate: 움직인 각만큼, Shift 면 결과가 15° 단위", () => {
  const s = stateWith({ r: rect(100, 100, 50, 30, 10) });
  // 가운데 위(+y)에서 오른쪽(+x)으로 = 시계 방향 90°
  const out = dragPreview(s, PAGE, { kind: "rotate", id: "r" }, { x: 100, y: 200 }, { x: 200, y: 100 }, false, SIZE, 1)["r"] as ShapeObject;
  assert.ok(Math.abs(out.frame.angle - 100) < 1e-9);
  const snapped = dragPreview(s, PAGE, { kind: "rotate", id: "r" }, { x: 100, y: 200 }, { x: 200, y: 97 }, true, SIZE, 1)["r"] as ShapeObject;
  assert.equal(snapped.frame.angle % 15, 0);
  assert.equal(snapped.frame.angle, 105);
  const back = dragPreview(s, PAGE, { kind: "rotate", id: "r" }, { x: 100, y: 200 }, { x: 0, y: 100 }, false, SIZE, 1)["r"] as ShapeObject;
  assert.ok(Math.abs(back.frame.angle - 280) < 1e-9, "반시계로 넘어가면 0~360 으로");
});

test("line-end: 끝을 옮기고, Shift 면 15° 물림, 두 끝이 겹치면 그대로", () => {
  const s = stateWith({ l: line() });
  const out = dragPreview(s, PAGE, { kind: "line-end", id: "l", end: "to" }, { x: 60, y: 10 }, { x: 60, y: 40 }, false, SIZE, 1)["l"] as LineObject;
  assert.deepEqual(out.to, { x: 60, y: 40 });
  assert.deepEqual(out.from, { x: 10, y: 10 });
  const snap = dragPreview(s, PAGE, { kind: "line-end", id: "l", end: "to" }, { x: 60, y: 10 }, { x: 60, y: 12 }, true, SIZE, 1)["l"] as LineObject;
  assert.ok(Math.abs(snap.to.y - 10) < 1e-9, "거의 가로면 가로로 물린다");
  const same = dragPreview(s, PAGE, { kind: "line-end", id: "l", end: "to" }, { x: 60, y: 10 }, { x: 10, y: 10 }, false, SIZE, 1)["l"];
  assert.equal(same, s.objects["l"]);
});

test("marquee 는 개체 값을 만들지 않는다", () => {
  const s = stateWith({ r: rect() });
  assert.deepEqual(dragPreview(s, PAGE, { kind: "marquee" }, { x: 0, y: 0 }, { x: 500, y: 500 }, false, SIZE, 1), {});
});

test("withoutObjects 의 contentKey 는 그 개체 serial 을 뺀 것", () => {
  const s = stateWith({ r: rect(), i: image(), l: line() });
  const w = withoutObjects(s, ["i"]);
  const serials = ["r", "l"].map((id) => objectSerial(s.objects[id]!)).join(".");
  assert.equal(contentKey(w, PAGE), serials);
  assert.equal(Object.hasOwn(w.objects, "i"), false);
  assert.equal(contentKey(s, PAGE).split(".").length, 3, "원래 상태는 그대로");
  assert.equal(withoutObjects(s, []), s);
});

test("sketchTargets: 보이는 그림에 없는 개체만, 빈 판이면 전부", () => {
  const a = rect(), b = image(), c = line();
  const items = [{ id: "a", obj: a }, { id: "b", obj: b }, { id: "c", obj: c }];
  const drawn = [objectSerial(a), objectSerial(b)].join(".");
  assert.deepEqual(sketchTargets(items, drawn), ["c"]);
  assert.deepEqual(sketchTargets(items, ""), ["a", "b", "c"]);
});

test("sketchTargets(4단계 A): 판의 글 편집 부분(\"_\" 뒤)은 개체 번호로 읽지 않는다", () => {
  const a = rect(), b = image(), c = line();
  const items = [{ id: "a", obj: a }, { id: "b", obj: b }, { id: "c", obj: c }];
  // 글 편집만 있는 판 = 개체가 하나도 그려지지 않은 판 — 전부 덧그린다(옛 판으로 읽어 아무것도 안 그리면 개체가 사라진다)
  assert.deepEqual(sketchTargets(items, "_9.a"), ["a", "b", "c"]);
  assert.deepEqual(sketchTargets(items, `${objectSerial(a)}.${objectSerial(b)}_9`), ["c"]);
});

test("sketchTargets(A11)와 메모 없는 판(과제 16 수정 1회차): 메모는 판에 없어 늘 목록에 들고(개체 층은 메모를 NoteIcons 로 따로 그린다), 메모가 있어도 지금 판의 그림을 옛 판으로 보지 않는다", () => {
  const a = rect(), n = note();
  const items = [{ id: "a", obj: a }, { id: "n", obj: n }];
  const s = addObjects(createDocState({ id: "s", name: "s.pdf", byteLength: 1, pageCount: 1 }), "s:0", items);
  const drawn = contentKey(s, "s:0");
  assert.equal(drawn, objectSerial(a));
  assert.deepEqual(sketchTargets(items, drawn), ["n"], "도형은 그림에 있다 — 덧그리지 않는다");
  assert.deepEqual(sketchTargets([{ id: "n", obj: n }], ""), ["n"], "메모만 있는 쪽 = 빈 판");
});

test("keepRatioDefault: 이미지와 서명 표시가 있는 개체만 참 — 자유 그리기·텍스트 상자는 거짓(스펙 4.2, 과제 17 수정 1회차)", () => {
  assert.equal(keepRatioDefault(image()), true);
  assert.equal(keepRatioDefault(ink()), false, "자유 그리기(과제 13)는 기본이 자유");
  assert.equal(keepRatioDefault({ ...ink(), signature: true }), true, "그린 서명");
  assert.equal(keepRatioDefault({ ...image(), signature: true }), true, "그림 서명");
  const text = { kind: "text" as const, frame: { cx: 0, cy: 0, w: 10, h: 10, angle: 0 }, opacity: 1, text: "a", font: "pen-400" as const, size: 12, color: "#000000", align: "left" as const, lineHeight: 1.4 };
  assert.equal(keepRatioDefault(text), false);
  assert.equal(keepRatioDefault({ ...text, signature: true }), true, "글자 서명");
  assert.equal(keepRatioDefault(rect()), false);
  assert.equal(keepRatioDefault(line()), false);
  assert.equal(keepRatioDefault(note()), false);
});

test("자유 그리기 손잡이 끌기: Shift 없이는 비율 자유, Shift 로 고정. 그린 서명은 반대", () => {
  const free = ink();
  const sig = { ...ink(), signature: true as const };
  const widen = (o: InkObject, shift: boolean) => {
    const s = stateWith({ a: o });
    const hp = handlePoint(o.frame, "ne");
    const f = (dragPreview(s, PAGE, { kind: "resize", id: "a", handle: "ne" }, hp, { x: hp.x + 30, y: hp.y }, shift, SIZE, 1)["a"] as InkObject).frame;
    return Number((f.w / f.h).toFixed(3));
  };
  const r0 = Number((free.frame.w / free.frame.h).toFixed(3));
  assert.notEqual(widen(free, false), r0);
  assert.equal(widen(free, true), r0);
  assert.equal(widen(sig, false), r0);
  assert.notEqual(widen(sig, true), r0);
});

test("pickObjectAt: 위 것 먼저, 이미 하나만 고른 그 개체를 다시 누르면 그 아래 것(돌아서 맨 위로)", () => {
  const items = [{ id: "low", obj: rect(100, 100, 60, 60) }, { id: "top", obj: rect(100, 100, 40, 40) }];
  assert.equal(pickObjectAt(items, { x: 100, y: 100 }, 0, null), "top");
  assert.equal(pickObjectAt(items, { x: 100, y: 100 }, 0, "top"), "low");
  assert.equal(pickObjectAt(items, { x: 100, y: 100 }, 0, "low"), "top");
  assert.equal(pickObjectAt(items, { x: 128, y: 100 }, 0, "low"), "low", "아래 것만 맞으면 그것");
  assert.equal(pickObjectAt(items, { x: 500, y: 500 }, 0, null), null);
});

test("여럿 옮기기: 쪽 가장자리 너머로 끌어도 같은 변위로 죄어 서로의 간격을 지킨다(과제 12 검토 I3)", () => {
  const s = stateWith({ a: rect(560, 100), b: rect(500, 300) });
  const out = dragPreview(s, PAGE, { kind: "move", ids: ["a", "b"] }, { x: 0, y: 0 }, { x: 200, y: 0 }, false, SIZE, 1);
  const fa = (out.a as ShapeObject).frame, fb = (out.b as ShapeObject).frame;
  assert.equal(fa.cx, 595, "가장 먼저 닿는 개체의 가운데가 쪽 끝");
  assert.equal(fa.cx - fb.cx, 60, "간격 그대로");
  assert.equal(fb.cy - fa.cy, 200);
});

test("sketchTargets: 보이는 그림이 옛 판이면(지금 없는 개체가 그려져 있다) 덧그리지 않는다 — 옛 자리와 새 자리가 함께 보이지 않게(검토 I2)", () => {
  const before = rect(100, 100), after = moveObject(before, 5, 0), other = rect(300, 300);
  const items = [{ id: "a", obj: after }, { id: "o", obj: other }];
  const stale = [objectSerial(before), objectSerial(other)].join(".");
  assert.deepEqual(sketchTargets(items, stale), [], "옛 판 그대로 — 바뀐 개체는 새 판이 올 때까지 옛 자리");
  assert.deepEqual(sketchTargets(items, objectSerial(other)), ["a"], "중간 판(바뀐 개체만 빠짐)이면 그 개체를 덧그린다");
  assert.deepEqual(sketchTargets(items, ""), ["a", "o"], "원래 쪽이면 모두");
});

test("글자 서명 손잡이 끌기(과제 17 수정 2회차): 글자 크기가 비율대로 커지고 Shift 여도 비율대로 — 보통 텍스트 상자는 크기 그대로", () => {
  const text = { kind: "text" as const, frame: { cx: 300, cy: 400, w: 102, h: 44.8, angle: 0 }, opacity: 1, text: "홍길동", font: "pen-400" as const, size: 32, color: "#000000", align: "left" as const, lineHeight: 1.4 };
  const s = stateWith({ t: { ...text, signature: true }, p: { ...text, frame: { ...text.frame, cy: 100 } } });
  const hp = handlePoint(text.frame, "se");
  for (const shift of [false, true]) {
    const out = dragPreview(s, PAGE, { kind: "resize", id: "t", handle: "se" }, hp, { x: hp.x + 100, y: hp.y }, shift, SIZE, 1)["t"] as typeof text;
    assert.ok(Math.abs(out.size - 64) < 1e-9, `shift ${shift}: 글자 크기 ${out.size}`);
    assert.ok(Math.abs(out.frame.w - 202) < 1e-9 && Math.abs(out.frame.h - 89.6) < 1e-9, `shift ${shift}: 상자 ${out.frame.w}×${out.frame.h}`);
  }
  const php = handlePoint({ ...text.frame, cy: 100 }, "se");
  const plain = dragPreview(s, PAGE, { kind: "resize", id: "p", handle: "se" }, php, { x: php.x + 100, y: php.y }, false, SIZE, 1)["p"] as typeof text;
  assert.equal(plain.size, 32);
});

test("글자 서명 손잡이 끌기는 쪽보다 커지지 않는다 — 끄는 동안부터 쪽 안(과제 17 수정 3회차, 재검토 I2)", () => {
  const text = { kind: "text" as const, frame: { cx: 300, cy: 400, w: 102, h: 44.8, angle: 0 }, opacity: 1, text: "홍길동", font: "pen-400" as const, size: 32, color: "#000000", align: "left" as const, lineHeight: 1.4, signature: true as const };
  const s = stateWith({ t: text });
  const hp = handlePoint(text.frame, "se");
  const out = dragPreview(s, PAGE, { kind: "resize", id: "t", handle: "se" }, hp, { x: hp.x + 2000, y: hp.y - 900 }, false, SIZE, 1)["t"] as typeof text;
  const xs = [out.frame.cx - out.frame.w / 2, out.frame.cx + out.frame.w / 2], ys = [out.frame.cy - out.frame.h / 2, out.frame.cy + out.frame.h / 2];
  assert.ok(xs[0]! >= -1e-6 && xs[1]! <= SIZE.width + 1e-6 && ys[0]! >= -1e-6 && ys[1]! <= SIZE.height + 1e-6, `상자 ${JSON.stringify(out.frame)}`);
  assert.ok(out.size < 400 && out.size > 32, `글자 ${out.size}`);
});
