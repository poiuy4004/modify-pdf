// 과제 15: 텍스트 상자 흐름(text-flow.ts) — 가짜 엔진(layoutText)과 가짜 받기로 새 상자·고치기·끝내기·서식 바꾸기를 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageGeometry } from "../core/coords.ts";
import { frameCorners } from "../core/object-geometry.ts";
import type { TextObject } from "../core/objects.ts";
import type { EngineClient } from "../engine/client.ts";
import type { LayoutTextInput, TextMeasure } from "../engine/protocol.ts";
import { createObjectClipboard } from "./object-clipboard.ts";
import { createObjectEdit } from "./object-edit.ts";
import { createObjectIds } from "./object-ids.ts";
import { FontFetchError, type fetchFont } from "./font-io.ts";
import { createFontStore, type FontStore } from "./font-store.ts";
import { SIGNATURE_SHRUNK_TEXT, TextFlowError, createTextFlow } from "./text-flow.ts";
import { MAX_TEXT_BOX_CHARS } from "../core/limits.ts";
import { A4_GEOMETRY, allA4, openedStore, presentOf, text } from "./test-support/object-fixtures.ts";

const tick = () => new Promise((r) => setTimeout(r, 0));

interface Pending {
  readonly key: string;
  resolve(): void;
  fail(): void;
}

/** 받기를 시험이 끝낸다(auto 면 곧바로 받는다) */
function fonts(auto: boolean): { store: FontStore; pending: Pending[] } {
  const pending: Pending[] = [];
  const fetcher: typeof fetchFont = (file, _progress, signal) =>
    new Promise<Uint8Array>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(new FontFetchError("cancelled", "취소")));
      if (auto) return resolve(new Uint8Array([file.bytes % 251]));
      pending.push({ key: file.key, resolve: () => resolve(new Uint8Array([1])), fail: () => reject(new FontFetchError("network", "끊김")) });
    });
  return { store: createFontStore(fetcher), pending };
}

/** height 를 돌려주는 가짜 엔진(입력과 실은 글꼴 열쇠를 기록) */
function fakeEngine(height = 40, extra: Partial<TextMeasure> = {}) {
  const calls: { input: LayoutTextInput; fonts: string[] }[] = [];
  const engine = {
    layoutText: async (input: LayoutTextInput, f: Partial<Record<string, Uint8Array>>): Promise<TextMeasure> => {
      calls.push({ input, fonts: Object.keys(f).sort() });
      return { height, width: 10, lineCount: 2, fallbackChars: 0, missingChars: 0, ...extra };
    },
  } as unknown as EngineClient;
  return { engine, calls };
}

function setup(opts: { auto?: boolean; height?: number; geometryOf?: (p: string) => PageGeometry | undefined } = {}) {
  const store = openedStore();
  const geometryOf = opts.geometryOf ?? allA4;
  const objects = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf, now: () => 0 });
  const f = fonts(opts.auto ?? true);
  const { engine, calls } = fakeEngine(opts.height ?? 40);
  const flow = createTextFlow({ store, objects, engine, fonts: f.store, geometryOf });
  return { store, objects, fonts: f, engine, calls, flow };
}

const pastLen = (s: ReturnType<typeof openedStore>) => s.getState().doc!.history.past.length;
const topOf = (o: TextObject) => o.frame.cy + o.frame.h / 2;
const leftOf = (o: TextObject) => o.frame.cx - o.frame.w / 2;

test("begin: 누른 점이 위 왼쪽, 끈 너비 그대로, 기본 서식·각 0", () => {
  const { flow } = setup();
  const d = flow.begin("a:0", { x: 100, y: 700 }, 150)!;
  assert.equal(d.id, null);
  assert.equal(d.page, "a:0");
  assert.equal(d.text, "");
  assert.equal(d.base.frame.w, 150);
  assert.equal(d.base.frame.angle, 0);
  assert.equal(leftOf(d.base), 100);
  assert.equal(topOf(d.base), 700);
  assert.deepEqual([d.base.font, d.base.size, d.base.color, d.base.align, d.base.lineHeight, d.base.opacity], ["sans-400", 12, "#000000", "left", 1.4, 1]);
});

