// 저장에 새 글자 조각 쓰기(4단계 C 과제 8 — D7·D8, 안전 검사 G6·G7·G8, 스펙 6.1-3·6.3): 저장이 다시 계획한 조각을 결과 문서에 복사해
// 쪽 자원(복제)에 계획의 이름으로 달고, 이름이 이미 있거나 갈래가 편집 값과 다르면 거절한다.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFRef } from "@cantoo/pdf-lib";
import type { SecurityOptions } from "@cantoo/pdf-lib";
import { createDocState } from "../core/doc-state.ts";
import { putLineEdit, type LineEdit } from "../core/line-edits.ts";
import { insertSource } from "../core/page-ops.ts";
import { resetRegistry } from "./font-registry.ts";
import { isEngineError } from "./errors.ts";
import { attachSubsets } from "./line-glyph-write.ts";
import { resetGlyphSubsets } from "./line-glyph-subset.ts";
import { computeLines } from "./line-requests.ts";
import { LineShelf } from "./line-shelf.ts";
import { openDocument } from "./open.ts";
import { readPageContent } from "./page-content.ts";
import { writeLineEdits } from "./text-edit-write.ts";
import type { EngineRequest } from "./protocol.ts";
import { createSession } from "./session.ts";
import { choice, registerOwned } from "./test-support/glyph-plan-docs.ts";
import { descendantOf, reachableBytes, widthTable } from "./test-support/glyph-subset-docs.ts";
import { ganaBytes, glyphSession, pageFonts, toUnicodeText, unreachedObjects } from "./test-support/glyph-write-docs.ts";
import { nodeCMaps, textOf } from "./test-support/line-docs.ts";
import { built } from "./test-support/line-session.ts";
import { pdfjsStrings } from "./test-support/pdfjs-strings.ts";

beforeEach(() => {
  resetRegistry();
  resetGlyphSubsets();
});

const SANS = choice("sans-400");
const load = async (bytes: ArrayBuffer | Uint8Array, password?: string) =>
  PDFDocument.load(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), { updateMetadata: false, ...(password === undefined ? {} : { password }) });
const refusedLine = (r: { ok: boolean }) => (r.ok ? null : (r as unknown as { error: { code: string; line?: { line: number } } }).error);

/** 원본 쪽 0 을 선반에서 계획한 내용(저장과 같은 computeLines) */
async function planned(bytes: Uint8Array, edits: readonly LineEdit[]) {
  const lines = await new LineShelf(nodeCMaps).of("a", await openDocument(bytes));
  return { lines, plan: await computeLines(lines, 0, edits.map(({ line, print, text, font }) => ({ line, print, text, ...(font ? { font } : {}) }))) };
}

test("attachSubsets: 새 조각이 없으면 쪽을 건드리지 않는다 · 있으면 자원을 복제해 계획 이름으로 단다(원래 자원 사전은 그대로)", async () => {
  const bytes = await ganaBytes({ pages: 2 });
  const t = await glyphSession(bytes);
  const e = await t.judge(0, 0, "가나라", SANS);
  const { plan } = await planned(bytes, [e]);
  assert.deepEqual([...plan.added.keys()], ["MPFg1"]);
  const out = await load(bytes);
  const leaf = out.getPage(0).node;
  const before = leaf.get(PDFName.of("Resources"));
  assert.equal(attachSubsets(out.context, leaf, new Map()), "attached");
  assert.equal(leaf.get(PDFName.of("Resources")), before);
  assert.equal(attachSubsets(out.context, leaf, plan.added), "attached");
  assert.notEqual(leaf.get(PDFName.of("Resources")), before);
  const shared = out.context.lookup(before as PDFRef, PDFDict).lookup(PDFName.of("Font"), PDFDict);
  assert.equal(shared.has(PDFName.of("MPFg1")), false, "공유 자원은 고치지 않는다");
  const type0 = pageFonts(out, 0).lookup(PDFName.of("MPFg1"), PDFDict);
  assert.equal(type0.get(PDFName.of("Subtype")), PDFName.of("Type0"));
  assert.equal(pageFonts(out, 1).has(PDFName.of("MPFg1")), false);
  // 이미 있는 이름(G6): 고치지 않고 name-taken
  const again = out.getPage(1).node;
  pageFonts(out, 1).set(PDFName.of("MPFg1"), out.context.obj({}));
  const res = again.get(PDFName.of("Resources"));
  assert.equal(attachSubsets(out.context, again, plan.added), "name-taken");
  assert.equal(again.get(PDFName.of("Resources")), res);
});

