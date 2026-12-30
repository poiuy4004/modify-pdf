// 세션의 그림 요청(5단계 A): 목록(과제 2 — 계획 D9, 개정 1 D2′: 목록·쪽 까닭 셋·모양 검사)과 판정(과제 3 — 계획 D10, 개정 1 D10′·D12′:
// 받음·지문 거절·글 패치와 겹침, 다른 곳의 그리기, 글 판정 요청의 image-overlap, 사용자 글꼴 글 편집이 있는 쪽, 오류의 image 필드).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, type PDFDocument } from "@cantoo/pdf-lib";
import type { ImageDrawList } from "../core/image-draw-info.ts";
import { IMAGE_DRAWS_LIMIT } from "../core/image-edit-limits.ts";
import { Q_DEPTH_LIMIT } from "./line-limits.ts";
import type { EngineRequest, EngineResponse } from "./protocol.ts";
import { EngineError } from "./errors.ts";
import { LineShelf } from "./line-shelf.ts";
import { createSession } from "./session.ts";
import { patchesClash } from "./image-edit-overlap.ts";
import { imagePatchesFor } from "./image-edit-page.ts";
import { computeLines } from "./line-requests.ts";
import type { Patch } from "./line-patch.ts";
import { fontBytes } from "./test-support/fonts.ts";
import { lineDoc, nodeCMaps, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { lineSession } from "./test-support/line-session.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";

const IMG = { kind: "image" } as const;

/** 쪽마다 내용을 받아 세션을 연다(그림 Im0) */
async function opened(contents: readonly string[], tweak?: (doc: PDFDocument) => void) {
  const doc = await buildSynthetic({ pages: contents.map((content) => ({ content, uses: ["Im0"] })), xobjects: { Im0: IMG } });
  tweak?.(doc);
  return lineSession(await doc.save({ useObjectStreams: false }));
}
const listIn = (r: EngineResponse): ImageDrawList => {
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal((r as { type: string }).type, "image-draws");
  return (r as unknown as { result: ImageDrawList }).result;
};

test("쪽의 그림 목록을 답한다", async () => {
  const { ask } = await opened(["q 50 0 0 30 10 20 cm /Im0 Do Q", "q 0 0 40 40 re W n 50 0 0 30 10 20 cm /Im0 Do Q /Im0 Do"]);
  const first = listIn(await ask({ type: "image-draws", sourceId: "a", index: 0 }));
  assert.equal(first.block, undefined);
  assert.deepEqual(first.draws.map((d) => [d.draw, d.name, d.ctm, d.abilities.transform]), [[0, "Im0", [50, 0, 0, 30, 10, 20], "free"]]);
  const second = listIn(await ask({ type: "image-draws", sourceId: "a", index: 1 }));
  assert.deepEqual(second.draws.map((d) => [d.draw, d.abilities.why]), [[0, "partial-clip"], [1, undefined]]);
});

test("깨진 내용은 unreadable", async () => {
  const { ask } = await opened(["/Im0 Do (unclosed"]);
  assert.deepEqual(listIn(await ask({ type: "image-draws", sourceId: "a", index: 0 })), { draws: [], block: "unreadable" });
});

test("q 중첩이 너무 깊으면 unreadable", async () => {
  const { ask } = await opened([`/Im0 Do ${"q ".repeat(Q_DEPTH_LIMIT + 1)}`]);
  assert.deepEqual(listIn(await ask({ type: "image-draws", sourceId: "a", index: 0 })), { draws: [], block: "unreadable" });
});

test("같은 쪽 객체가 두 자리면 duplicate-page", async () => {
  const { ask } = await opened(["/Im0 Do", "/Im0 Do"], (doc) => {
    const kids = doc.catalog.lookup(PDFName.of("Pages"), PDFDict).lookup(PDFName.of("Kids"), PDFArray);
    kids.set(1, kids.get(0));
  });
  assert.deepEqual(listIn(await ask({ type: "image-draws", sourceId: "a", index: 0 })), { draws: [], block: "duplicate-page" });
});

/** 쪽마다 내용을 받아 선반을 준 세션을 연다(그림 Im0) — 선반이 든 쪽 모형 수를 보려고 */
async function openedWith(contents: readonly string[], tweak?: (doc: PDFDocument) => void) {
  const doc = await buildSynthetic({ pages: contents.map((content) => ({ content, uses: ["Im0"] })), xobjects: { Im0: IMG } });
  tweak?.(doc);
  const bytes = await doc.save({ useObjectStreams: false });
  const shelf = new LineShelf(nodeCMaps);
  const s = createSession({ now: () => new Date(0), lines: shelf });
  let id = 0;
  const ask = async (r: Record<string, unknown>): Promise<EngineResponse> => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  assert.equal((await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer })).ok, true);
  return { ask, shelf };
}
const twoPlaces = (doc: PDFDocument): void => {
  const kids = doc.catalog.lookup(PDFName.of("Pages"), PDFDict).lookup(PDFName.of("Kids"), PDFArray);
  kids.set(1, kids.get(0));
};