test("begin: 누르기만 하면 200pt, 쪽 오른쪽을 넘으면 쪽 끝까지(4pt 이상), 없는 쪽은 null", () => {
  const { flow } = setup({ geometryOf: (p) => (p === "zz" ? undefined : A4_GEOMETRY) });
  assert.equal(flow.begin("a:0", { x: 100, y: 700 }, null)!.base.frame.w, 200);
  assert.equal(flow.begin("a:0", { x: 500, y: 700 }, null)!.base.frame.w, 95);
  assert.equal(flow.begin("a:0", { x: 594, y: 700 }, null)!.base.frame.w, 4);
  assert.equal(flow.begin("a:0", { x: 100, y: 700 }, 1)!.base.frame.w, 4); // 끈 너비도 4pt 이상
  assert.equal(flow.begin("zz", { x: 100, y: 700 }, null), null);
});

test("begin: 돌린 쪽(90°)에서는 화면에서 똑바른 상자 — 개체 각 270, 보이는 위 왼쪽 꼭짓점 = 누른 점", () => {
  const rotated: PageGeometry = { ...A4_GEOMETRY, rotation: 90 };
  const { flow } = setup({ geometryOf: () => rotated });
  const at = { x: 300, y: 200 };
  const d = flow.begin("a:0", at, 120)!;
  assert.equal(d.base.frame.angle, 270);
  const tl = frameCorners(d.base.frame)[0]; // 로컬 왼쪽 위
  assert.ok(Math.abs(tl.x - at.x) < 1e-9 && Math.abs(tl.y - at.y) < 1e-9);
});

test("finish: 빈 글(공백만)이면 새 상자는 만들지 않는다", async () => {
  const { flow, store, calls } = setup();
  const d = flow.begin("a:0", { x: 100, y: 700 }, 150)!;
  await flow.finish({ ...d, text: "  \n\t " });
  assert.equal(pastLen(store), 0);
  assert.equal(calls.length, 0);
});

test("finish: 새 상자 — 높이 40 을 받으면 위 가장자리·왼쪽 그대로, add 한 번, 글꼴 둘(고른 것 + sans-400)을 싣는다", async () => {
  const { flow, store, calls } = setup({ height: 40 });
  const d = flow.begin("a:0", { x: 100, y: 700 }, 150)!;
  await flow.finish({ ...d, text: "가나다" });
  assert.equal(pastLen(store), 1);
  const objs = Object.values(presentOf(store).objects) as TextObject[];
  assert.equal(objs.length, 1);
  const o = objs[0]!;
  assert.equal(o.text, "가나다");
  assert.equal(o.frame.h, 40);
  assert.equal(topOf(o), 700);
  assert.equal(leftOf(o), 100);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]!.input, { text: "가나다", font: "sans-400", size: 12, lineHeight: 1.4, align: "left", width: 150 });
  assert.deepEqual(calls[0]!.fonts, ["sans-400"]);
});

test("finish: 고치던 상자 — 높이가 바뀌어도 위 가장자리 y 그대로, change 한 번. 글이 같으면 commit 없음", async () => {
  const { flow, store, objects, calls } = setup({ height: 40 });
  const id = objects.add("a:0", text("serif-700"))!;
  const before = presentOf(store).objects[id] as TextObject;
  const d = flow.edit(id)!;
  assert.equal(d.id, id);
  assert.equal(d.text, "안녕하세요");
  await flow.finish(d); // 그대로
  assert.equal(pastLen(store), 1);
  await flow.finish({ ...d, text: "안녕하세요\n반갑습니다" });
  assert.equal(pastLen(store), 2);
  const after = presentOf(store).objects[id] as TextObject;
  assert.equal(after.frame.h, 40);
  assert.equal(topOf(after), topOf(before));
  assert.equal(after.frame.cx, before.frame.cx);
  assert.deepEqual(calls.at(-1)!.fonts, ["sans-400", "serif-700"]);
});

test("finish: 고치던 상자를 비우면 지우기(이력 한 칸)", async () => {
  const { flow, store, objects } = setup();
  const id = objects.add("a:0", text())!;
  const d = flow.edit(id)!;
  await flow.finish({ ...d, text: "   " });
  assert.equal(pastLen(store), 2);
  assert.equal(Object.hasOwn(presentOf(store).objects, id), false);
});

