// 폼 사본 쓰기·이름 정리·둘째 걸음의 저장 끝까지(5단계 B2 과제 8b — 계획 D15·D16·D17·D19·D34, 개정 1 C1·I11·I14). 시험 번호는 과제 8b 본문의 번호.
// 합성 문서(redactDoc — 글꼴 F1 폭 500)에 폼을 붙여 세션 저장 요청(buildDocument)으로 끝까지 돌리고 pdf-lib·PDF.js 로 다시 읽는다.
// 폼 FORM_TEXT 를 DRAW(1 0 0 1 100 600 cm)에서 부르면 X·A·B 는 x 100~110·110~120·120~130, 세로 595~620 — 쪽 글 TEXT 와 같은 자리다(AREA_A 가 A 만 걸친다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodePDFRawStream, PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFStream, type PDFContext, type PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { emptyRewrite, emptyWhole, type RedactPlanResult } from "../core/redact-report.ts";
import { readPageContent } from "./page-content.ts";
import { failFormCopyForTest } from "./redact-form-write.ts";
import { RedactImageStore } from "./redact-image-store.ts";
import { redactTargets, writeRedactions } from "./redact-write.ts";
import { session } from "./test-support/build-check.ts";
import { NODE_DECODER_ENV } from "./test-support/decoder-env.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { built } from "./test-support/line-session.ts";
import { nodeCMaps, readPage, textOf } from "./test-support/line-docs.ts";
import { pdfjsStrings } from "./test-support/pdfjs-strings.ts";
import { diffPixels, near, rasterPage } from "./test-support/pdfjs-raster.ts";
import { AREA_A, TEXT, addSharedForms, errorOf, redactDoc, redactSession, reopen, withArea } from "./test-support/redact-docs.ts";
import { AREA_LEFT, GRAY8, addFlateImage, inlineGray8, inlineIn } from "./test-support/redact-image-docs.ts";