// 성능 후속(스펙 9.2): 목록과 글 편집 없는 판정은 쪽 까닭 duplicate-page 만 보면 되므로 그 쪽의 글 모형(PageModel)을 만들지 않는다
test("image-draws·글 편집 없는 image-judge 는 쪽 글 모형을 만들지 않는다(같은 목록·판정)", async () => {
  const { ask, shelf } = await openedWith(["q 50 0 0 30 10 20 cm /Im0 Do Q", "/Im0 Do"]);
  const list = listIn(await ask({ type: "image-draws", sourceId: "a", index: 0 }));
  assert.deepEqual(list.draws.map((d) => [d.draw, d.name, d.ctm]), [[0, "Im0", [50, 0, 0, 30, 10, 20]]]);
  const remove = { draw: 0, print: list.draws[0]!.print, removed: true };
  const r = await ask({ type: "image-judge", sourceId: "a", index: 0, lines: [], images: [remove], target: 0, others: [], order: [0, 1] });
  assert.deepEqual((r as unknown as { result: unknown }).result, { ok: true, sharedElsewhere: true });
  assert.equal(shelf.held, 0);
});

test("같은 쪽 객체가 두 자리면 쪽 글 모형 없이도 duplicate-page·판정 print", async () => {
  const { ask, shelf } = await openedWith(["/Im0 Do", "/Im0 Do"], twoPlaces);
  assert.deepEqual(listIn(await ask({ type: "image-draws", sourceId: "a", index: 1 })), { draws: [], block: "duplicate-page" });
  const r = await ask({ type: "image-judge", sourceId: "a", index: 0, lines: [], images: [{ draw: 0, print: "0000000000000000", removed: true }], target: 0, others: [], order: [0] });
  assert.deepEqual((r as unknown as { result: unknown }).result, { ok: false, why: "print" });
  assert.equal(shelf.held, 0);
});

test("그리기가 상한을 넘으면 too-many", async () => {
  const { ask } = await opened(["/Im0 Do ".repeat(IMAGE_DRAWS_LIMIT + 1)]);
  assert.deepEqual(listIn(await ask({ type: "image-draws", sourceId: "a", index: 0 })), { draws: [], block: "too-many" });
});

test("모양 검사: 원본 번호·쪽 번호가 틀리면 오류, 없는 원본은 source-missing", async () => {
  const { ask } = await opened(["/Im0 Do"]);
  for (const bad of [{ sourceId: 1, index: 0 }, { sourceId: "a", index: -1 }, { sourceId: "a", index: 1.5 }, { sourceId: "a", index: 9 }]) {
    const r = await ask({ type: "image-draws", ...bad });
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.equal((r as { error: { code: string } }).error.code, "internal");
  }
  const missing = await ask({ type: "image-draws", sourceId: "zz", index: 0 });
  assert.equal(missing.ok, false);
  assert.equal((missing as { error: { code: string } }).error.code, "source-missing");
});

// ---- 판정(image-judge — 과제 3) ----

type Judge = { ok: true; sharedElsewhere: boolean } | { ok: false; why: string };
const judgeIn = (r: EngineResponse): Judge => {
  assert.equal(r.ok, true, JSON.stringify(r));
  return (r as unknown as { result: Judge }).result;
};
const errCode = (r: EngineResponse): string | false => !r.ok && r.error.code;
/** 판정 요청 몸(빠진 필드는 빈 값으로) */
const body = (images: readonly unknown[], target: number, more: Record<string, unknown> = {}) =>
  ({ type: "image-judge", sourceId: "a", index: 0, lines: [], images, target, others: [], order: [0], ...more });