test("finish: 글꼴이 아직 없으면 받은 뒤에(ready) commit 한다", async () => {
  const { flow, store, fonts: f } = setup({ auto: false });
  const d = flow.begin("a:0", { x: 100, y: 700 }, 150)!;
  const done = flow.finish({ ...d, text: "가" });
  await tick();
  assert.equal(pastLen(store), 0);
  assert.equal(f.store.state("sans-400").status, "loading");
  f.pending.find((p) => p.key === "sans-400")!.resolve();
  await done;
  assert.equal(pastLen(store), 1);
});

test("finish: 글꼴을 받지 못하면 commit 없이 TextFlowError(font)", async () => {
  const { flow, store, fonts: f } = setup({ auto: false });
  const d = flow.begin("a:0", { x: 100, y: 700 }, 150)!;
  const done = flow.finish({ ...d, text: "가" });
  await tick();
  f.pending[0]!.fail();
  await assert.rejects(done, (e: unknown) => e instanceof TextFlowError && e.reason === "font");
  assert.equal(pastLen(store), 0);
});

test("restyle: 받은 뒤에 바꾸고 높이를 다시 잰다(위 가장자리 고정). 받는 중 취소하면 상태 그대로", async () => {
  const { flow, store, objects, fonts: f } = setup({ auto: false, height: 30 });
  // sans-400 은 먼저 받아 둔다
  const warm = f.store.ensure("sans-400");
  f.pending[0]!.resolve();
  await warm;
  const id = objects.add("a:0", text("sans-400"))!;
  const before = presentOf(store).objects[id] as TextObject;
  const cancelled = flow.restyle([id], { font: "serif-700" }, false);
  await tick();
  assert.equal(f.store.state("serif-700").status, "loading");
  f.store.cancel("serif-700");
  await cancelled;
  assert.equal(presentOf(store).objects[id], before);
  assert.equal(pastLen(store), 1);
  const applied = flow.restyle([id], { font: "serif-700" }, false);
  await tick();
  f.pending.filter((p) => p.key === "serif-700").at(-1)!.resolve();
  await applied;
  const after = presentOf(store).objects[id] as TextObject;
  assert.equal(after.font, "serif-700");
  assert.equal(after.frame.h, 30);
  assert.equal(topOf(after), topOf(before));
  assert.equal(pastLen(store), 2);
});

test("restyle: 색은 다시 재지 않고 바로, 나중에 고른 글꼴이 먼저 고른(받는 중) 글꼴을 이긴다", async () => {
  const { flow, store, objects, fonts: f, calls } = setup({ auto: false });
  const warm = f.store.ensure("sans-400");
  f.pending[0]!.resolve();
  await warm;
  const id = objects.add("a:0", text("sans-400"))!;
  await flow.restyle([id], { color: "#e53935" }, false);
  assert.equal((presentOf(store).objects[id] as TextObject).color, "#e53935");
  assert.equal(calls.length, 0);
  const slow = flow.restyle([id], { font: "pen-400" }, false);
  await tick();
  const fast = flow.restyle([id], { font: "sans-400" }, false);
  await fast;
  f.pending.find((p) => p.key === "pen-400")!.resolve();
  await slow;
  assert.equal((presentOf(store).objects[id] as TextObject).font, "sans-400");
});

test("resizeWidth: 위 왼쪽 꼭짓점 고정, 높이는 엔진이 잰 값", async () => {
  const { flow, store, objects } = setup({ height: 55 });
  const id = objects.add("a:0", text("sans-400"))!;
  const before = presentOf(store).objects[id] as TextObject;
  await flow.resizeWidth(id, 300);
  const after = presentOf(store).objects[id] as TextObject;
  assert.equal(after.frame.w, 300);
  assert.equal(after.frame.h, 55);
  assert.equal(topOf(after), topOf(before));
  assert.equal(leftOf(after), leftOf(before));
});

test("measureMissing: 쓰는 중 찍지 못할 글자 수(엔진의 missingChars), 빈 글은 0", async () => {
  const store = openedStore();
  const objects = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0 });
  const { engine } = fakeEngine(20, { missingChars: 3 });
  const flow = createTextFlow({ store, objects, engine, fonts: fonts(true).store, geometryOf: allA4 });
  const d = flow.begin("a:0", { x: 10, y: 700 }, 100)!;
  assert.equal(await flow.measureMissing({ ...d, text: "☐☑✔" }), 3);
  assert.equal(await flow.measureMissing({ ...d, text: "" }), 0);
});