const EMPTY = { images: {}, fonts: {} };
const FORM_TEXT = "BT /F1 20 Tf 0 0 Td (XAB) Tj ET";
const DRAW = "q 1 0 0 1 100 600 cm /Fm0 Do Q";
const BBOX = [0, -10, 40, 30] as const;
const BLACK = [0, 0, 0] as const;
const GRAY = { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray" } as const;

/** 쪽 글꼴을 쓰는 폼 스트림(간접). res 를 주면 자기 /Resources(글꼴 F1 은 늘 넣는다), 없으면 물려받는다. extra = 사전에 더할 것 */
function addFormStream(doc: PDFDocument, content: string, res?: Record<string, unknown>, extra: Record<string, unknown> = {}): PDFRef {
  const ctx = doc.context;
  const dict: Record<string, unknown> = { Type: "XObject", Subtype: "Form", BBox: [...BBOX], ...extra };
  if (res !== undefined) dict.Resources = { Font: doc.getPage(0).node.Resources()!.get(PDFName.of("Font")), ...res };
  return ctx.register(ctx.stream(content, dict as never));
}
/** 쪽 i 의 /XObject 에 이름들을 둔다(쪽 자원 사전에 바로) */
const setXObjects = (doc: PDFDocument, i: number, entries: Record<string, PDFRef>): void => {
  doc.getPage(i).node.Resources()!.set(PDFName.of("XObject"), doc.context.obj(entries));
};
/** 폼 Fm0(FORM_TEXT, 물려받는 자원)을 그리는 쪽들의 문서. 쪽 i 는 pages[i] 를 그리고, 모든 쪽이 같은 폼 객체를 Fm0 으로 가진다 */
const formDoc = (pages: readonly string[], content = FORM_TEXT, res?: Record<string, unknown>) =>
  redactDoc(pages, (doc) => {
    const f = addFormStream(doc, content, res);
    pages.forEach((_, i) => setXObjects(doc, i, { Fm0: f }));
  });

/** 세션에서 영역들을 적용해 저장한 결과 */
async function saved(bytes: Uint8Array, areas: readonly [PageId, Box][], password?: string) {
  const t = await redactSession(bytes, password);
  let state: DocState = t.state;
  for (const [page, rect] of areas) state = withArea(state, page, rect);
  const out = built(await t.build(state));
  return { t, state, bytes: new Uint8Array(out.bytes), detail: out.detail };
}

/** 확인 창의 셈(redact-plan) — 후보 영역들 */
async function planOf(t: Awaited<ReturnType<typeof redactSession>>, areas: readonly [PageId, Box][]): Promise<RedactPlanResult> {
  let s = t.state;
  for (const [page, rect] of areas) s = withArea(s, page, rect, false);
  const candidates = Object.fromEntries(areas.map(([page]) => [page, s.redactions[page]!.map((a) => a.id)]));
  const r = await t.ask({ type: "redact-plan", sourceId: "a", state: s, candidates, assets: EMPTY });
  assert.equal(r.ok, true, JSON.stringify(r));
  return (r as unknown as { result: RedactPlanResult }).result;
}

/** 결과 쪽 i: 문서, 쪽 /XObject(이름 → 스트림), 쪽 내용 글 */
async function pageOf(bytes: Uint8Array, i = 0, password?: string) {
  const doc = await reopen(bytes, password);
  const ctx = doc.context;
  const leaf = doc.getPage(i).node;
  const res = ctx.lookup(leaf.get(PDFName.of("Resources"))) as PDFDict | undefined;
  const xo = new Map<string, PDFStream>();
  const sub = res === undefined ? undefined : ctx.lookup(res.get(PDFName.of("XObject")));
  if (sub instanceof PDFDict) for (const [k, v] of sub.entries()) xo.set(k.decodeText(), ctx.lookup(v) as PDFStream);
  return { doc, ctx, res, xo, content: textOf(readPageContent(ctx, leaf)!.bytes) };
}
/** 스트림의 풀린 글 */
const streamText = (s: PDFStream): string => textOf(decodePDFRawStream(s as PDFRawStream).decode());
/** 사본(RdF 로 시작하는 이름) 하나 */
function copyOf(xo: ReadonlyMap<string, PDFStream>): { name: string; stream: PDFStream } {
  const found = [...xo].filter(([n]) => n.startsWith("RdF"));
  assert.equal(found.length, 1, `사본 이름: ${[...xo.keys()].join(",")}`);
  return { name: found[0]![0], stream: found[0]![1] };
}
/** 스트림의 자원 사전 안 하위 사전(이름 → 값) */
function subOf(ctx: PDFContext, s: PDFStream, cat: string): Map<string, unknown> {
  const res = ctx.lookup(s.dict.get(PDFName.of("Resources")));
  const sub = res instanceof PDFDict ? ctx.lookup(res.get(PDFName.of(cat))) : undefined;
  return new Map(sub instanceof PDFDict ? sub.entries().map(([k, v]) => [k.decodeText(), ctx.lookup(v)]) : []);
}

/** 결과 쪽 i 의 글자(글·원점 — 폼 안 글자 포함) */
async function glyphsOf(bytes: Uint8Array, i = 0, password?: string): Promise<{ text: string | null; x: number; y: number }[]> {
  const read = await readPage(await reopen(bytes, password), i);
  assert.ok(read !== null);
  return read.glyphs.map((g) => ({ text: g.text, x: g.x, y: g.y }));
}

/** 시험 1·11 의 단언 */
async function assertFormARemoved(source: Uint8Array, out: Uint8Array, password?: string): Promise<void> {
  assert.ok(await appearsAnywhere(source, "(XAB)", password), "양성 대조: 원본에는 원래 폼 내용이 있다");
  const p = await pageOf(out, 0, password);
  assert.equal(p.xo.has("Fm0"), false, "원래 폼 이름이 쪽 자원에 남았다");
  const copy = copyOf(p.xo);
  assert.ok(p.content.includes(`/${copy.name} Do`), p.content);
  assert.equal(/\(XAB\)|<41>/.test(streamText(copy.stream)), false, streamText(copy.stream));
  assert.deepEqual(await glyphsOf(out, 0, password), [{ text: "X", x: 100, y: 600 }, { text: "B", x: 120, y: 600 }]);
  assert.equal(await appearsAnywhere(out, "(XAB)", password), false, "원래 폼 스트림이 결과에 남았다");
  const text = (await pdfjsStrings(out, password)).pages[0]!.text;
  assert.equal(text.includes("A"), false, text);
  assert.ok(text.includes("X") && text.includes("B"), text);
}

test("1: 쪽 1 이 그리는 폼 F 의 A 에 걸친 영역 → 쪽 Do 가 사본 이름, 사본에 A 없음·X·B 원점 그대로, 추출에 A 없음, 원래 F 가 결과에 없다", async () => {
  const bytes = await formDoc([DRAW]);
  const r = await saved(bytes, [["a:0", AREA_A]]);
  await assertFormARemoved(bytes, r.bytes);
  const px = (await rasterPage(r.bytes)).at(115, 607);
  assert.ok(near(px, BLACK), `영역 가운데 화소 ${px.join()}`);
  const rep = r.detail.redactionReports![0]!;
  assert.deepEqual([rep.areas[0]!.counts.glyphs, rep.rewrite.formCopies, r.detail.redactions!.formObjectsKept], [1, 1, 0]);
});

test("2: 쪽 2 도 F 를 그리면 쪽 2 는 원래 F 그대로(화소·추출), 원래 F 가 결과에 남고 formObjectsKept 1", async () => {
  const bytes = await formDoc([DRAW, DRAW]);
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const p2 = await pageOf(r.bytes, 1);
  assert.deepEqual([...p2.xo.keys()], ["Fm0"]);
  assert.ok(streamText(p2.xo.get("Fm0")!).includes("(XAB)"));
  assert.ok((await pdfjsStrings(r.bytes)).pages[1]!.text.includes("XAB"));
  assert.equal(diffPixels(await rasterPage(bytes, 2), await rasterPage(r.bytes, 2)), 0);
  assert.equal(r.detail.redactions!.formObjectsKept, 1);
  assert.deepEqual(await glyphsOf(r.bytes, 0), [{ text: "X", x: 100, y: 600 }, { text: "B", x: 120, y: 600 }]);
});

test("3: 쪽 1 이 F 를 두 자리에 그리고 하나만 영역 → 다른 그리기는 원래 이름, 그 자리 화소 불변", async () => {
  const bytes = await formDoc([`${DRAW} q 1 0 0 1 100 300 cm /Fm0 Do Q`]);
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const p = await pageOf(r.bytes);
  const copy = copyOf(p.xo);
  assert.ok(p.xo.has("Fm0"), "남은 그리기의 이름은 남는다");
  assert.equal(p.content.split(`/${copy.name} Do`).length - 1, 1);
  assert.equal(p.content.split("/Fm0 Do").length - 1, 1);
  const before = await rasterPage(bytes), after = await rasterPage(r.bytes);
  const [x0, y0] = before.pixelOf(95, 325), [x1, y1] = before.pixelOf(140, 290);
  assert.equal(diffPixels(before, after, (px, py) => px < x0 || px > x1 || py < y0 || py > y1), 0);
});

test("4: 폼 안 폼 G 의 글자 → 바깥 사본이 안쪽 사본을 새 이름으로 가리키고 원래 F·G 가 결과에 없다", async () => {
  const bytes = await redactDoc([DRAW], (doc) => {
    const g = addFormStream(doc, FORM_TEXT);
    const f = addFormStream(doc, "q /G Do Q", { XObject: { G: g } });
    setXObjects(doc, 0, { Fm0: f });
  });
  assert.ok(await appearsAnywhere(bytes, "/G Do"), "양성 대조");
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const p = await pageOf(r.bytes);
  const outer = copyOf(p.xo);
  const inner = [...subOf(p.ctx, outer.stream, "XObject")];
  assert.equal(inner.length, 1, "바깥 사본 자원에는 안쪽 사본 이름 하나");
  assert.ok(inner[0]![0].startsWith("RdF"));
  assert.ok(streamText(outer.stream).includes(`/${inner[0]![0]} Do`));
  assert.equal(/\(XAB\)|<41>/.test(streamText(inner[0]![1] as PDFStream)), false);
  assert.equal(await appearsAnywhere(r.bytes, "/G Do"), false, "원래 F 가 남았다");
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false, "원래 G 가 남았다");
  assert.equal(r.detail.redactionReports![0]!.rewrite.formCopies, 2);
});