test("image-judge: 받음 — 옮기기는 sharedElsewhere 를 세지 않고, 지우기·갈기는 상태의 쪽 차례에서 남은 그리기를 센다", async () => {
  const { ask } = await opened(["q 50 0 0 30 10 20 cm /Im0 Do Q", "/Im0 Do"]);
  const [d0] = listIn(await ask({ type: "image-draws", sourceId: "a", index: 0 })).draws;
  const [d1] = listIn(await ask({ type: "image-draws", sourceId: "a", index: 1 })).draws;
  const move = { draw: 0, print: d0!.print, delta: [1, 0, 0, 1, 5, 0] };
  assert.deepEqual(judgeIn(await ask(body([move], 0, { order: [0, 1] }))), { ok: true, sharedElsewhere: false });
  const remove = { draw: 0, print: d0!.print, removed: true };
  assert.deepEqual(judgeIn(await ask(body([remove], 0, { order: [0, 1] }))), { ok: true, sharedElsewhere: true });
  assert.deepEqual(judgeIn(await ask(body([remove], 0, { order: [0] }))), { ok: true, sharedElsewhere: false }); // 둘째 쪽을 지운 상태
  const elsewhere = [{ index: 1, images: [{ draw: 0, print: d1!.print, removed: true }] }];
  assert.deepEqual(judgeIn(await ask(body([remove], 0, { order: [0, 1], others: elsewhere }))), { ok: true, sharedElsewhere: false });
  const replace = { draw: 0, print: d0!.print, replacement: { asset: "x", width: 2, height: 1, fitRotation: 0 } };
  assert.deepEqual(judgeIn(await ask(body([replace], 0, { order: [0, 1] }))), { ok: true, sharedElsewhere: true });
});

test("image-judge: 지문이 다르면 print, 능력 밖 변환이면 transform, 클립 밖이면 outside-clip", async () => {
  const { ask } = await opened(["q 50 0 0 30 10 20 cm /Im0 Do Q", "q 0 0 100 100 re W n 50 0 0 30 10 20 cm /Im0 Do Q", "q 50 10 0 30 10 20 cm /Im0 Do Q"]);
  const printOf = async (index: number) => listIn(await ask({ type: "image-draws", sourceId: "a", index })).draws[0]!.print;
  assert.deepEqual(judgeIn(await ask(body([{ draw: 0, print: "0000000000000000", removed: true }], 0))), { ok: false, why: "print" });
  assert.deepEqual(judgeIn(await ask(body([{ draw: 0, print: await printOf(1), delta: [1, 0, 0, 1, 80, 0] }], 0, { index: 1 }))), { ok: false, why: "outside-clip" });
  assert.deepEqual(judgeIn(await ask(body([{ draw: 0, print: await printOf(2), delta: [2, 0, 0, 2, 0, 0] }], 0, { index: 2 }))), { ok: false, why: "transform" });
});

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 32, 126);

/** 글(F1)과 그림(Im0 — 1×1)이 있는 쪽의 세션. lines 를 주면 그 선반으로 */
async function textImage(content: string, lines?: LineShelf) {
  const doc = await lineDoc([content], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const ctx = doc.context;
  const img = ctx.register(ctx.stream(Uint8Array.of(0), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  doc.getPage(0).node.Resources()!.set(PDFName.of("XObject"), ctx.obj({ Im0: img }));
  const bytes = await doc.save({ useObjectStreams: false });
  const s = createSession({ now: () => new Date(0), ...(lines !== undefined ? { lines } : { loadCMap: nodeCMaps }) });
  let id = 0;
  const ask = async (r: Record<string, unknown>): Promise<EngineResponse> => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  assert.equal((await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer })).ok, true);
  const info = await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] });
  const print = (info as unknown as { result: { lines: { print: string }[] } }).result.lines[0]!.print;
  const draw = listIn(await ask({ type: "image-draws", sourceId: "a", index: 0 })).draws[0]!;
  return { ask, print, draw };
}

// 글 안 그림(BT…ET 안의 Do)은 갈 수 없다(과제 3 조정자 판정 — 맞춤 F 가 글 객체 안에 q/cm/Q 를 끼우게 된다). 지우기는 된다
const IN_TEXT_PAGE = "BT /F1 10 Tf 100 700 Td /Im0 Do(ABA) Tj ET";
// 글 밖 정사각형 자리(50×50)의 그림 — 1×1 갈기의 맞춤 F 는 맞춤 회전(fitRotation) 0 에서만 항등이다(90° 등에서는 앞 끼움과 `Do` 뒤 \nQ 가 생긴다)
const SQUARE_PAGE = "q 50 0 0 50 300 300 cm /Im0 Do Q BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET";