// 과제 15 브라우저 확인: 받기에 실패한 뒤 글을 쓰다 멈출 때마다(300ms — 찍지 못할 글자 재기) 글꼴을 다시 받았다(4.6MB 씩).
// 쓰는 중 재기는 실패한 글꼴을 다시 받지 않는다 — 다시 받기는 사용자가 [다시 시도]·끝내기로 시작한다.
test("measure: 받기에 실패한 글꼴은 다시 받지 않고 null(쓰는 중 자동 재기가 내려받기를 되풀이하지 않는다)", async () => {
  const { flow, fonts: f } = setup({ auto: false });
  const d = flow.begin("a:0", { x: 10, y: 700 }, 100)!;
  const first = f.store.ensure("sans-400");
  f.pending.shift()!.fail();
  assert.equal(await first, false);
  assert.equal(f.store.state("sans-400").status, "failed");
  const hang = new Promise((r) => setTimeout(() => r("받는 중에 멈춤"), 50));
  const m = flow.measure({ ...d, text: "가" });
  assert.equal(f.pending.length, 0, "새 받기를 시작하지 않았다");
  assert.equal(await Promise.race([m, hang]), null);
  assert.equal(await Promise.race([flow.measureMissing({ ...d, text: "가나" }), hang]), 0);
  for (const p of f.pending.splice(0)) p.fail(); // RED 일 때 남은 받기를 끝내 시험이 멈추지 않게
});

test("I2 warm: 대체 글꼴을 받은 뒤 엔진에 한 글자 배치를 한 번 보내 글꼴 풀기를 미리 한다(두 번째부터는 보내지 않는다)", async () => {
  const { flow, calls } = setup();
  await flow.warm();
  await flow.warm();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0]!.fonts, ["sans-400"]);
});

test("I2 warm: 대체 글꼴을 받지 못하면 보내지 않고 조용히 끝난다(다음에 다시 해 본다)", async () => {
  const s = setup({ auto: false });
  const p = s.flow.warm();
  await tick();
  s.fonts.pending.shift()!.fail();
  await p;
  assert.equal(s.calls.length, 0);
  const q = s.flow.warm();
  await tick();
  s.fonts.pending.shift()!.resolve();
  await q;
  assert.equal(s.calls.length, 1);
});

test("I2 warm(과제 15 재검토 새 지적 3): 엔진 배치가 실패해도(워커 오류) 조용히 끝나고, 다음 warm 이 다시 보낸다 — 실패한 데우기를 기억해 두지 않는다", async () => {
  const s = setup();
  const real = s.engine.layoutText.bind(s.engine);
  let fail = true;
  s.engine.layoutText = ((...a: Parameters<typeof real>) => (fail ? Promise.reject(new Error("워커 오류")) : real(...a))) as typeof real;
  await s.flow.warm();
  assert.equal(s.calls.length, 0);
  fail = false;
  await s.flow.warm();
  assert.equal(s.calls.length, 1, "다시 데웠다");
  await s.flow.warm();
  assert.equal(s.calls.length, 1, "성공한 뒤에는 다시 보내지 않는다");
});

test("M3: 값이 그대로인 서식 바꾸기(색 고르기 창을 같은 색으로 닫음 등)는 이력 칸을 만들지 않는다", async () => {
  const { flow, store, objects } = setup();
  const id = objects.add("a:0", text("sans-400"))!;
  const color = (presentOf(store).objects[id] as TextObject).color;
  const before = pastLen(store);
  await flow.restyle([id], { color }, false, { key: `prop:${id}:color:live1`, hold: true });
  await flow.restyle([id], { color, align: (presentOf(store).objects[id] as TextObject).align }, false);
  assert.equal(pastLen(store), before);
});

