// 문단 편집 쓰기(5단계 D 과제 9 — D13·D25·D35, 검사 6·GC16·GC19): writePageEdits 가 문단을 줄 편집과 함께 다시 계산해 쓰고, 판정이 다르거나 거절이면 문단 첫 줄로 line-edit-refused(verify).
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { createDocState } from "../core/doc-state.ts";
import type { ParagraphEdit } from "../core/paragraph-edits.ts";
import { isEngineError, MALFORMED_REQUEST_TEXT } from "./errors.ts";
import { resetRegistry } from "./font-registry.ts";
import { groupLines } from "./line-group.ts";
import { resetGlyphSubsets } from "./line-glyph-subset.ts";
import { LineShelf } from "./line-shelf.ts";
import { openDocument } from "./open.ts";
import { readPageContent } from "./page-content.ts";
import { pageEditTargets, writeLineEdits, writePageEdits, type PageEditTarget } from "./text-edit-write.ts";
import { choice, registerOwned } from "./test-support/glyph-plan-docs.ts";
import { ganaBytes, pageFonts } from "./test-support/glyph-write-docs.ts";
import { lineDoc, modelOf, nodeCMaps, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";

beforeEach(() => (resetRegistry(), resetGlyphSubsets()));

const W = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
const fonts = (c: Parameters<typeof simpleFont>[0]) => ({ F1: simpleFont(c, { widths: W, embedded: true }) });
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET BT /F1 10 Tf 100 600 Td (ABC) Tj ET";
const VERDICT = { lines: 3, grown: 0, overlap: false };
const refusedAt = (line: number) => (e: unknown) => isEngineError(e) && e.code === "line-edit-refused" && e.line?.line === line && e.line.reason === "verify";

async function opened(bytes: Uint8Array) {
  const lines = await new LineShelf(nodeCMaps).of("a", await openDocument(bytes));
  const model = (await lines.page(0)).model!;
  const out = await PDFDocument.load(bytes, { updateMetadata: false });
  return { lines, model, out, leaf: out.getPage(0).node };
}
const setup = async (body = PARA, tweak?: (d: PDFDocument) => void) => {
  const doc = await lineDoc([body], fonts);
  tweak?.(doc);
  return opened(await doc.save({ useObjectStreams: false }));
};
const target = (extra: Partial<PageEditTarget>): PageEditTarget => ({ page: "a:0", source: "a", index: 0, rotation: 0, edits: [], images: [], paragraphs: [], redactions: [], ...extra });
const editOf = (m: { lines: readonly { print: string }[] }, lines: number[], text: string, verdict = VERDICT): ParagraphEdit => ({ lines, prints: lines.map((n) => m.lines[n]!.print), text, verdict });
const contentText = (t: Awaited<ReturnType<typeof setup>>) => textOf(readPageContent(t.out.context, t.leaf)!.bytes);

test("문단 편집을 쓰면 다시 연 문서의 줄에 다시 나눈 글이 있고, 문단 밖 글자의 원점이 같다", async () => {
  const t = await setup();
  const w = await writePageEdits(t.out.context, t.leaf, target({ paragraphs: [editOf(t.model, [0, 1, 2], "AAA BBB CC BB BBB")] }), t.lines, null);
  assert.equal(w.status, "written");
  const after = await modelOf(await PDFDocument.load(await t.out.save({ useObjectStreams: false }), { updateMetadata: false }));
  assert.deepEqual(groupLines(after.read, after.deps.rotate).map((l) => l.text).sort(), ["AAA BBB", "ABC", "BBB", "CC BB"].sort());
  const tail = (m: typeof after) => m.read.glyphs.filter((g) => g.y === 600).map((g) => [g.text, g.x, g.y]);
  assert.deepEqual(tail(after), tail(t.model));
});

test("검사 6: 저장된 판정(verdict)이 다시 계산과 다르면 line-edit-refused(첫 줄·verify)", async () => {
  const t = await setup();
  const forged = editOf(t.model, [0, 1, 2], "AAA BBB CC BB BBB", { ...VERDICT, lines: 4 });
  await assert.rejects(writePageEdits(t.out.context, t.leaf, target({ paragraphs: [forged] }), t.lines, null), refusedAt(0));
});

test("문단 편집이 없는 쪽 대상은 지금과 같은 바이트를 쓴다(GC16)", async () => {
  const a = await setup(), b = await setup();
  const edit = { line: 3, print: a.model.lines[3]!.print, text: "CBA", verdict: { tags: [], erased: 0, overflow: false } };
  await writePageEdits(a.out.context, a.leaf, target({ edits: [edit] }), a.lines, null);
  await writeLineEdits(b.out.context, b.leaf, { page: "a:0", source: "a", index: 0, rotation: 0, edits: [edit] }, b.lines);
  assert.equal(contentText(a), contentText(b));
  assert.ok(contentText(a).includes("(CBA)"));
});

test("적용된 가리기 영역에 걸친 줄이 낀 문단은 저장에서 잘리지 않고 거절된다(D35) — 먼 영역이면 받아지고 바이트가 영역 없을 때와 같다", async () => {
  const t = await setup();
  const edit = editOf(t.model, [0, 1, 2], "AAA BBB CC BB BBB");
  await assert.rejects(writePageEdits(t.out.context, t.leaf, target({ paragraphs: [edit], redactions: [[95, 685, 130, 693]] }), t.lines, null), refusedAt(0));
  assert.equal(contentText(t), textOf(t.model.content), "내용을 고치지 않았다");
  const far = await setup(), plain = await setup();
  await writePageEdits(far.out.context, far.leaf, target({ paragraphs: [edit], redactions: [[400, 100, 420, 120]] }), far.lines, null);
  await writePageEdits(plain.out.context, plain.leaf, target({ paragraphs: [edit] }), plain.lines, null);
  assert.equal(contentText(far), contentText(plain));
  assert.notEqual(contentText(far), textOf(far.model.content));
});

test("통째로(조정자 판정 1): ET 앞 gs 로 도장 확인이 서지 않는 문단은 저장이 거절되고 쪽 내용은 원본 그대로", async () => {
  const t = await setup("BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj /GS1 gs ET", (d) =>
    d.getPage(0).node.Resources()!.set(PDFName.of("ExtGState"), d.context.obj({ GS1: { Type: "ExtGState", ca: 0.2 } })));
  await assert.rejects(writePageEdits(t.out.context, t.leaf, target({ paragraphs: [editOf(t.model, [0, 1, 2], "AAA BBB CC BB BBB")] }), t.lines, null), refusedAt(0));
  assert.equal(contentText(t), textOf(t.model.content));
});

const KOREAN = { lines: 2, grown: 0, overlap: false, added: 1, fontName: "본고딕 보통" };
async function korean() {
  await registerOwned("sans-400");
  const t = await opened(await ganaBytes());
  const font = choice("sans-400");
  return { t, edit: { ...editOf(t.model, [0, 1], "가나라 다가나", KOREAN), font } };
}

test("문단만 있는 쪽에서 조각 이름이 겹치면 name-taken 거절이 문단 첫 줄로 난다(M1 — 던지지 않는다)", async () => {
  const { t, edit } = await korean();
  pageFonts(t.out, 0).set(PDFName.of("MPFg1"), t.out.context.obj({ Type: "Font" }));
  await assert.rejects(writePageEdits(t.out.context, t.leaf, target({ paragraphs: [edit] }), t.lines, null), refusedAt(0));
  const fresh = await opened(await ganaBytes());
  const w = await writePageEdits(fresh.out.context, fresh.leaf, target({ paragraphs: [edit] }), fresh.lines, null);
  assert.equal(w.status, "written");
  assert.ok(pageFonts(fresh.out, 0).has(PDFName.of("MPFg1")), "받아지면 새 조각을 단다");
});

test("대체 글꼴로 새 글자를 넣은 문단은 그 줄을 나중에 가리면 저장이 거절되어 새 글자가 부분집합에 남지 않는다(M10)", async () => {
  const { t, edit } = await korean();
  await assert.rejects(writePageEdits(t.out.context, t.leaf, target({ paragraphs: [edit], redactions: [[45, 655, 130, 675]] }), t.lines, null), refusedAt(0));
  assert.equal(pageFonts(t.out, 0).has(PDFName.of("MPFg1")), false);
});

test("pageEditTargets: 문단 편집만 있는 쪽도 대상이고(가리기 사각형은 적용된 것만), 꼴이 틀린 목록은 MALFORMED", async () => {
  const t = await setup();
  const base = createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount: 1 });
  const edit = editOf(t.model, [0, 1, 2], "AAA BBB CC BB BBB");
  const redactions = { "a:0": [{ id: 1, rect: [1, 2, 3, 4] as const, applied: true, origin: "manual" }, { id: 2, rect: [5, 6, 7, 8] as const, applied: false, origin: "manual" }] } as never;
  const got = pageEditTargets({ ...base, paragraphEdits: { "a:0": [edit] }, redactions });
  assert.deepEqual(got.map((x) => [x.page, x.edits.length, x.paragraphs, x.redactions]), [["a:0", 0, [edit], [[1, 2, 3, 4]]]]);
  assert.deepEqual(pageEditTargets(base), []);
  const malformed = (e: unknown) => isEngineError(e) && e.code === "internal" && e.message === MALFORMED_REQUEST_TEXT;
  assert.throws(() => pageEditTargets({ ...base, paragraphEdits: { "a:0": [{ lines: [1] }] } as never }), malformed);
});