test("저장(G6·스펙 6.1-3): MPFg1 = Type0·Identity-H·ToUnicode, 내용 = 계획, PDF.js 가 '가나라', 원본 조각 바이트 그대로", async () => {
  const bytes = await ganaBytes();
  const t = await glyphSession(bytes);
  const e = await t.judge(0, 0, "가나라", SANS);
  const out = await load(built(await t.build(putLineEdit(t.state, "a:0", e))).bytes);
  const fonts = pageFonts(out, 0);
  const type0 = fonts.lookup(PDFName.of("MPFg1"), PDFDict);
  assert.equal(type0.get(PDFName.of("Subtype")), PDFName.of("Type0"));
  assert.equal(type0.get(PDFName.of("Encoding")), PDFName.of("Identity-H"));
  assert.match(toUnicodeText(out.context, type0), /<B77C>/i);
  const { plan } = await planned(bytes, [e]);
  assert.equal(textOf(readPageContent(out.context, out.getPage(0).node)!.bytes), textOf(plan.result!.content));
  assert.match((await pdfjsStrings(new Uint8Array(await out.save()))).pages[0]!.text, /가나라/);
  // 원본 조각: 쪽의 다른 폰트 이름이 가리키는 객체들의 바이트가 그대로
  const src = await load(bytes);
  for (const k of pageFonts(src, 0).keys()) {
    const ref = pageFonts(src, 0).get(k) as PDFRef;
    assert.equal(reachableBytes(out.context, pageFonts(out, 0).get(k) as PDFRef), reachableBytes(src.context, ref), k.decodeText());
  }
});

test("저장: 자손 CIDFont 의 하위 종류는 CIDFontType0·CIDFontType2 가운데 하나", async () => {
  const bytes = await ganaBytes();
  const t = await glyphSession(bytes);
  const out = await load(built(await t.build(putLineEdit(t.state, "a:0", await t.judge(0, 0, "가나라", SANS)))).bytes);
  const sub = descendantOf(out.context, pageFonts(out, 0).get(PDFName.of("MPFg1")) as PDFRef).get(PDFName.of("Subtype"));
  assert.ok(sub === PDFName.of("CIDFontType0") || sub === PDFName.of("CIDFontType2"), String(sub));
});

test("저장: 공유 자원(두 쪽이 같은 /Resources)이면 편집하지 않은 쪽 자원에는 MPFg1 이 없다", async () => {
  const bytes = await ganaBytes({ pages: 2 });
  const t = await glyphSession(bytes);
  const out = await load(built(await t.build(putLineEdit(t.state, "a:0", await t.judge(0, 0, "가나라", SANS)))).bytes);
  assert.equal(pageFonts(out, 0).has(PDFName.of("MPFg1")), true);
  assert.equal(pageFonts(out, 1).has(PDFName.of("MPFg1")), false);
});

test("G6: 결과 문서 쪽 자원에 MPFg1 이 이미 있으면 line-edit-refused(다른 이름을 쓰지 않는다)", async () => {
  const bytes = await ganaBytes();
  const t = await glyphSession(bytes);
  const e = await t.judge(0, 0, "가나라", SANS);
  const { lines } = await planned(bytes, [e]);
  const out = await load(bytes);
  const planted = out.context.obj({ Type: "Font" });
  pageFonts(out, 0).set(PDFName.of("MPFg1"), planted);
  const resources = out.getPage(0).node.get(PDFName.of("Resources"));
  const target = { page: "a:0", source: "a", index: 0, rotation: 0 as const, edits: [e] };
  await assert.rejects(writeLineEdits(out.context, out.getPage(0).node, target, lines), (x: unknown) => isEngineError(x) && x.code === "line-edit-refused");
  assert.equal(out.getPage(0).node.get(PDFName.of("Resources")), resources, "자원 사전을 바꾸지 않았다");
  assert.equal(pageFonts(out, 0).get(PDFName.of("MPFg1")), planted, "시험이 넣은 값 그대로");
  assert.equal(textOf(readPageContent(out.context, out.getPage(0).node)!.bytes).includes("MPFg"), false, "내용을 고치지 않았다");
});