test("M4·M5: 끝내기도 제어·방향 문자를 지우고 탭을 공백으로, 상한을 넘는 글은 잘라 넣는다(입력 칸을 거치지 않은 길도 막는다)", async () => {
  const { flow, store, calls } = setup();
  const d = flow.begin("a:0", { x: 100, y: 700 }, 150)!;
  await flow.finish({ ...d, text: "가\u202e나\t다\u0000" });
  const added = Object.values(presentOf(store).objects)[0] as TextObject;
  assert.equal(added.text, "가나 다");
  assert.equal(calls[0]!.input.text, "가나 다");
  const e = flow.begin("a:0", { x: 100, y: 500 }, 150)!;
  await flow.finish({ ...e, text: "x".repeat(MAX_TEXT_BOX_CHARS + 5) });
  const long = Object.values(presentOf(store).objects).find((o) => o !== added) as TextObject;
  assert.equal(long.text.length, MAX_TEXT_BOX_CHARS);
});

test("M4: 제어 문자뿐인 글은 빈 글로 본다(상자를 만들지 않는다)", async () => {
  const { flow, store } = setup();
  const d = flow.begin("a:0", { x: 100, y: 700 }, 150)!;
  await flow.finish({ ...d, text: "\u202e\u0000\u200f" });
  assert.equal(pastLen(store), 0);
});

/** layoutText 를 시험이 끝내는 엔진(높이 = 줄 간격 × 글자 크기 × 10 — 서식이 높이에 드러난다) */
function gatedEngine() {
  const calls: { input: LayoutTextInput; release(): void }[] = [];
  const engine = {
    layoutText: (input: LayoutTextInput): Promise<TextMeasure> =>
      new Promise((resolve) => {
        const m = { height: input.lineHeight * input.size * 10, width: 10, lineCount: 1, fallbackChars: 0, missingChars: 0 };
        calls.push({ input, release: () => resolve(m) });
      }),
  } as unknown as EngineClient;
  return { engine, calls };
}

function gatedSetup() {
  const store = openedStore();
  const objects = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0 });
  const f = fonts(true);
  const { engine, calls } = gatedEngine();
  const flow = createTextFlow({ store, objects, engine, fonts: f.store, geometryOf: allA4 });
  return { store, objects, calls, flow };
}

test("M7(M11): 줄 간격을 바꾸면 다시 재 높이가 바뀐다(위 가장자리 고정)", async () => {
  const s = gatedSetup();
  const gid = s.objects.add("a:0", text("sans-400"))!;
  const top = topOf(presentOf(s.store).objects[gid] as TextObject);
  const p = s.flow.restyle([gid], { lineHeight: 2 }, false);
  await tick();
  assert.equal(s.calls.length, 1, "다시 잰다");
  assert.equal(s.calls[0]!.input.lineHeight, 2);
  s.calls[0]!.release();
  await p;
  const after = presentOf(s.store).objects[gid] as TextObject;
  assert.equal(after.frame.h, 2 * 12 * 10);
  assert.equal(topOf(after), top);
});

test("M7(M18): 끝내기가 재는 동안 패널이 같은 상자의 서식을 바꾸면 바뀐 서식으로 다시 재 넣는다", async () => {
  const s = gatedSetup();
  const id = s.objects.add("a:0", text("sans-400"))!;
  const d = s.flow.edit(id)!;
  const done = s.flow.finish({ ...d, text: "고친 글" });
  await tick();
  assert.equal(s.calls.length, 1);
  assert.ok(s.objects.change({ [id]: { ...(presentOf(s.store).objects[id] as TextObject), size: 20 } }));
  s.calls[0]!.release();
  await tick();
  assert.equal(s.calls.length, 2, "바뀐 서식으로 다시 잰다");
  assert.equal(s.calls[1]!.input.size, 20);
  s.calls[1]!.release();
  await done;
  const after = presentOf(s.store).objects[id] as TextObject;
  assert.deepEqual([after.text, after.size, after.frame.h], ["고친 글", 20, 1.4 * 20 * 10]);
});

test("M7(M19): 서식 바꾸기가 재는 동안 다른 길로 바뀐 개체는 덮어쓰지 않는다", async () => {
  const s = gatedSetup();
  const id = s.objects.add("a:0", text("sans-400"))!;
  const p = s.flow.restyle([id], { size: 30 }, false);
  await tick();
  assert.equal(s.calls.length, 1);
  assert.ok(s.objects.change({ [id]: { ...(presentOf(s.store).objects[id] as TextObject), color: "#ff0000" } }));
  s.calls[0]!.release();
  await p;
  const after = presentOf(s.store).objects[id] as TextObject;
  assert.deepEqual([after.color, after.size], ["#ff0000", 12]);
});