/** 폼 Fm0 이 그 안에서 그림 Im0([20,20,100,100])을 그리는 200×200 쪽(own: 폼 자기 /Resources 에 Im0, 아니면 쪽 자원에 두고 물려받음) */
async function formImageDoc(own: boolean): Promise<Uint8Array> {
  const { PDFDocument } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const page = doc.addPage([200, 200]);
  const im = addFlateImage(ctx, GRAY8, GRAY);
  const form = ctx.register(ctx.stream("q 80 0 0 80 20 20 cm /Im0 Do Q", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 200], ...(own ? { Resources: { XObject: { Im0: im } } } : {}) } as never));
  page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream("/Fm0 Do")));
  page.node.set(PDFName.of("Resources"), ctx.obj({ XObject: own ? { Fm0: form } : { Fm0: form, Im0: im } }));
  return doc.save({ useObjectStreams: false });
}

/** 다시 쓴 그림의 표본이 왼쪽 4열만 0 이고 나머지는 원래 값 */
function assertLeftFilled(samples: Uint8Array): void {
  for (let i = 0; i < samples.length; i++) assert.equal(samples[i], i % 8 < 4 ? 0 : GRAY8[i], `표본 ${i}`);
}

test("5: 폼 안 그림 일부 → 폼 사본 자원에 다시 쓴 그림, 영역 칸 채움, 원래 표본은 결과에 없다", async () => {
  const bytes = await formImageDoc(true);
  assert.ok(await appearsAnywhere(bytes, GRAY8));
  const r = await saved(bytes, [["a:0", AREA_LEFT]]);
  const p = await pageOf(r.bytes);
  const copy = copyOf(p.xo);
  const images = [...subOf(p.ctx, copy.stream, "XObject")];
  assert.deepEqual(images.map(([n]) => n), ["RdI0"], "원래 그림 이름은 빠지고 다시 쓴 그림만");
  assert.ok(streamText(copy.stream).includes("/RdI0 Do"));
  assertLeftFilled(decodePDFRawStream(images[0]![1] as PDFRawStream).decode());
  assert.equal(await appearsAnywhere(r.bytes, GRAY8), false, "원래 표본이 남았다");
  const rep = r.detail.redactionReports![0]!;
  assert.deepEqual([rep.areas[0]!.counts.imagesPartial, rep.rewrite.images, rep.rewrite.formCopies], [1, 1, 1]);
});

test("6: 자기 /Resources 없는 폼에 다시 쓴 그림 → 사본이 자기 /Resources(물려받던 쪽 자원의 복제 + 새 이름), 쪽 자원 사전은 고치지 않는다", async () => {
  const bytes = await formImageDoc(false);
  const r = await saved(bytes, [["a:0", AREA_LEFT]]);
  const p = await pageOf(r.bytes);
  const copy = copyOf(p.xo);
  const own = p.ctx.lookup(copy.stream.dict.get(PDFName.of("Resources")));
  assert.ok(own instanceof PDFDict, "사본이 자기 /Resources 를 가진다");
  assert.notEqual(own, p.res);
  assert.ok(subOf(p.ctx, copy.stream, "XObject").has("RdI0"));
  assert.equal(p.xo.has("RdI0"), false, "새 그림 이름이 쪽 자원에 걸렸다(쪽 자원을 고쳤다)");
  assertLeftFilled(decodePDFRawStream(subOf(p.ctx, copy.stream, "XObject").get("RdI0") as PDFRawStream).decode());
  assert.equal(await appearsAnywhere(r.bytes, GRAY8), false, "원래 표본이 남았다(쪽 자원의 Im0 이 둘째 걸음에서 빠져야 한다)");
});