test("image-judge: 글 안 그림의 갈기는 replace 로 거절하고, 지우기는 서식 글 편집과 함께 받는다", async () => {
  const { ask, print, draw } = await textImage(IN_TEXT_PAGE);
  assert.equal(draw.abilities.replace, false);
  const lines = [{ line: 0, print, text: "ABA", format: { bold: true } }];
  assert.deepEqual(judgeIn(await ask(body([{ draw: 0, print: draw.print, replacement: { asset: "x", width: 2, height: 1, fitRotation: 0 } }], 0, { lines }))), { ok: false, why: "replace" });
  assert.deepEqual(judgeIn(await ask(body([{ draw: 0, print: draw.print, removed: true }], 0, { lines }))), { ok: true, sharedElsewhere: false });
});

/** 세션이 연 선반(시험이 computeLines·imagePatchesFor 를 직접 부른다)과 줄 지문들 */
async function shelfOf(content: string) {
  const shelf = new LineShelf(nodeCMaps);
  const s = await textImage(content, shelf);
  const info = await s.ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] });
  const prints = (info as unknown as { result: { lines: { print: string }[] } }).result.lines.map((l) => l.print);
  return { ...s, lines: shelf.peek("a")!, prints };
}
const near = (p: Patch): [number, number, string] => [p.start, p.end, new TextDecoder().decode(p.bytes)];

test("D12′: computeLines 에 그림 패치를 주면 겹치는 편집만 image-overlap 으로 빼고 다시 계산한다(주지 않으면 지금과 같다)", async () => {
  const { lines, prints } = await shelfOf(SQUARE_PAGE);
  const edits = [{ line: 0, print: prints[0]!, text: "ABA", format: { bold: true as const } }, { line: 1, print: prints[1]!, text: "A" }];
  const plain = (await computeLines(lines, 0, edits)).result!;
  assert.deepEqual(plain.outcomes.map((o) => o.ok), [true, true]);
  // 글 계획 패치(둘째 줄 지움)에 닿는 가짜 그림 패치 → 그 줄만 거절, 첫 줄(서식)은 그대로
  const erase = plain.plans.find((p) => p.line === 1)!.patches[0]!;
  const hitPlan = await computeLines(lines, 0, edits, [{ start: erase.start, end: erase.start + 1, bytes: new Uint8Array(0) }]);
  assert.deepEqual(hitPlan.result!.outcomes.map((o) => (o.ok ? "ok" : o.reason)), ["ok", "image-overlap"]);
  assert.equal(patchesClash(hitPlan.result!.patches, [{ start: erase.start, end: erase.start + 1, bytes: new Uint8Array(0) }]), false);
  // 서식 단계의 끼움과 같은 자리의 끼움(줄마다 나뉘지 않는 패치) → 받아진 서식 편집을 뺀다
  const fmt = plain.patches.find((p) => p.start === p.end)!;
  const hitFormat = await computeLines(lines, 0, edits, [{ start: fmt.start, end: fmt.start, bytes: new Uint8Array([0x20]) }]);
  assert.deepEqual(hitFormat.result!.outcomes.map((o) => (o.ok ? "ok" : o.reason)), ["image-overlap", "ok"]);
  // 모든 편집이 빠지면 원본 모형 그대로의 결과
  const all = await computeLines(lines, 0, [edits[1]!], [{ start: erase.start, end: erase.start + 1, bytes: new Uint8Array(0) }]);
  assert.deepEqual([all.result!.outcomes.map((o) => (o.ok ? "ok" : o.reason)), all.result!.patches.length], [["image-overlap"], 0]);
});

