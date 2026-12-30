import { test } from "node:test";
import assert from "node:assert/strict";
import { finishClick, type Gesture, type GestureCtx } from "./object-gesture.ts";

function ctx(selected: string[]) {
  const calls: unknown[][] = [];
  const c = { page: "p", items: [], selected, scale: 1, geometry: { box: [0, 0, 100, 100], userUnit: 1, rotation: 0 }, host: { objects: { select: (...a: unknown[]) => calls.push(a) } } } as unknown as GestureCtx;
  return { c, calls };
}

test("개체를 눌렀다 뗀 클릭(고르기 순환 아님)은 포커스를 바꾸지 않는다 — 누를 때 옮긴 개체 포커스를 지킨다(undefined)", () => {
  const { c, calls } = ctx(["a"]);
  const g = { drag: { kind: "move", ids: ["a"] }, cycleFrom: null, additive: false } as unknown as Gesture;
  assert.equal(finishClick(c, g), undefined);
  assert.equal(calls.length, 0);
});

test("빈 곳 클릭(영역 고르기 문턱 전)은 고름을 풀고 null — 개체에 있던 포커스를 문서 영역으로", () => {
  const { c, calls } = ctx(["a"]);
  const g = { drag: { kind: "marquee" }, cycleFrom: null, additive: false } as unknown as Gesture;
  assert.equal(finishClick(c, g), null);
  assert.deepEqual(calls, [[null, []]]);
});