test("7: 폼 사본 사전에 /PieceInfo·/Metadata 없음, /BBox·/Matrix·/Group 은 같다", async () => {
  const bytes = await redactDoc([DRAW], (doc) => {
    const ctx = doc.context;
    const f = addFormStream(doc, FORM_TEXT, undefined, {
      Matrix: [1, 0, 0, 1, 0, 0], Group: { S: "Transparency" }, PieceInfo: { App: { Private: 1 } }, Metadata: ctx.register(ctx.stream("<x:xmpmeta/>", { Type: "Metadata", Subtype: "XML" })),
    });
    setXObjects(doc, 0, { Fm0: f });
  });
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const p = await pageOf(r.bytes);
  const copy = copyOf(p.xo).stream;
  const has = (k: string) => copy.dict.has(PDFName.of(k));
  assert.deepEqual([has("PieceInfo"), has("Metadata"), has("DecodeParms")], [false, false, false]);
  assert.equal(p.ctx.lookup(copy.dict.get(PDFName.of("BBox")))!.toString(), "[ 0 -10 40 30 ]");
  assert.equal(p.ctx.lookup(copy.dict.get(PDFName.of("Matrix")))!.toString(), "[ 1 0 0 1 0 0 ]");
  assert.equal((p.ctx.lookup(copy.dict.get(PDFName.of("Group"))) as PDFDict).get(PDFName.of("S")), PDFName.of("Transparency"));
});

test("7b(최종 검토 I2): 폼 사본 사전은 허용 목록 — /AF(연관 파일)·/PtData·/Measure·/Ref·/OPI·/Name·/LastModified·모르는 열쇠가 빠지고, 연관 파일 내용이 결과에 없다", async () => {
  const SECRET = "SECRET-AF-PAYLOAD-12345";
  const bytes = await redactDoc([DRAW], (doc) => {
    const ctx = doc.context;
    const ef = ctx.register(ctx.stream(SECRET, { Type: "EmbeddedFile" }));
    const fs = ctx.register(ctx.obj({ Type: "Filespec", F: "data.csv", UF: "data.csv", AFRelationship: "Source", EF: { F: ef } }));
    const oc = ctx.register(ctx.obj({ Type: "OCG", Name: "L" }));
    const f = addFormStream(doc, FORM_TEXT, undefined, {
      FormType: 1, Matrix: [1, 0, 0, 1, 0, 0], Group: { S: "Transparency" }, OC: oc, StructParents: 3, AF: [fs], PtData: { Type: "PtData" }, Measure: { Type: "Measure" },
      Ref: { F: fs, Page: 0 }, OPI: { "1.3": { Type: "OPI" } }, Name: "Fm0", LastModified: "D:20260101", FooPrivate: { Secret: 1 },
    });
    setXObjects(doc, 0, { Fm0: f });
  });
  assert.ok(await appearsAnywhere(bytes, SECRET), "양성 대조: 원본에는 연관 파일 내용이 있다");
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const p = await pageOf(r.bytes);
  const copy = copyOf(p.xo).stream;
  const keys = copy.dict.keys().map((k) => k.decodeText()).filter((k) => k !== "Length").sort();
  assert.deepEqual(keys, ["BBox", "Filter", "FormType", "Group", "Matrix", "OC", "Resources", "StructParents", "Subtype", "Type"].sort());
  assert.equal(await appearsAnywhere(r.bytes, SECRET), false, "연관 파일 내용이 결과에 남았다");
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false);
  assert.equal(p.xo.has("Fm0"), false, "원래 폼 이름(D17)");
});

// 까닭은 쪽 수준의 같은 글자와 같다(쪽의 "BT /F1 0 Tf … Tj" 도 glyph-width — 크기 0 글자는 뒤 글자 자리를 믿을 수 없다, redact-glyphs.ts pageBlockOf)
test("9: 적용된 영역이 폼 F 의 0 Tf 글자에 걸치면 redact-blocked(apply), report 에서는 막힘과 reasons", async () => {
  const bytes = await formDoc([DRAW], "BT /F1 0 Tf 0 0 Td (XAB) Tj ET");
  const t = await redactSession(bytes);
  const e = errorOf(await t.build(withArea(t.state, "a:0", [95, 590, 140, 625])));
  assert.equal(e.code, "redact-blocked");
  assert.deepEqual(e.redact, { pages: [{ page: "a:0", areas: [{ id: 1, reason: "glyph-width" }] }] });
  const plan = await planOf(t, [["a:0", [95, 590, 140, 625]]]);
  assert.deepEqual([plan.pages[0]!.areas[0]!.blocked, plan.pages[0]!.areas[0]!.reasons], ["glyph-width", ["glyph-width"]]);
});

test("10: 확인 창의 셈 = 내려받기의 셈(1·4·5 의 상태, formObjectsKept 포함)", async () => {
  const nested = await redactDoc([DRAW], (doc) => {
    const g = addFormStream(doc, FORM_TEXT);
    setXObjects(doc, 0, { Fm0: addFormStream(doc, "q /G Do Q", { XObject: { G: g } }) });
  });
  const cases: [Uint8Array, [PageId, Box][]][] = [
    [await formDoc([DRAW, DRAW]), [["a:0", AREA_A]]],
    [nested, [["a:0", AREA_A]]],
    [await formImageDoc(true), [["a:0", AREA_LEFT]]],
  ];
  for (const [bytes, areas] of cases) {
    const r = await saved(bytes, areas);
    const plan = await planOf(r.t, areas);
    assert.deepEqual(plan.pages, r.detail.redactionReports);
    assert.deepEqual([plan.imageObjectsKept, plan.formObjectsKept], [r.detail.redactions!.imageObjectsKept, r.detail.redactions!.formObjectsKept]);
  }
  assert.equal((await planOf((await saved(cases[0]![0], cases[0]![1])).t, cases[0]![1])).formObjectsKept, 1);
});