test("G7: 같은 열쇠의 다른 글자를 쓰던 편집을 지운 뒤 저장하면 그 글리프가 조각에 없고(ToUnicode·/W), 닿지 않는 객체가 없다", async () => {
  const bytes = await ganaBytes({ indirect: true }); // 간접 /Resources·/Font — 복제로 버려진 옛 사전이 남으면 닿지 않는 객체로 잡힌다
  const t = await glyphSession(bytes);
  const a = await t.judge(0, 0, "가나라", SANS);
  const b = await t.judge(0, 1, "나다마", SANS, [a]);
  const both = await load(built(await t.build(putLineEdit(putLineEdit(t.state, "a:0", a), "a:0", b))).bytes);
  const only = await load(built(await t.build(putLineEdit(t.state, "a:0", b))).bytes);
  const fontOf = (d: PDFDocument) => pageFonts(d, 0).get(PDFName.of("MPFg1")) as PDFRef;
  const cmapOf = (d: PDFDocument) => toUnicodeText(d.context, d.context.lookup(fontOf(d), PDFDict));
  assert.match(cmapOf(both), /<B77C>/i, "대조: 둘 다 있으면 라가 든다");
  assert.equal(widthTable(both.context, fontOf(both)).size, 2);
  assert.match(cmapOf(only), /<B9C8>/i, "마");
  assert.doesNotMatch(cmapOf(only), /<B77C>/i, "지운 편집의 라");
  assert.equal(widthTable(only.context, fontOf(only)).size, 1);
  assert.deepEqual(unreachedObjects(only.context), []);
  assert.deepEqual(unreachedObjects(both.context), []);
});

test("G8: 편집 값의 font.tag 를 바꾸거나 verdict.added 를 2 로 바꾸면 line-edit-refused", async () => {
  const bytes = await ganaBytes();
  const t = await glyphSession(bytes);
  const e = await t.judge(0, 0, "가나라", SANS);
  assert.deepEqual(e.verdict.tags, ["imported"]);
  // 판정 뒤 편집 값을 바꾼 상태(putLineEdit 는 꼴이 틀린 값을 받지 않으므로 상태를 직접 짠다)
  const withEdit = (x: LineEdit) => ({ ...t.state, lineEdits: { "a:0": [x] } });
  const tag: LineEdit = { ...e, font: { ...SANS, tag: "fallback" } };
  const added: LineEdit = { ...e, verdict: { ...e.verdict, added: 2 } };
  for (const bad of [tag, added]) {
    const r = await t.build(withEdit(bad));
    assert.deepEqual([refusedLine(r)?.code, refusedLine(r)?.line?.line], ["line-edit-refused", 0], JSON.stringify(bad));
  }
  // 다른 꼴 어긋남(글꼴 갈래 둘)은 그대로 MALFORMED — 거르기를 넓히지 않았다
  const twoTags: LineEdit = { ...e, verdict: { ...e.verdict, tags: ["imported", "fallback"] } };
  assert.equal(refusedLine(await t.build(withEdit(twoTags)))?.code, "internal");
  // 글꼴 선택의 꼴이 틀린 값(갈래가 세 갈래 밖)도 MALFORMED — 줄 거절로 가리지 않는다(과제 8 수정 1 — M1)
  for (const tag of ["zzz", 7]) {
    const odd = { ...e, font: { ...SANS, tag } } as unknown as LineEdit;
    assert.equal(refusedLine(await t.build(withEdit(odd)))?.code, "internal", String(tag));
  }
});

test("저장 보고(D26): 가져온 글자 곳 수", async () => {
  const bytes = await ganaBytes();
  const t = await glyphSession(bytes);
  const out = built(await t.build(putLineEdit(t.state, "a:0", await t.judge(0, 0, "가나라", SANS))));
  assert.deepEqual(out.detail.lineEdits, { total: 1, erased: 0, shifted: 0, bold: 0, imported: 1, sameName: 0, fallback: 0 });
});

test("암호 문서(기준 10): 새 글자 저장 뒤 암호가 다시 걸리고, 암호로 열면 글이 맞다", async () => {
  const plain = await load(await ganaBytes());
  const options: SecurityOptions = { userPassword: "pw", ownerPassword: "owner", algorithm: "AES-128" };
  plain.encrypt(options); // test-support/fixtures.ts encryptFixture 와 같은 길
  const enc = await plain.save({ rewrite: true });
  const t = await glyphSession(enc, "pw");
  const out = built(await t.build(putLineEdit(t.state, "a:0", await t.judge(0, 0, "가나라", SANS))));
  const bytes = new Uint8Array(out.bytes);
  await assert.rejects(openDocument(bytes)); // 암호 없이는 열리지 않는다
  assert.match((await pdfjsStrings(bytes, "pw")).pages[0]!.text, /가나라/);
  const reopened = await load(bytes, "pw");
  assert.equal(pageFonts(reopened, 0).has(PDFName.of("MPFg1")), true);
});