test("글자 서명(signature: true)을 두 번 눌러 고치거나 서식·너비를 바꿔도 서명 표시가 남는다(과제 17 수정 1회차)", async () => {
  const { flow, store, objects } = setup({ height: 40 });
  const id = objects.add("a:0", { ...text("pen-400"), signature: true })!;
  const sig = () => (presentOf(store).objects[id] as TextObject).signature;
  const d = flow.edit(id)!;
  await flow.finish({ ...d, text: "홍길동 고침" });
  assert.equal((presentOf(store).objects[id] as TextObject).text, "홍길동 고침");
  assert.equal(sig(), true, "고치기");
  await flow.restyle([id], { color: "#ff0000" }, false);
  assert.equal(sig(), true, "서식");
  await flow.resizeWidth(id, 300);
  assert.equal(sig(), true, "너비");
});

// ── 과제 17 수정 2회차: 글자 서명은 한 줄 서명 상자(잰 너비 + 여유 2pt, 잰 높이) ──

/** 글자 크기에 비례하는 가짜 엔진: 너비 = 글자 수 × size × 0.5, 높이 = 줄 수 × size × lineHeight(상자 너비로 꺾는다) */
function proportional() {
  const calls: LayoutTextInput[] = [];
  const engine = {
    layoutText: async (input: LayoutTextInput): Promise<TextMeasure> => {
      calls.push(input);
      const one = input.text.length * input.size * 0.5;
      const lines = Math.max(1, Math.ceil(one / input.width));
      return { width: Math.min(one, input.width), height: lines * input.size * input.lineHeight, lineCount: lines, fallbackChars: 0, missingChars: 0 };
    },
  } as unknown as EngineClient;
  const store = openedStore();
  const objects = createObjectEdit(store, { ids: createObjectIds(), clipboard: createObjectClipboard(), geometryOf: allA4, now: () => 0 });
  const notes: string[] = [];
  const flow = createTextFlow({ store, objects, engine, fonts: fonts(true).store, geometryOf: allA4, notify: (t) => void notes.push(t) });
  return { store, objects, flow, calls, notes };
}
const signatureBox = (): TextObject => ({
  kind: "text", frame: { cx: 300, cy: 400, w: 50, h: 44.8, angle: 0 }, opacity: 1, text: "abc", font: "pen-400", size: 32, color: "#000000",
  align: "left", lineHeight: 1.4, signature: true,
}); // 잰 너비 48 + 여유 2

test("글자 서명 고치기: 글이 길어지면 줄을 꺾지 않고 상자가 자란다(잰 너비 + 2), 왼위 고정, 줄바꿈은 공백", async () => {
  const { flow, store, objects, calls } = proportional();
  const id = objects.add("a:0", signatureBox())!;
  const before = presentOf(store).objects[id] as TextObject;
  await flow.finish({ ...flow.edit(id)!, text: "abcdefghij\nkl" });
  const after = presentOf(store).objects[id] as TextObject;
  assert.equal(after.text, "abcdefghij kl");
  assert.equal(calls.at(-1)!.width, 100_000, "한 줄로 잰다");
  assert.equal(after.frame.w, 13 * 16 + 2);
  assert.equal(after.frame.h, 44.8);
  const tl = (o: TextObject) => [o.frame.cx - o.frame.w / 2, o.frame.cy + o.frame.h / 2];
  assert.deepEqual(tl(after), tl(before));
});

test("글자 서명 글자 크기 칸: 상자가 따라간다(왼위 고정, 한 줄)", async () => {
  const { flow, store, objects } = proportional();
  const id = objects.add("a:0", signatureBox())!;
  await flow.restyle([id], { size: 64 }, false);
  const o = presentOf(store).objects[id] as TextObject;
  assert.deepEqual([o.size, o.frame.w, o.frame.h], [64, 96 + 2, 89.6]);
  assert.equal(o.frame.cx - o.frame.w / 2, 300 - 25);
});