test("11: 암호 문서에서 1 이 성립한다(같은 암호로 다시 잠근다)", async () => {
  const plain = await reopen(await formDoc([DRAW]));
  plain.encrypt({ userPassword: "pw-1234", ownerPassword: "owner-9" });
  const bytes = await plain.save({ rewrite: true, useObjectStreams: false });
  const r = await saved(bytes, [["a:0", AREA_A]], "pw-1234");
  await assert.rejects(reopen(r.bytes));
  await assertFormARemoved(bytes, r.bytes, "pw-1234");
});

test("12: 폼이 있어도 영역과 무관한 쪽 → 사본을 만들지 않고 쪽 Do 이름 그대로", async () => {
  const r = await saved(await formDoc([`${TEXT} q 1 0 0 1 300 300 cm /Fm0 Do Q`]), [["a:0", AREA_A]]);
  const p = await pageOf(r.bytes);
  assert.deepEqual([...p.xo.keys()], ["Fm0"]);
  assert.ok(p.content.includes("/Fm0 Do"));
  assert.equal(r.detail.redactionReports![0]!.rewrite.formCopies, 0);
  assert.ok((await pdfjsStrings(r.bytes)).pages[0]!.text.includes("XAB"), "폼 글은 그대로");
});

test("13: 쪽 셋이 자원 사전 하나를 나눠 쓰고 쪽마다 자기 폼 — 쪽 1 의 F1 글자를 가리면 F1 원래 내용이 결과에 없고 쪽 2·3 은 그대로, formObjectsKept 0", async () => {
  const marks = ["(XAB)", "(XCD)", "(XEF)"];
  const draw = (k: number) => `q 1 0 0 1 100 600 cm /F${k} Do Q`;
  const bytes = await redactDoc([draw(1), draw(2), draw(3)], (doc) => addSharedForms(doc, marks.map((m) => `BT /F1 20 Tf 0 0 Td ${m} Tj ET`), BBOX));
  assert.ok(await appearsAnywhere(bytes, "(XAB)"), "양성 대조");
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false, "F1 원래 내용이 나눠 쓰는 자원으로 남았다");
  for (const i of [1, 2]) assert.equal(diffPixels(await rasterPage(bytes, i + 1), await rasterPage(r.bytes, i + 1)), 0, `쪽 ${i + 1}`);
  assert.ok((await pdfjsStrings(r.bytes)).pages[2]!.text.includes("XEF"));
  assert.equal(r.detail.redactions!.formObjectsKept, 0);
});

test("14: 폼 사본이 원래 자원을 나눠 쓰는데 그 자원이 F1 자신을 이름으로 가짐 → 사본 자원은 복제되어 그 이름이 빠지고 F1 이 결과에 없다", async () => {
  const bytes = await redactDoc([`q 1 0 0 1 100 600 cm /F1 Do Q`], (doc) => addSharedForms(doc, [FORM_TEXT], BBOX, true));
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const p = await pageOf(r.bytes);
  const copy = copyOf(p.xo);
  assert.equal(subOf(p.ctx, copy.stream, "XObject").has("F1"), false, "사본 자원에 원래 F1 이름이 남았다");
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false);
  assert.equal(r.detail.redactions!.formObjectsKept, 0);
});

/** UTF-16BE "비밀" */
const SECRET = Uint8Array.of(0xfe, 0xff, 0xbe, 0x44, 0xbc, 0x00);

test("15: 폼 안 /Span /P0 BDC … EMC 의 글자를 빼면 결과에 그 /ActualText 가 없고, 사본 /Properties 의 원래 이름 /P0 도 대체 글 없는 복제", async () => {
  const bytes = await redactDoc([DRAW], (doc) => {
    const props = { P0: doc.context.obj({ ActualText: PDFHexString.of("FEFFBE44BC00") }) };
    const f = addFormStream(doc, `/Span /P0 BDC ${FORM_TEXT} EMC`, { Properties: props });
    setXObjects(doc, 0, { Fm0: f });
  });
  assert.ok(await appearsAnywhere(bytes, SECRET), "양성 대조");
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, SECRET), false, "가린 글의 대체 글이 남았다");
  const p = await pageOf(r.bytes);
  const props = subOf(p.ctx, copyOf(p.xo).stream, "Properties");
  assert.ok(props.has("P0"));
  for (const [, v] of props) assert.equal((v as PDFDict).has(PDFName.of("ActualText")), false);
});