// 5단계 D 과제 15: 미리보기·subset 길의 줄 정보(writePageEdits 의 info)도 줄 정보 요청처럼 문단 칸을 단다 — 화면의 문단 표시가 미리보기로 온
// 줄 정보를 받아도 받아진 문단을 "받아지지 않음"으로 잘못 보이지 않게
test("writePageEdits 의 info: 받아진 문단이면 줄에 paragraph, 쪽에 paragraphs 를 단다 — 문단이 없으면 키가 없다", async () => {
  const t = await setup();
  const w = await writePageEdits(t.out.context, t.leaf, target({ paragraphs: [editOf(t.model, [0, 1, 2], "AAA BBB CC BB BBB")] }), t.lines, null);
  assert.deepEqual(w.info!.lines.map((l) => l.paragraph), [0, 0, 0, undefined]);
  assert.deepEqual(w.info!.paragraphs!.map((p) => [p.lines, p.verdict]), [[[0, 1, 2], VERDICT]]);
  const plain = await setup();
  const edit = { line: 3, print: plain.model.lines[3]!.print, text: "CBA", verdict: { tags: [], erased: 0, overflow: false } };
  const p = await writePageEdits(plain.out.context, plain.leaf, target({ edits: [edit] }), plain.lines, null);
  assert.ok(!JSON.stringify(p.info).includes("paragraph"));
});