test("글자 서명 손잡이 확정(reflow): 손잡이 맞은편 고정, 상자 = 잰 너비 + 2·잰 높이, 이력 한 칸", async () => {
  const { flow, store, objects } = proportional();
  const id = objects.add("a:0", signatureBox())!;
  const past = pastLen(store);
  const o = presentOf(store).objects[id] as TextObject;
  // 끄는 동안 덧그리기가 만든 값(글자 64, 상자 98×89.6, 오른쪽 아래 고정 — nw 손잡이)
  const dragged: TextObject = { ...o, size: 64, frame: { cx: 325 - 49, cy: 377.6 + 44.8, w: 98, h: 89.6, angle: 0 } };
  await flow.reflow(id, dragged, "nw");
  const after = presentOf(store).objects[id] as TextObject;
  assert.equal(pastLen(store), past + 1);
  assert.deepEqual([after.size, after.frame.w, after.frame.h], [64, 98, 89.6]);
  assert.ok(Math.abs(after.frame.cx + after.frame.w / 2 - 325) < 1e-9 && Math.abs(after.frame.cy - after.frame.h / 2 - 377.6) < 1e-9, "오른쪽 아래 고정");
});

test("보통 텍스트 상자는 과제 15 규칙 그대로: 상자 너비로 꺾어 재고 너비는 그대로", async () => {
  const { flow, store, objects, calls } = proportional();
  const { signature: _s, ...plain } = signatureBox();
  const id = objects.add("a:0", plain)!;
  await flow.finish({ ...flow.edit(id)!, text: "abcdefghij" });
  const o = presentOf(store).objects[id] as TextObject;
  assert.equal(calls.at(-1)!.width, 50);
  assert.equal(o.frame.w, 50);
  assert.equal(o.frame.h, 4 * 32 * 1.4);
});

// ── 과제 17 수정 3회차(재검토 I2): 글자 서명은 쪽 밖으로 자라지 않는다(A4 595×842) ──
const cornersInside = (o: TextObject) =>
  frameCorners(o.frame).every((p) => p.x >= -1e-6 && p.y >= -1e-6 && p.x <= 595 + 1e-6 && p.y <= 842 + 1e-6);

test("글자 서명 고치기: 60자로 길어져 쪽보다 넓으면 글자 크기를 줄여 쪽 안에 두고 한 번 알린다", async () => {
  const { flow, store, objects, notes } = proportional();
  const id = objects.add("a:0", signatureBox())!;
  await flow.finish({ ...flow.edit(id)!, text: "a".repeat(60) });
  const o = presentOf(store).objects[id] as TextObject;
  assert.ok(cornersInside(o), `상자 ${JSON.stringify(o.frame)}`);
  assert.ok(Math.abs(o.size - (32 * 593) / 960) < 1e-9, `글자 ${o.size}`);
  assert.deepEqual(notes, [SIGNATURE_SHRUNK_TEXT]);
});

test("글자 서명 글자 크기 칸 400 → 쪽 안으로 줄이고 알릴 글을 돌려준다(패널이 알린다), 손잡이 확정도 쪽 안", async () => {
  const { flow, store, objects, notes } = proportional();
  const id = objects.add("a:0", signatureBox())!;
  assert.equal(await flow.restyle([id], { size: 400 }, false), SIGNATURE_SHRUNK_TEXT);
  let o = presentOf(store).objects[id] as TextObject;
  assert.ok(cornersInside(o) && o.size < 400, `크기 ${o.size}`);
  assert.equal(await flow.restyle([id], { color: "#ff0000" }, false), null, "줄이지 않으면 null");
  assert.deepEqual(notes, [], "restyle 은 notify 하지 않는다");
  const big: TextObject = { ...o, size: 400, frame: { ...o.frame, w: 602, h: 560 } }; // 잰 너비 600 + 2 > 595
  await flow.reflow(id, big, "se");
  o = presentOf(store).objects[id] as TextObject;
  assert.ok(cornersInside(o), "손잡이 확정");
  assert.deepEqual(notes, [SIGNATURE_SHRUNK_TEXT], "손잡이 확정은 notify");
});