test("인라인-폼-사본(6c M7): 폼 안 인라인 그림의 왼쪽 절반 → 사본 안 인라인이 다시 쓰이고(왼쪽 4열 0) 원래 16진은 결과에 없다", async () => {
  const { PDFDocument } = await import("@cantoo/pdf-lib");
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const page = doc.addPage([200, 200]);
  const form = ctx.register(ctx.stream(`q 80 0 0 80 20 20 cm ${inlineGray8()} Q`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 200], Resources: {} } as never));
  page.node.set(PDFName.of("Contents"), ctx.register(ctx.stream("/Fm0 Do")));
  page.node.set(PDFName.of("Resources"), ctx.obj({ XObject: { Fm0: form } }));
  const bytes = await doc.save({ useObjectStreams: false });
  const hex = inlineGray8().split(" ID ")[1]!.split(">")[0]!;
  assert.ok(await appearsAnywhere(bytes, hex), "양성 대조");
  const r = await saved(bytes, [["a:0", AREA_LEFT]]);
  const p = await pageOf(r.bytes);
  const inline = inlineIn(streamText(copyOf(p.xo).stream));
  assert.ok(inline !== null, "사본 안에 인라인이 없다");
  assertLeftFilled(inline.samples);
  assert.equal(await appearsAnywhere(r.bytes, hex), false, "원래 인라인 16진이 남았다");
  assert.deepEqual([r.detail.redactionReports![0]!.areas[0]!.counts.imagesPartial, r.detail.redactionReports![0]!.rewrite.images], [1, 1]);
});

/** 간접 객체 하나의 비교용 글(스트림은 사전 + 바이트 16진) */
const objSig = (o: unknown): string => (o instanceof PDFRawStream ? `${o.dict.toString()} stream ${Buffer.from(o.contents).toString("hex")}` : String(o));

/**
 * 저장 앞뒤로 바뀐(더해진·빠진·글이 달라진) 간접 객체 가운데 문서 뼈대(카탈로그·정보 사전·쪽 나무·쪽 사전·객체 스트림·교차 참조)와 쪽 0 의 내용 스트림이
 * 아닌 것의 목록. 쪽 사전은 /Parent·/Contents 를 뺀 나머지가 같아야 뼈대로 친다(고침 1 M5)
 */
function strayChanges(before: PDFDocument, after: PDFDocument): string[] {
  const sigs = (d: PDFDocument) => new Map(d.context.enumerateIndirectObjects().map(([r, o]) => [r.toString(), o]));
  const a = sigs(before), b = sigs(after);
  const contents = (d: PDFDocument) => {
    const c = d.getPage(0).node.get(PDFName.of("Contents"));
    return new Set((c instanceof PDFArray ? c.asArray() : c === undefined ? [] : [c]).map(String));
  };
  const content = new Set([...contents(before), ...contents(after)]);
  const pageRest = (o: unknown) => (o instanceof PDFDict ? o.entries().filter(([k]) => !["Parent", "Contents"].includes(k.decodeText())).map(([k, v]) => `${k}${v}`).join() : String(o));
  const out: string[] = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k), y = b.get(k);
    if (x !== undefined && y !== undefined && objSig(x) === objSig(y)) continue;
    const type = [x, y].map((o) => (o instanceof PDFDict ? o.lookup(PDFName.of("Type")) : o instanceof PDFStream ? o.dict.lookup(PDFName.of("Type")) : undefined)?.toString() ?? "");
    const skeleton = ["/Catalog", "/Pages", "/ObjStm", "/XRef"].includes(type[0] || type[1]!) || k === String(before.context.trailerInfo.Info) || k === String(after.context.trailerInfo.Info);
    const page = type[0] === "/Page" && type[1] === "/Page" && pageRest(x) === pageRest(y);
    if (!skeleton && !page && !content.has(k)) out.push(`${k} ${type.join("->")}`);
  }
  return out;
}

// 5단계 B2 과제 10(D34 스위치 지움): 옛 시험은 폼 모드 "b1" 으로 다시 저장해 바이트가 같은지 봤다. 견줄 모드가 없어져, 같은 성질(영역과 무관한 폼·그림·
// 인라인은 손대지 않는다)을 구조로 본다 — 원래 객체의 스트림 바이트 그대로, 사본(RdF) 없음, 다시 쓰기·통째로 지움 사실 0, 인라인·Do 그대로.
// 고침 1(M5): 쪽 /Resources 가 글 그대로(같은 참조)이고, 바뀐 객체는 뼈대와 쪽 0 의 내용 스트림뿐이며, 내용은 가린 글 조각 뒤가 바이트 그대로다
test("약속 16-③: 폼·그림·인라인이 영역과 무관한 쪽은 그 객체를 손대지 않는다(사본 없음·다시 쓰기 0·원래 바이트 그대로)", async () => {
  // 셋째: 폼·그림 XObject·인라인 그림이 모두 영역 밖에 있는 쪽(8b 검토 M4)
  const mixed = await redactDoc([`${TEXT} q 1 0 0 1 300 300 cm /Fm0 Do Q q 40 0 0 40 300 100 cm /Im0 Do Q q 40 0 0 40 400 100 cm ${inlineGray8()} Q`], (doc, ctx) => {
    setXObjects(doc, 0, { Fm0: addFormStream(doc, FORM_TEXT), Im0: addFlateImage(ctx, GRAY8, GRAY) });
  });
  const docs = [await redactDoc([TEXT, TEXT]), await formDoc([`${TEXT} q 1 0 0 1 300 300 cm /Fm0 Do Q`]), mixed];
  for (const bytes of docs) {
    const before = await pageOf(bytes);
    const r = await saved(bytes, [["a:0", AREA_A]]);
    const after = await pageOf(r.bytes);
    assert.deepEqual([...after.xo.keys()].sort(), [...before.xo.keys()].sort(), "무관한 폼·그림이 그대로 남고 사본이 없다");
    for (const [name, s] of before.xo) {
      const kept = after.xo.get(name)!;
      assert.ok(kept instanceof PDFRawStream && s instanceof PDFRawStream);
      assert.deepEqual((kept as PDFRawStream).contents, (s as PDFRawStream).contents, `${name} 스트림 바이트가 바뀌었다`);
    }
    assert.equal(String(after.res), String(before.res), "쪽 /Resources 가 바뀌었다");
    assert.deepEqual(strayChanges(before.doc, after.doc), [], "뼈대·내용 스트림 밖의 객체가 바뀌었다");
    const rest = before.content.slice(TEXT.length);
    assert.ok(after.content.includes(rest), `가린 글 조각 뒤의 내용이 바뀌었다: ${after.content}`);
    const report = r.detail.redactionReports![0]!;
    assert.deepEqual([report.rewrite, report.whole], [emptyRewrite(), emptyWhole()]);
    assert.equal(r.detail.redactions!.formObjectsKept, 0);
    if (bytes === mixed) {
      assert.ok(inlineIn(after.content) !== null && after.content.includes("/Im0 Do") && after.content.includes("/Fm0 Do"), after.content);
      assert.deepEqual(inlineIn(after.content)!.samples, inlineIn(before.content)!.samples, "무관한 인라인 표본이 바뀌었다");
    }
  }
});