// 과제 15 고침 1(검토 I1): dropRedacted — 가려서 거절된 문단만 빼고 쓴다(가리기 계획·화면 미리보기). 저장(끈 상태)은 그대로 거절
test("dropRedacted: 먼 영역이면 켜도 끈 것과 같은 바이트·같은 줄 정보(GC16), 문단 줄에 걸친 영역이면 끈 쪽은 거절·켠 쪽은 그 문단을 빼고 원래 내용 그대로", async () => {
  const write = async (redactions: [number, number, number, number][], drop: boolean) => {
    const t = await setup();
    const w = await writePageEdits(t.out.context, t.leaf, target({ paragraphs: [editOf(t.model, [0, 1, 2], "AAA BBB CC BB BBB")], redactions }), t.lines, null, drop);
    return { w, bytes: await t.out.save({ useObjectStreams: false }), t };
  };
  const far: [number, number, number, number][] = [[400, 100, 420, 120]];
  const off = await write(far, false), on = await write(far, true);
  assert.deepEqual(on.bytes, off.bytes);
  assert.deepEqual(on.w.info, off.w.info);
  const over: [number, number, number, number][] = [[95, 697, 130, 706]];
  await assert.rejects(write(over, false), refusedAt(0));
  const dropped = await write(over, true);
  assert.equal(dropped.w.status, "written");
  assert.equal(dropped.w.info, null, "쓸 글 편집이 없다 — 줄 정보는 줄 정보 요청이 준다");
  assert.equal(contentText(dropped.t), contentText(await setup()), "문단을 쓰지 않았다");
});

test("dropRedacted(고침 2 R-m1): 빼는 것은 가려서 거절된(blocked/redacted) 문단뿐 — 판정이 다른 문단은 켜도 line-edit-refused, 먼 영역과 함께여도 그렇다", async () => {
  const t = await setup();
  const forged = editOf(t.model, [0, 1, 2], "AAA BBB CC BB BBB", { ...VERDICT, lines: 4 });
  await assert.rejects(writePageEdits(t.out.context, t.leaf, target({ paragraphs: [forged] }), t.lines, null, true), refusedAt(0));
  const u = await setup();
  const forgedFar = editOf(u.model, [0, 1, 2], "AAA BBB CC BB BBB", { ...VERDICT, lines: 4 });
  await assert.rejects(writePageEdits(u.out.context, u.leaf, target({ paragraphs: [forgedFar], redactions: [[400, 100, 420, 120]] }), u.lines, null, true), refusedAt(0));
  // 가리기가 아닌 거절(줄 편집이 그 줄을 쓰면 taken)도 빼지 않는다 — 빼면 줄 편집만 조용히 쓰고 성공한다
  const v = await setup();
  const lineEdit = { line: 1, print: v.model.lines[1]!.print, text: "CCC AB", verdict: { tags: [], erased: 0, overflow: false } };
  const para = editOf(v.model, [0, 1, 2], "AAA BBB CC BB BBB");
  await assert.rejects(writePageEdits(v.out.context, v.leaf, target({ edits: [lineEdit], paragraphs: [para] }), v.lines, null, true), refusedAt(0));
});