test("reflow 는 손잡이 맞은편을 지킨다 — 잰 너비가 끈 너비와 달라도(변이 T4: 손잡이를 무시하면 잡힌다)", async () => {
  const { flow, store, objects } = proportional();
  const id = objects.add("a:0", signatureBox())!;
  const o = presentOf(store).objects[id] as TextObject;
  // 끈 상자는 120×80 이지만 글자 48 → 잰 너비 3×48×0.5 = 72 → 상자 74×67.2. ne 손잡이면 왼아래(sw)가 고정(왼위 고정이면 아래 변이 움직인다)
  const dragged: TextObject = { ...o, size: 48, frame: { ...o.frame, cx: 275 + 60, w: 120, h: 80, cy: 377.6 + 40 } };
  await flow.reflow(id, dragged, "ne");
  const after = presentOf(store).objects[id] as TextObject;
  assert.equal(after.frame.w, 74);
  assert.ok(Math.abs(after.frame.cx - after.frame.w / 2 - 275) < 1e-9 && Math.abs(after.frame.cy - after.frame.h / 2 - 377.6) < 1e-9, "왼아래 고정");
});

test("restyle 재는 단계의 엇갈림: 먼저 보낸 글자 크기(20)의 재기가 나중 것(30)보다 먼저 끝나도 나중에 고른 값이 이긴다(최종 검토 A2.M6 — 변이 A19)", async () => {
  const s = gatedSetup();
  const id = s.objects.add("a:0", text("sans-400"))!;
  const first = s.flow.restyle([id], { size: 20 }, false);
  await tick();
  const second = s.flow.restyle([id], { size: 30 }, false);
  await tick();
  assert.equal(s.calls.length, 2);
  s.calls[0]!.release(); // 낡은 요청의 재기가 먼저 끝난다
  await first;
  s.calls[1]!.release();
  await second;
  assert.equal((presentOf(s.store).objects[id] as TextObject).size, 30);
});

test("reflow: 재는 동안 다른 길로 바뀐 개체는 덮어쓰지 않는다 — 그쪽이 이긴다(최종 검토 A2.M6 — 변이 A17)", async () => {
  const s = gatedSetup();
  const id = s.objects.add("a:0", text("sans-400"))!;
  const o = presentOf(s.store).objects[id] as TextObject;
  const p = s.flow.reflow(id, { ...o, frame: { ...o.frame, w: o.frame.w + 50 } });
  await tick();
  assert.equal(s.calls.length, 1);
  assert.ok(s.objects.change({ [id]: { ...o, color: "#ff0000" } }));
  s.calls[0]!.release();
  await p;
  const after = presentOf(s.store).objects[id] as TextObject;
  assert.deepEqual([after.color, after.frame.w], ["#ff0000", o.frame.w]);
});

test("UserUnit 이 큰 쪽(2·3.01·10)에도 텍스트 상자를 넣는다 — 글자 크기는 쪽 단위 범위로 죈다(선 굵기와 같은 규칙, 최종 검토 A2.M1)", async () => {
  for (const userUnit of [2, 3.01, 10]) {
    const geometryOf = () => ({ ...A4_GEOMETRY, userUnit });
    const { flow, store } = setup({ geometryOf });
    const d = flow.begin("a:0", { x: 10, y: 400 }, null)!;
    assert.ok(d !== null, `u ${userUnit}: 상자 시작`);
    assert.equal(d.base.size, Math.max(4, 12 / userUnit), `u ${userUnit}: 쪽 단위 글자 크기`);
    await flow.finish({ ...d, text: "가나다" });
    const added = Object.values(presentOf(store).objects).filter((o) => o.kind === "text");
    assert.equal(added.length, 1, `u ${userUnit}: 넣었다`);
  }
});

test("폭 0 글자(U+200B·200C·2060·FEFF·이체 선택자)뿐인 글은 빈 글로 본다 — 엔진이 찍지 않아 보이지 않는 상자가 남지 않게(최종 검토 A2.M10)", async () => {
  const { flow, store, calls } = setup();
  const d = flow.begin("a:0", { x: 100, y: 700 }, 150)!;
  await flow.finish({ ...d, text: "​ ‌⁠﻿️" });
  assert.equal(pastLen(store), 0);
  assert.equal(calls.length, 0);
  assert.equal(await flow.measureMissing({ ...d, text: "‌" }), 0);
});