test("끼워 넣은 쪽의 새 글자: 다시 짜기의 쪽 복사가 조각까지 옮기고, 미리보기(subset 길)와 내용이 같고, 닿지 않는 객체가 없다", async () => {
  const a = await ganaBytes();
  const b = await ganaBytes({ indirect: true });
  await registerOwned("sans-400");
  const s = createSession({ loadCMap: nodeCMaps, now: () => new Date(0) });
  let id = 0;
  const ask = async (r: Record<string, unknown>) => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  await ask({ type: "open", sourceId: "a", bytes: a.slice().buffer });
  await ask({ type: "add-source", sourceId: "b", bytes: b.slice().buffer });
  const info = (await ask({ type: "line-info", sourceId: "b", index: 0, rotation: 0, edits: [] })) as unknown as { result: { lines: { print: string }[] } };
  const e = { line: 0, print: info.result.lines[0]!.print, text: "가나라", font: SANS };
  const j = (await ask({ type: "line-judge", sourceId: "b", index: 0, edit: e, others: [] })) as unknown as { result: { verdict: LineEdit["verdict"] } };
  let state = createDocState({ id: "a", name: "a.pdf", byteLength: a.length, pageCount: 1 });
  state = insertSource(state, { id: "b", name: "b.pdf", byteLength: b.length, pageCount: 1 }, 1);
  state = putLineEdit(state, "b:0", { ...e, verdict: j.result.verdict });
  const out = await load(built(await ask({ type: "build", sourceId: "a", state, assets: { images: {}, fonts: {} } })).bytes);
  assert.equal(pageFonts(out, 1).lookup(PDFName.of("MPFg1"), PDFDict).get(PDFName.of("Subtype")), PDFName.of("Type0"));
  assert.equal(pageFonts(out, 0).has(PDFName.of("MPFg1")), false);
  assert.deepEqual(unreachedObjects(out.context), []);
  const p = (await ask({ type: "preview", sourceId: "a", state: { ...state, order: ["b:0"] }, assets: { images: {}, fonts: {} } })) as unknown as { ok: boolean; result: { bytes: ArrayBuffer } };
  assert.equal(p.ok, true, JSON.stringify(p));
  const preview = await load(p.result.bytes);
  assert.deepEqual(readPageContent(preview.context, preview.getPage(0).node)!.bytes, readPageContent(out.context, out.getPage(1).node)!.bytes);
  assert.match((await pdfjsStrings(new Uint8Array(await out.save()))).pages[1]!.text, /가나라/);
});

test("과제 11 수정 2(I2): line-judge 의 받아진 답은 새 글자를 넣은 바탕 조각(addedSlots)을 싣는다 — 저장하는 판정 값(verdict)에는 없다. 글꼴 선택이 없으면 없다", async () => {
  const a = await ganaBytes();
  await registerOwned("sans-400");
  const s = createSession({ loadCMap: nodeCMaps, now: () => new Date(0) });
  let id = 0;
  const ask = async (r: Record<string, unknown>) => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  await ask({ type: "open", sourceId: "a", bytes: a.slice().buffer });
  const info = (await ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] })) as unknown as { result: { lines: { print: string }[] } };
  const print = info.result.lines[0]!.print;
  type J = { result: { ok: boolean; verdict?: Record<string, unknown>; addedSlots?: { slot: { key: string }; chars: string[] }[] } };
  const j = (await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print, text: "가나라", font: SANS }, others: [] })) as unknown as J;
  assert.equal(j.result.ok, true);
  assert.equal(j.result.addedSlots?.length, 1);
  assert.deepEqual(j.result.addedSlots![0]!.chars, ["라"]);
  assert.equal(typeof j.result.addedSlots![0]!.slot.key, "string");
  assert.equal("addedSlots" in j.result.verdict!, false);
  const plain = (await ask({ type: "line-judge", sourceId: "a", index: 0, edit: { line: 0, print, text: "가나" }, others: [] })) as unknown as J;
  assert.equal(plain.result.ok, true);
  assert.equal(plain.result.addedSlots, undefined);
});