test("D16(폼 모드 켬): /Subtype 없는 XObject 와 겹친 영역만 form 으로 막는다 — 폼 안 글자는 이제 막지 않는다", async () => {
  const bytes = await formDoc([DRAW]);
  const t = await redactSession(bytes);
  const plan = await planOf(t, [["a:0", AREA_A]]);
  assert.deepEqual([plan.pages[0]!.areas[0]!.blocked, plan.pages[0]!.areas[0]!.counts.glyphs], [null, 1]);
});

// ── 과제 8b 고침 1(8b 검토 M1·M2·M3·M6) ──

const META_KEYS = ["Metadata", "OPI", "Alternates"] as const;
/** 딸린 자료(/Metadata·/OPI·/Alternates)를 단 8×8 회색 그림 */
function imageWithExtras(ctx: PDFContext): PDFRef {
  const meta = ctx.register(ctx.stream("<x:xmpmeta>IMGMETA</x:xmpmeta>", { Type: "Metadata", Subtype: "XML" }));
  return addFlateImage(ctx, GRAY8, { ...GRAY, Metadata: meta, OPI: { "1.3": { Type: "OPI" } }, Alternates: [] } as never);
}
const extrasOf = (ctx: PDFContext, s: PDFStream): string[] => META_KEYS.filter((k) => ctx.lookup(s.dict.get(PDFName.of(k))) !== undefined);

/**
 * 쪽 0 이 Fm0(그림 Im0 — 딸린 자료 있음 — 를 [20,20,100,100] 에 그림)과 Fm1(FORM_TEXT, (100,600))을 부르고, 쪽 1 은 Im0 을 직접 그린다(Im0 이 결과에 남게).
 * 612×792 쪽(redactDoc)
 */
const twoFormsDoc = () =>
  redactDoc(["/Fm0 Do q 1 0 0 1 100 600 cm /Fm1 Do Q", IMG_ON_PAGE], (doc, ctx) => {
    const im = imageWithExtras(ctx);
    const fm0 = ctx.register(ctx.stream("q 80 0 0 80 20 20 cm /Im0 Do Q", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 200], Resources: { XObject: { Im0: im } } } as never));
    setXObjects(doc, 0, { Fm0: fm0, Fm1: addFormStream(doc, FORM_TEXT) });
    setXObjects(doc, 1, { Im0: im });
  });
const IMG_ON_PAGE = "q 80 0 0 80 20 20 cm /Im0 Do Q";

test("(고침 1 M1) 폼 사본 하나가 실패하면 쪽 전체 content-unreadable — 쪽 내용·/Resources 원래 그대로, 앞서 뜬 사본의 원래 그림 딸린 자료도 그대로, apply 는 출력 없이 거절", async () => {
  const bytes = await twoFormsDoc();
  const pdf = await reopen(bytes);
  const { state } = await session([["a", bytes]]);
  const s = withArea(withArea(state, "a:0", AREA_LEFT), "a:0", AREA_A);
  const leaf = pdf.getPage(0).node;
  const before = { content: readPageContent(pdf.context, leaf)!.bytes, resources: leaf.get(PDFName.of("Resources")) };
  const im = (pdf.context.lookup(pdf.getPage(1).node.Resources()!.get(PDFName.of("XObject"))) as PDFDict).lookup(PDFName.of("Im0"), PDFStream);
  failFormCopyForTest(1); // 둘째 사본(Fm1)에서 실패 — 첫째(Fm0)는 이미 만들어져 record 됐다
  try {
    const targets = redactTargets(pdf.context, pdf.getPages().map((p) => p.ref), s.order, s, new Map());
    const r = await writeRedactions(pdf, targets, "report", { loadCMap: nodeCMaps, images: new RedactImageStore(NODE_DECODER_ENV) });
    assert.equal(r.reports[0]!.pageBlocked, "content-unreadable");
    assert.deepEqual(r.reports[0]!.areas.map((a) => a.blocked), ["content-unreadable", "content-unreadable"]);
    assert.deepEqual([r.written.length, r.goneForms.length, r.goneImages.length, r.copies.length], [0, 0, 0, 0], "부분 출력이 없다");
    assert.deepEqual(readPageContent(pdf.context, leaf)!.bytes, before.content, "쪽 내용이 바뀌었다");
    assert.equal(leaf.get(PDFName.of("Resources")), before.resources, "쪽 /Resources 가 되돌려지지 않았다");
    assert.deepEqual(extrasOf(pdf.context, im), [...META_KEYS], "막힌 쪽인데 원래 그림의 딸린 자료를 지웠다");
    const t = await redactSession(bytes);
    const e = errorOf(await t.build(s));
    assert.equal(e.code, "redact-blocked");
    assert.deepEqual(e.redact, { pages: [{ page: "a:0", areas: [{ id: 1, reason: "content-unreadable" }, { id: 2, reason: "content-unreadable" }] }] });
  } finally {
    failFormCopyForTest(null);
  }
});