// 글 밖 그림의 패치는 글 객체 밖에, 글 계획 패치는 글 객체 안에만 생기므로 실제 글 편집과는 겹치지 않는다(글 안 그림은 갈 수 없다 — 위 시험).
// 그림 패치는 편집에 고정한 맞춤 회전(fitRotation)에만 달리고 쪽 회전을 받지 않는다(최종 검토 I1) — line-judge 는 회전 없이 images 만 받는다
test("D12′: 그림 패치는 편집의 fitRotation 에 달리고 쪽 회전을 받지 않는다 — line-judge 는 images 만 받는다", async () => {
  const { ask, lines, prints, draw } = await shelfOf(SQUARE_PAGE);
  const at = (fitRotation: 0 | 90) => [{ draw: 0, print: draw.print, replacement: { asset: "x", width: 1, height: 1, fitRotation } }];
  const at0 = imagePatchesFor(lines, 0, at(0)).map(near);
  const at90 = imagePatchesFor(lines, 0, at(90)).map(near);
  assert.equal(at0.length, 1, JSON.stringify(at0)); // 이름만 바꾼다
  assert.deepEqual([at90.length, at90[1]![2]], [2, "\nQ"], JSON.stringify(at90));
  const edit = { line: 0, print: prints[0]!, text: "AB" };
  for (const images of [at(0), at(90)]) {
    const r = await ask({ type: "line-judge", sourceId: "a", index: 0, edit, others: [], images });
    assert.equal((r as unknown as { result: { ok: boolean } }).result.ok, true);
  }
});

test("글 판정 요청에 images 를 실을 때의 꼴 검사(line-judge·line-info·line-replace) — 틀린 images 는 MALFORMED", async () => {
  const { ask, print } = await textImage(IN_TEXT_PAGE);
  const edit = { line: 0, print, text: "ABA" };
  const bad = [{ draw: 0, print: "x" }];
  assert.equal(errCode(await ask({ type: "line-judge", sourceId: "a", index: 0, edit, others: [], images: bad })), "internal");
  assert.equal(errCode(await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [edit], images: bad })), "internal");
  assert.equal(errCode(await ask({ type: "line-replace", sourceId: "a", index: 0, rotation: 0, query: "B", replacement: "A", edits: [], judge: true, images: bad })), "internal");
});

test("image-judge: 사용자 글꼴 글 편집이 있는 쪽 — 글꼴 열쇠를 고정하므로 등록 전에는 font-unknown, 등록 뒤에는 판정이 지난다", async () => {
  const { ask, print, draw } = await textImage("BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET BT /F1 10 Tf 50 50 Td (CW) Tj ET q 10 0 0 10 300 300 cm /Im0 Do Q");
  const font = { key: "owned:sans-400", tag: "fallback", name: "본고딕 보통" };
  const req = body([{ draw: 0, print: draw.print, removed: true }], 0, { lines: [{ line: 0, print, text: "ACA", font }] });
  assert.equal(errCode(await ask(req)), "font-unknown");
  assert.equal((await ask({ type: "font-register", fonts: [{ key: font.key, bytes: fontBytes("sans-400").slice() }] })).ok, true);
  assert.deepEqual(judgeIn(await ask(req)), { ok: true, sharedElsewhere: false });
});

test("image-judge 모양 검사: 어긋나면 MALFORMED(internal), 없는 원본은 source-missing", async () => {
  const { ask } = await opened(["q 50 0 0 30 10 20 cm /Im0 Do Q"]);
  const print = listIn(await ask({ type: "image-draws", sourceId: "a", index: 0 })).draws[0]!.print;
  const edit = { draw: 0, print, removed: true };
  for (const bad of [
    { lines: null }, { images: [{ ...edit, extra: 1 }] }, { images: [edit, edit] }, { target: 1 }, { target: -1 },
    { others: [{ index: -1, images: [] }] }, { others: [{ index: 0, images: [{ draw: 0, print: "x" }] }] }, { order: [0.5] }, { order: [9] }, { others: null },
  ]) {
    assert.equal(errCode(await ask(body([edit], 0, bad))), "internal", JSON.stringify(bad));
  }
  assert.equal(errCode(await ask(body([edit], 0, { sourceId: "zz" }))), "source-missing");
});

test("오류 응답의 image: 그리기·까닭 두 필드만 싣는다(덧붙은 필드는 빠진다)", async () => {
  const shelf = new LineShelf(nodeCMaps);
  const { ask } = await textImage(IN_TEXT_PAGE, shelf);
  const image = { draw: 2, why: "print" as const, secret: "파일 내용" };
  // 목록은 쪽 모형 대신 duplicate 를 본다(성능 후속) — 그 자리에서 던지게 한다
  (shelf.peek("a") as { duplicate: unknown }).duplicate = () => { throw new EngineError("image-edit-refused", "거절", { image }); };
  const r = await ask({ type: "image-draws", sourceId: "a", index: 0 });
  assert.deepEqual(r, { id: r.id, ok: false, error: { code: "image-edit-refused", message: "거절", image: { draw: 2, why: "print" } } });
});