// 과제 15 브라우저 확인: 두 번 누르기(dblclick)는 쪽 요소가 포인터를 잡고 있어(setPointerCapture) 대상이 쪽 요소다 — 개체 요소로 찾으면
// 늘 실패했다. 누르기와 같은 맞추기(위 것부터)로 찾는다.
test("textAt: 두 번 누른 화면 자리의 맨 위 개체가 텍스트 상자면 그 번호, 아니면 null", async () => {
  const { textAt } = await import("./object-gesture.ts");
  const t = (cx: number, cy: number) => ({ kind: "text", frame: { cx, cy, w: 40, h: 20, angle: 0 }, opacity: 1, text: "가", font: "sans-400", size: 12, color: "#000000", align: "left", lineHeight: 1.4 });
  const r = (cx: number, cy: number) => ({ kind: "shape", shape: "rect", frame: { cx, cy, w: 40, h: 20, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1, fill: "#ffffff" });
  const c = {
    page: "p", selected: [], scale: 1, geometry: { box: [0, 0, 100, 100], userUnit: 1, rotation: 0 },
    layer: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
    items: [{ id: "t1", obj: t(30, 70) }, { id: "r1", obj: r(70, 70) }, { id: "t2", obj: t(70, 30) }, { id: "r2", obj: r(70, 30) }],
  } as unknown as GestureCtx;
  // 층 px(배율 1, 쪽 높이 100 — y 는 뒤집힌다): 쪽 (30,70) → 화면 (30,30)
  assert.equal(textAt(c, { x: 30, y: 30 }), "t1");
  assert.equal(textAt(c, { x: 70, y: 30 }), null, "도형");
  assert.equal(textAt(c, { x: 70, y: 70 }), null, "텍스트 위를 도형이 덮었다(맨 위 것만)");
  assert.equal(textAt(c, { x: 5, y: 95 }), null, "빈 곳");
});

// 4단계 A 과제 12(수정 1 — 검토 Minor 6): 글 두 번 누르기는 그 자리에 글자 표시가 아닌 개체가 하나라도 있으면 줄로 가지 않는다
test("objectCovers: 글자 표시는 줄을 막지 않고, 겹친 개체는 모두 본다(맨 위가 글자 표시여도 밑의 그림이 막는다)", async () => {
  const { objectCovers } = await import("./object-gesture.ts");
  const img = (cx: number, cy: number) => ({ kind: "image", frame: { cx, cy, w: 40, h: 20, angle: 0 }, opacity: 1, asset: "a" });
  // 쪽 (10..50, 60..80) 을 덮는 형광펜
  const mark = { kind: "mark", style: "highlight", quads: [10, 80, 50, 80, 10, 60, 50, 60], color: "#ffeb3b" };
  const c = (items: unknown[]) => ({
    page: "p", selected: [], scale: 1, geometry: { box: [0, 0, 100, 100], userUnit: 1, rotation: 0 },
    layer: { getBoundingClientRect: () => ({ left: 0, top: 0 }) }, items,
  }) as unknown as GestureCtx;
  // 화면 (30,30) = 쪽 (30,70)
  assert.equal(objectCovers(c([{ id: "m", obj: mark }]), { x: 30, y: 30 }), false, "글자 표시만");
  assert.equal(objectCovers(c([{ id: "i", obj: img(30, 70) }, { id: "m", obj: mark }]), { x: 30, y: 30 }), true, "그림 위에 글자 표시");
  assert.equal(objectCovers(c([{ id: "i", obj: img(30, 70) }]), { x: 30, y: 30 }), true);
  assert.equal(objectCovers(c([{ id: "i", obj: img(70, 30) }]), { x: 30, y: 30 }), false, "다른 자리");
});

// ── 5단계 A 과제 6: 기존 그림 누르기(계획 D17) ──────────────────────────
// node 에는 DOM 이 없다 — press 가 보는 만큼만 흉내 낸 요소(closest·getAttribute·tagName·textContent)
class FakeElement {
  readonly attrs: Record<string, string>;
  readonly tagName: string;
  readonly textContent: string;
  constructor(attrs: Record<string, string> = {}, glyph = false) {
    this.attrs = attrs;
    this.tagName = glyph ? "SPAN" : "DIV";
    this.textContent = glyph ? "가" : "";
  }
  closest(sel: string): FakeElement | null {
    if (sel.includes("[data-image-handle]")) return "data-image-handle" in this.attrs ? this : null;
    if (sel.includes("[data-handle]")) return "data-handle" in this.attrs ? this : null;
    if (sel === ".textLayer") return this.tagName === "SPAN" ? this : null;
    return null;
  }
  getAttribute(n: string): string | null {
    return this.attrs[n] ?? null;
  }
}
(globalThis as { Element?: unknown }).Element ??= FakeElement;
const ElementCtor = (globalThis as unknown as { Element: new (a?: Record<string, string>, g?: boolean) => FakeElement }).Element;

function imageInfo(draw: number, ctm: number[], transform: "free" | "none" = "free") {
  return { draw, name: `Im${draw}`, print: `p${draw}`, ctm, clip: { kind: "none" }, abilities: { transform, remove: true, replace: true }, width: 8, height: 8, ref: null, mask: "none", filter: null };
}

function imageCtx(entry: unknown, over: Record<string, unknown> = {}) {
  const shape = { kind: "shape", shape: "rect", frame: { cx: 80, cy: 80, w: 20, h: 20, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1, fill: "#ffffff" };
  return {
    page: "p", selected: [], scale: 1, geometry: { box: [0, 0, 100, 100], userUnit: 1, rotation: 0 },
    layer: { getBoundingClientRect: () => ({ left: 0, top: 0 }), contains: () => true },
    items: [{ id: "s", obj: shape }],
    host: { objects: { select: () => {} } },
    images: { entry, edits: [], selected: null, box: [0, 0, 100, 100], rotation: 0, busy: false, ...over },
  } as unknown as GestureCtx;
}
// 쪽 (10..60, 10..60) 의 그림
const READY = { state: "ready", list: { draws: [imageInfo(0, [50, 0, 0, 50, 10, 10])] } };
const down = (x: number, y: number, target: FakeElement) => ({ clientX: x, clientY: y, pointerId: 1, shiftKey: false, target }) as unknown as PointerEvent;
const BASE = {} as never;

test("imagePress: 목록이 있으면 누른 점의 그림, 읽는 중·아직 안 읽음은 기다림, 실패·막힌 쪽·빈 곳은 null, 판정 중이면 받지 않음", async () => {
  const { imagePress } = await import("./object-gesture.ts");
  const at = { x: 30, y: 30 }, client = { x: 30, y: 70 };
  const img = (entry: unknown, over: Record<string, unknown> = {}) => ({ entry, edits: [], selected: null, box: [0, 0, 100, 100], rotation: 0, busy: false, ...over }) as never;
  assert.deepEqual(imagePress(img(READY), at, client, 1), { kind: "image", pointerId: 1, startClient: client, startPage: at, draw: 0, drag: { kind: "move" } });
  assert.equal(imagePress(img(READY), { x: 90, y: 90 }, client, 1), null);
  assert.deepEqual(imagePress(img({ state: "loading" }), at, client, 1), { kind: "image-wait", pointerId: 1, client, at });
  assert.equal(imagePress(img({ state: "idle" }), at, client, 1)?.kind, "image-wait");
  assert.equal(imagePress(img({ state: "error", retry: () => {} }), at, client, 1), null);
  assert.equal(imagePress(img({ state: "ready", list: { draws: READY.list.draws, block: "too-many" } }), at, client, 1), null);
  assert.deepEqual(imagePress(img(READY, { busy: true }), at, client, 1), { kind: "image-busy" });
  const none = { state: "ready", list: { draws: [imageInfo(0, [50, 0, 0, 50, 10, 10], "none")] } };
  assert.equal((imagePress(img(none), at, client, 1) as { drag: unknown }).drag, null, "옮길 수 없는 그림은 고르기만");
  assert.equal(imagePress(undefined, at, client, 1), null);
});

test("press 차례(D17): 개체가 그림보다 먼저, 그림이 글자보다 먼저, 고른 그림의 손잡이는 개체보다 먼저", async () => {
  const { press } = await import("./object-gesture.ts");
  // 화면 (30,70) = 쪽 (30,30): 그림 위 빈 곳·그림 위 글자
  assert.equal(press(imageCtx(READY), down(30, 70, new ElementCtor()), BASE)?.kind, "image");
  assert.equal(press(imageCtx(READY), down(30, 70, new ElementCtor({}, true)), BASE)?.kind, "image", "그림 위 글자는 그림");
  // 그림 밖 글자는 글자, 그림 밖 빈 곳은 영역 고르기
  assert.equal(press(imageCtx(READY), down(40, 10, new ElementCtor({}, true)), BASE)?.kind, "text");
  assert.equal(press(imageCtx(READY), down(95, 95, new ElementCtor()), BASE)?.kind, "gesture");
  // 개체(쪽 70..90) 위는 개체
  const obj = press(imageCtx(READY), down(80, 20, new ElementCtor()), BASE);
  assert.equal(obj?.kind, "gesture");
  // 고른 그림의 손잡이
  const h = press(imageCtx(READY, { selected: 0 }), down(80, 20, new ElementCtor({ "data-image-handle": "se" })), BASE);
  assert.deepEqual(h && h.kind === "image" ? [h.draw, h.drag] : null, [0, { kind: "resize", handle: "se" }]);
  const r = press(imageCtx(READY, { selected: 0 }), down(80, 20, new ElementCtor({ "data-image-handle": "rotate" })), BASE);
  assert.deepEqual(r && r.kind === "image" ? r.drag : null, { kind: "rotate" });
  assert.equal(press(imageCtx(READY, { selected: 0, busy: true }), down(80, 20, new ElementCtor({ "data-image-handle": "se" })), BASE)?.kind, "image-busy");
  // 목록을 읽는 중이면 그림 자리를 모른다 — 개체가 없는 곳은 기다림
  assert.equal(press(imageCtx({ state: "loading" }), down(30, 70, new ElementCtor()), BASE)?.kind, "image-wait");
});

test("finishClick: 빈 곳 클릭은 고른 그림도 푼다(Shift 영역 고르기는 그대로)", () => {
  const calls: unknown[] = [];
  const c = { page: "p", items: [], selected: [], images: { selected: 2 }, host: { objects: { select: () => {} }, drawn: { select: (s: unknown) => calls.push(s) } } } as unknown as GestureCtx;
  finishClick(c, { drag: { kind: "marquee" }, cycleFrom: null, additive: false } as unknown as Gesture);
  assert.deepEqual(calls, [null]);
  finishClick(c, { drag: { kind: "marquee" }, cycleFrom: null, additive: true } as unknown as Gesture);
  assert.deepEqual(calls, [null]);
});