test("(고침 1 M3) 폼 안에서 다시 쓴 그림이 다른 쪽에 남으면 그 원래 그림의 /Metadata·/OPI·/Alternates 를 뺀다(6c M8 의 폼판)", async () => {
  const bytes = await twoFormsDoc();
  assert.ok(await appearsAnywhere(bytes, "IMGMETA"), "양성 대조: 원본에는 그림 메타데이터가 있다");
  const r = await saved(bytes, [["a:0", AREA_LEFT]]);
  const p1 = await pageOf(r.bytes, 1);
  const im = p1.xo.get("Im0")!;
  assert.deepEqual(extrasOf(p1.ctx, im), []);
  assert.equal(await appearsAnywhere(r.bytes, "IMGMETA"), false);
  assert.equal(r.detail.redactions!.imageObjectsKept, 1, "쪽 1 이 그려 원래 그림은 남는다");
});

/**
 * 쪽 0: 자기 자원 사전 R0(Fm0 → F)을 F 도 /Resources 로 나눠 가진다(C1 — 사본이 R0 을 물려받으면 F 이름이 남는다).
 * 쪽 1: 풀 수 없는 폼 Bad 를 그린다 — 둘째 걸음은 읽지 못한 내용이 있으면 아무 이름도 빼지 않으므로, 첫째 걸음(쪽 쓰기의 이름 빼기)만이 F 를 끊는다
 */
const selfHeldDoc = () =>
  redactDoc([DRAW, "q 1 0 0 1 300 300 cm /Bad Do Q"], (doc, ctx) => {
    const fonts = doc.getPage(0).node.Resources()!.get(PDFName.of("Font"));
    const r0 = ctx.register(ctx.obj({ Font: fonts }));
    const f = ctx.register(ctx.stream(FORM_TEXT, { Type: "XObject", Subtype: "Form", BBox: [...BBOX], Resources: r0 } as never));
    ctx.lookup(r0, PDFDict).set(PDFName.of("XObject"), ctx.obj({ Fm0: f }));
    doc.getPage(0).node.set(PDFName.of("Resources"), r0);
    const bad = ctx.register(ctx.stream("not flate at all", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10], Filter: "FlateDecode" } as never));
    doc.getPage(1).node.set(PDFName.of("Resources"), ctx.obj({ Font: fonts, XObject: { Bad: bad } }));
  });

test("(고침 1 M2) 둘째 걸음이 아무것도 빼지 못할 때(다른 쪽에 읽지 못한 폼) — 첫째 걸음이 쪽 자원 사본·사본 자원(복제 규칙 ③·dropUnused)에서 원래 폼 이름을 뺀다", async () => {
  const bytes = await selfHeldDoc();
  assert.ok(await appearsAnywhere(bytes, "(XAB)"), "양성 대조");
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const p = await pageOf(r.bytes);
  assert.equal(p.xo.has("Fm0"), false, "쪽 자원 사본에 원래 폼 이름이 남았다(goneFormNames)");
  const copy = copyOf(p.xo);
  assert.equal(subOf(p.ctx, copy.stream, "XObject").has("Fm0"), false, "사본 자원에 원래 폼 이름이 남았다(holdsGone·dropUnused)");
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false, "원래 폼 내용이 결과에 남았다");
  assert.equal(r.detail.redactions!.formObjectsKept, 0);
});

test("(고침 1 M6 — 탐침 P8) Type3 글리프가 쪽 자원의 Fm0 을 부르면 원래 Fm0 이름이 사본 옆에 남고 formObjectsKept 1", async () => {
  const bytes = await redactDoc([`${DRAW} BT /T3 1 Tf 300 300 Td (a) Tj ET`], (doc, ctx) => {
    const leaf = doc.getPage(0).node;
    setXObjects(doc, 0, { Fm0: addFormStream(doc, FORM_TEXT) });
    const proc = ctx.register(ctx.stream("1000 0 d0 /Fm0 Do"));
    const t3 = ctx.register(ctx.obj({
      Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1000, 1000], FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      CharProcs: { a: proc }, Encoding: { Type: "Encoding", Differences: [97, "a"] }, FirstChar: 97, LastChar: 97, Widths: [1000],
    } as never));
    (ctx.lookup(leaf.Resources()!.get(PDFName.of("Font"))) as PDFDict).set(PDFName.of("T3"), t3);
  });
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const p = await pageOf(r.bytes);
  assert.ok(p.xo.has("Fm0"), `Type3 글리프가 쓰는 원래 이름이 빠졌다: ${[...p.xo.keys()].join(",")}`);
  assert.ok(p.content.includes(`/${copyOf(p.xo).name} Do`), p.content);
  assert.equal(r.detail.redactions!.formObjectsKept, 1);
});
