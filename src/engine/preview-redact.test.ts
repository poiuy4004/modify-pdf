// 가리기를 미리보기에 쓰기(5단계 B1 과제 6d — 계획 D17·D24, 개정 1 M9, 약속 16-①).
// 미리보기 두 길(page-preview.ts): subset 길은 저장 경로(rewritePipeline) 그대로라 가리기가 돌고, copy 길은 새 문서에 개체를 쓴 뒤 flush·가리기·쪽 정리를 잇는다.
// 화면은 가린 결과만 본다(D24) — 미리보기 바이트의 쪽 내용·PDF.js 글에 가린 글이 없고 영역 가운데가 검정이어야 한다.
// copy 길은 쓸기가 없어 가린 옛 스트림이 미리보기 바이트에 남는다(M9 — 화면 표시용, 밖으로 나가지 않음). 시험은 이것으로 어느 길을 탔는지도 가린다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import { insertBlank } from "../core/page-ops.ts";
import { putLineEdit } from "../core/line-edits.ts";
import { computeLines } from "./line-requests.ts";
import { screenPreviewState } from "../core/preview-state.ts";
import { ImagePrepCache } from "./image-prep.ts";
import { LineShelf } from "./line-shelf.ts";
import type { OpenedDocument } from "./open.ts";
import { buildPreview } from "./page-preview.ts";
import { NormalizedShelf } from "./preview-shelf.ts";
import type { AssetPayload } from "./protocol.ts";
import type { Held } from "./session.ts";
import { session } from "./test-support/build-check.ts";
import { fontPayload } from "./test-support/fonts.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { nodeCMaps, readPage } from "./test-support/line-docs.ts";
import { pdfjsStrings } from "./test-support/pdfjs-strings.ts";
import { near as nearColor } from "./test-support/pdfjs-raster.ts";
import { drawPage, withObjects } from "./test-support/preview-docs.ts";
import { BAND, formLineDoc } from "./test-support/redact-form-line-docs.ts";
import { DRAW, FORM_MC, elem, mcr, taggedDoc } from "./test-support/redact-form-struct-docs.ts";
import { AREA_A, TEXT, addForm, addRawXObject, errorOf, redactDoc, redactSession, withArea } from "./test-support/redact-docs.ts";
import { textObj } from "./test-support/text-docs.ts";
import { image, jpegOf } from "./test-support/object-docs.ts";
import { RedactImageStore } from "./redact-image-store.ts";
import { NODE_DECODER_ENV } from "./test-support/decoder-env.ts";
import { AREA_LEFT, GRAY8, IMG_DRAW, addFlateImage, imagePdf, inlineGray8, inlineIn } from "./test-support/redact-image-docs.ts";
import { readPageContent } from "./page-content.ts";
import { textOf } from "./test-support/line-docs.ts";

const BLACK = [0, 0, 0] as const;
const FONTS: AssetPayload = { images: {}, fonts: fontPayload("sans-400") };
/** 3단계 글상자 "HIDE"(가운데 300,300)와 그것을 덮는 영역 */
const HIDE = () => textObj("HIDE", { frame: { cx: 300, cy: 300, w: 200, h: 60, angle: 0 } });
const HIDE_AREA: Box = [190, 260, 410, 340];

/** 원본 "a" 하나를 쥔 워커 세션 상태(정규화본 선반·줄 선반 — CMap 로더는 node 의 것) */
async function held(bytes: Uint8Array): Promise<{ held: Held; state: DocState }> {
  const { sources, state } = await session([["a", bytes]]);
  const h: Held = { sources: sources as Map<SourceId, OpenedDocument>, base: "a", normalized: new NormalizedShelf(), images: new ImagePrepCache(), lines: new LineShelf(nodeCMaps), redactImages: new RedactImageStore(NODE_DECODER_ENV) };
  return { held: h, state };
}

const pathOf = async (h: Held): Promise<string> => (await h.normalized.get("a", h.sources.get("a")!)).path;

async function preview(h: Held, state: DocState, page: PageId, assets: AssetPayload = FONTS): Promise<Uint8Array> {
  return new Uint8Array((await buildPreview(h, screenPreviewState(state, page), assets)).bytes);
}

/** 바탕 카탈로그에 /AcroForm 을 단 문서(그 원본의 미리보기는 subset 길) */
const subsetDoc = (contents: readonly string[], tweak?: Parameters<typeof redactDoc>[1]) =>
  redactDoc(contents, (doc, ctx) => {
    doc.catalog.set(PDFName.of("AcroForm"), ctx.obj({ Fields: [] }));
    tweak?.(doc, ctx);
  });

const textOfPage = async (bytes: Uint8Array): Promise<string> => (await pdfjsStrings(bytes)).pages[0]!.text;

/** 글자 A 가 빠짐: 쪽 내용의 글자 = X·B(원점 그대로), PDF.js 글에 A 없음, 영역 가운데 검정 */
async function assertARemoved(bytes: Uint8Array): Promise<void> {
  const read = await readPage(await PDFDocument.load(bytes, { updateMetadata: false }), 0);
  assert.ok(read !== null);
  assert.deepEqual(read.glyphs.map((g) => ({ text: g.text, x: g.x, y: g.y })), [{ text: "X", x: 100, y: 600 }, { text: "B", x: 120, y: 600 }]);
  const text = await textOfPage(bytes);
  assert.ok(!text.includes("A") && text.includes("X") && text.includes("B"), text);
  const px = (await drawPage(bytes, 1)).at(115, 607);
  assert.ok(nearColor(px, BLACK), `영역 가운데 화소 ${px.join()}`);
}

/** 3단계 글상자 "HIDE" 가 빠짐(PDF.js 글) + 영역 가운데 검정 */
async function assertHideRemoved(bytes: Uint8Array): Promise<void> {
  const text = await textOfPage(bytes);
  assert.equal(/[HIDE]/.test(text.replace(/X|A|B/g, "")), false, text);
  const px = (await drawPage(bytes, 1)).at(300, 300);
  assert.ok(nearColor(px, BLACK), `영역 가운데 화소 ${px.join()}`);
}

test("copy 길(원본 쪽): 글자 A·3단계 글상자가 영역에 걸치면 미리보기에서 빠지고 검은 상자", async () => {
  const { held: h, state } = await held(await redactDoc([TEXT]));
  assert.equal(await pathOf(h), "copy");
  const base = withObjects(state, { "a:0": [HIDE()] });
  assert.ok((await textOfPage(await preview(h, base, "a:0"))).includes("HIDE"), "영역 없이는 글상자가 보인다");
  const out = await preview(h, withArea(withArea(base, "a:0", AREA_A), "a:0", HIDE_AREA), "a:0");
  await assertARemoved(out);
  await assertHideRemoved(out);
  // M9 고정: copy 길은 쓸기가 없어 옛 스트림이 남는다(이 길을 탔다는 판별자이기도 하다). copy 길에 쓸기를 넣으면 이 단언을 뒤집는다
  assert.equal(await appearsAnywhere(out, "(XAB)"), true, "copy 길은 쓸기가 없어 옛 스트림이 남는다(M9) — 이 길을 탔다");
});

/** 쪽 0 에 빨간 외형(/AP)의 Square 주석 [400,100,500,160](고유 글 ANNOT-SECRET) */
const squareAnnot: Parameters<typeof redactDoc>[1] = (doc, ctx) => {
  const ap = ctx.register(ctx.stream("% ANNOT-SECRET\n1 0 0 rg 0 0 100 60 re f", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 60] }));
  const annot = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Square", Rect: [400, 100, 500, 160], Contents: "ANNOT-SECRET", AP: { N: ap } }));
  doc.getPage(0).node.set(PDFName.of("Annots"), ctx.obj([annot]));
};

/** 미리보기 쪽의 주석 Subtype·그림 XObject 이름 */
async function annotsAndImages(bytes: Uint8Array): Promise<{ annots: string[]; images: string[] }> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const leaf = pdf.getPage(0).node;
  const annots = (leaf.lookupMaybe(PDFName.of("Annots"), PDFArray)?.asArray() ?? []).map((a) => String(pdf.context.lookup(a, PDFDict).get(PDFName.of("Subtype"))));
  const xobjects = leaf.Resources()?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  const images = (xobjects?.entries() ?? []).filter(([, v]) => pdf.context.lookup(v, PDFStream).dict.get(PDFName.of("Subtype")) === PDFName.of("Image")).map(([k]) => k.decodeText());
  return { annots, images };
}

test("copy 길(원본 쪽): 영역과 겹친 외형 주석은 /Annots·화소에서 빠지고, 영역이 다 덮는 3단계 그림은 이름까지 빠진다(⑩ 화면 쪽)", async () => {
  const { held: h, state } = await held(await redactDoc([TEXT], squareAnnot));
  assert.equal(await pathOf(h), "copy");
  const assets: AssetPayload = { images: { img1: jpegOf("#00ff00") }, fonts: {} };
  const s = withObjects(state, { "a:0": [image("img1", { cx: 200, cy: 150, w: 40, h: 40 })] });
  const before = await preview(h, s, "a:0", assets);
  const kept = await annotsAndImages(before);
  assert.deepEqual([kept.annots, kept.images.length], [["/Square"], 1], "영역 없이는 주석·새 그림이 있다");
  assert.ok(nearColor((await drawPage(before, 1)).at(480, 130), [255, 0, 0]), "영역 없이는 주석 외형이 그려진다");
  const out = await preview(h, withArea(withArea(s, "a:0", [390, 90, 440, 170]), "a:0", [170, 120, 230, 180]), "a:0", assets);
  assert.deepEqual(await annotsAndImages(out), { annots: [], images: [] });
  const raster = await drawPage(out, 1);
  assert.ok(nearColor(raster.at(480, 130), [255, 255, 255]), `영역 밖 주석 외형 자리 ${raster.at(480, 130).join()}`);
  assert.ok(nearColor(raster.at(200, 150), BLACK), "그림 자리는 검은 상자");
});

test("copy 길(빈 쪽): 3단계 글상자가 영역에 걸치면 미리보기에서 빠진다", async () => {
  const { held: h, state } = await held(await redactDoc([TEXT]));
  const blank = withObjects(insertBlank(state, "a:0", { width: 612, height: 792 }, "blank-1"), { "blank-1": [HIDE()] });
  assert.ok((await textOfPage(await preview(h, blank, "blank-1"))).includes("HIDE"));
  const out = await preview(h, withArea(blank, "blank-1", HIDE_AREA), "blank-1");
  await assertHideRemoved(out);
  const read = await readPage(await PDFDocument.load(out, { updateMetadata: false }), 0);
  assert.deepEqual(read?.glyphs ?? [], [], "쪽 내용에 글상자 글자가 남았다");
});

test("subset 길: 글자 A·3단계 글상자가 영역에 걸치면 미리보기에서 빠지고 옛 스트림도 쓸린다", async () => {
  const { held: h, state } = await held(await subsetDoc([TEXT]));
  assert.equal(await pathOf(h), "subset");
  const out = await preview(h, withArea(withArea(withObjects(state, { "a:0": [HIDE()] }), "a:0", AREA_A), "a:0", HIDE_AREA), "a:0");
  await assertARemoved(out);
  await assertHideRemoved(out);
  assert.equal(await appearsAnywhere(out, "(XAB)"), false);
});

// 5단계 B2 과제 8b(D34): 폼 그리기 겹침은 이제 막히지 않으므로 여전히 막히는 /Subtype 없는 XObject 겹침(D16)으로 픽스처를 바꿨다(기대·두 길 확인 그대로)
test("D17: 적용된 영역이 막히면 미리보기 요청이 redact-blocked 로 실패한다(두 길 모두 — 가리지 않은 내용을 보이지 않는다)", async () => {
  const form = (doc: PDFDocument) => addRawXObject(doc, 0, "0 0 50 50 re f", [0, 0, 50, 50]);
  const docs = [["copy", await redactDoc([`${TEXT} q 1 0 0 1 300 300 cm /Fm0 Do Q`], form)], ["subset", await subsetDoc([`${TEXT} q 1 0 0 1 300 300 cm /Fm0 Do Q`], form)]] as const;
  for (const [path, bytes] of docs) {
    assert.equal(await pathOf((await held(bytes)).held), path, "이 문서가 타는 미리보기 길");
    const t = await redactSession(bytes);
    const e = errorOf(await t.preview(withArea(withArea(t.state, "a:0", AREA_A), "a:0", [310, 310, 320, 320]), "a:0"));
    assert.equal(e.code, "redact-blocked");
    assert.deepEqual(e.redact, { pages: [{ page: "a:0", areas: [{ id: 2, reason: "form" }] }] });
  }
});

test("약속 16-①: 적용하지 않은 영역만 있으면 미리보기 바이트가 영역 없는 상태와 같다(copy 원본 쪽·빈 쪽·subset)", async () => {
  for (const doc of [await redactDoc([TEXT]), await subsetDoc([TEXT])]) {
    const { held: h, state } = await held(doc);
    const s = withObjects(insertBlank(state, "a:0", { width: 612, height: 792 }, "blank-1"), { "a:0": [HIDE()], "blank-1": [HIDE()] });
    for (const [page, rect] of [["a:0", AREA_A], ["blank-1", HIDE_AREA]] as const) {
      assert.deepEqual(await preview(h, withArea(s, page, rect, false), page), await preview(h, s, page), page);
    }
  }
});

/** 줄 1("MNO")을 "MN" 으로 고친 상태(엔진과 같은 계산의 판정) + 줄 0("XAB")의 A 를 덮는 적용 영역 */
async function editedAndRedacted(h: Held, state: DocState): Promise<DocState> {
  const lines = await h.lines.of("a", h.sources.get("a")!);
  const model = (await lines.page(0)).model!;
  const print = model.lines[1]!.print;
  const { result } = await computeLines(lines, 0, [{ line: 1, print, text: "MN" }]);
  const o = result!.outcomes[0]!;
  assert.ok(o.ok);
  return withArea(putLineEdit(state, "a:0", { line: 1, print, text: "MN", verdict: o.verdict }), "a:0", AREA_A);
}

for (const [name, make, want] of [["copy", redactDoc, "copy"], ["subset", subsetDoc, "subset"]] as const) {
  test(`${name} 길: 미리보기 응답의 줄 정보에 가린 줄의 글이 없다 — 가린 줄은 redacted·빈 글(과제 8 수정 1 — C2)`, async () => {
    const { held: h, state } = await held(await make([`${TEXT} BT /F1 20 Tf 100 400 Td (MNO) Tj ET`]));
    if (want === "copy") assert.equal(await pathOf(h), "copy");
    const out = await buildPreview(h, screenPreviewState(await editedAndRedacted(h, state), "a:0"), FONTS);
    assert.ok(out.lines !== undefined);
    assert.deepEqual(out.lines.lines.map((l) => [l.text, l.block]), [["", "redacted"], ["MN", null]]);
    assert.equal(JSON.stringify({ ...out, bytes: null }).includes("XAB"), false);
  });
}

// ── 5단계 B2 과제 6c: 그림 일부 가리기의 미리보기 두 길 ──

/** XObject 그림 [20,20,100,100]·인라인 그림 [110,110,190,190] 한 쪽(subset 이면 카탈로그에 /AcroForm) */
const imagesDoc = (subset: boolean) => imagePdf(
  (ctx) => [{ content: `${IMG_DRAW} q 80 0 0 80 110 110 cm ${inlineGray8()} Q`, xobjects: { Im0: addFlateImage(ctx, GRAY8, { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray" }) } }],
  (doc) => { if (subset) doc.catalog.set(PDFName.of("AcroForm"), doc.context.obj({ Fields: [] })); },
);

for (const path of ["copy", "subset"] as const) {
  test(`${path} 길: XObject·인라인 그림 일부 → 미리보기 쪽 내용이 새 이름 그림·다시 쓴 인라인을 그리고 두 영역이 검정(과제 6c)`, async () => {
    const { held: h, state } = await held(await imagesDoc(path === "subset"));
    assert.equal(await pathOf(h), path);
    const out = await preview(h, withArea(withArea(state, "a:0", AREA_LEFT), "a:0", [110, 110, 149, 190]), "a:0");
    const pdf = await PDFDocument.load(out, { updateMetadata: false });
    const content = textOf(readPageContent(pdf.context, pdf.getPage(0).node)!.bytes);
    assert.match(content, /\/RdI0 Do/u);
    const inline = inlineIn(content);
    assert.ok(inline !== null && inline.header.endsWith("/F /AHx"), content);
    for (let i = 0; i < 64; i++) assert.equal(inline.samples[i], i % 8 < 4 ? 0 : GRAY8[i], `인라인 표본 ${i}`);
    const raster = await drawPage(out, 1);
    for (const [x, y] of [[30, 60], [120, 150]] as const) assert.ok(nearColor(raster.at(x, y), BLACK), `(${x},${y}) ${raster.at(x, y).join()}`);
  });
}

// ── 5단계 B2 과제 8b: 폼 사본의 미리보기 두 길 ──

for (const path of ["copy", "subset"] as const) {
  test(`${path} 길: 폼 안 글자 A 에 걸친 영역 → 미리보기 쪽(폼 사본 안까지)에서 A 가 빠지고 검은 상자(과제 8b 시험 1)`, async () => {
    const form = (doc: PDFDocument) => addForm(doc, 0, "BT /F1 20 Tf 0 0 Td (XAB) Tj ET", [0, -10, 40, 30]);
    const page = "q 1 0 0 1 100 600 cm /Fm0 Do Q";
    const { held: h, state } = await held(path === "copy" ? await redactDoc([page], form) : await subsetDoc([page], form));
    assert.equal(await pathOf(h), path);
    assert.ok((await textOfPage(await preview(h, state, "a:0"))).includes("XAB"), "영역 없이는 폼 글이 보인다");
    await assertARemoved(await preview(h, withArea(state, "a:0", AREA_A), "a:0"));
  });
}

// ── 5단계 B2 과제 8c: 태그 문서(MCR /Stm 이 폼을 가리킴)의 구조 트리 정리가 미리보기 두 길을 막지 않는다 ──
// "막지 않음"의 연기 확인이다(검토 M1) — 구조 정리의 내용(MCR 바꾸기·대체 글)은 build-redact-form-struct.test.ts 가 지킨다. subset 길은 저장 경로(쓸기 포함)라
// 대체 글이 미리보기 바이트에 없음도 단언한다. copy 길은 쓸기·구조 정리가 없어 단언하지 않는다.

for (const path of ["copy", "subset"] as const) {
  test(`${path} 길(연기 확인): 과제 8c 시험 1 의 태그 문서(MCR /Stm F·폼 /StructParents 5) → 미리보기가 끝나고 폼 안 A 가 빠진다`, async () => {
    const tweak = path === "subset" ? (doc: PDFDocument) => void doc.catalog.set(PDFName.of("AcroForm"), doc.context.obj({ Fields: [] })) : undefined;
    const bytes = await taggedDoc([DRAW], { StructParents: 5 }, (t) => {
      const e = elem(t, { K: mcr(t, 0), Alt: PDFString.of("PREVIEW-ALT") });
      return { top: [e], nums: [[5, t.ctx.obj([e])]], nextKey: 6 };
    }, FORM_MC, tweak);
    const { held: h, state } = await held(bytes);
    assert.equal(await pathOf(h), path);
    const out = await preview(h, withArea(state, "a:0", AREA_A), "a:0");
    await assertARemoved(out);
    if (path === "subset") assert.equal(await appearsAnywhere(out, "PREVIEW-ALT"), false, "subset 미리보기에 대체 글이 남았다");
  });
}

// ── 5단계 B2 과제 8b 고침 1(검토 I2): 미리보기 줄 정보도 폼 안 글자를 계획과 같은 판정으로 가린다 ──

for (const path of ["copy", "subset"] as const) {
  test(`${path} 길: 폼 안 글자의 /FontBBox 띠에만 걸친 영역 → 미리보기 줄 정보에서 그 폼 줄이 redacted·빈 글(B1 줄 잉크로는 못 막던 틈)`, async () => {
    const doc = await formLineDoc();
    if (path === "subset") doc.catalog.set(PDFName.of("AcroForm"), doc.context.obj({ Fields: [] }));
    const { held: h, state } = await held(await doc.save({ useObjectStreams: false }));
    assert.equal(await pathOf(h), path);
    // 줄 정보를 싣게 쪽 글자 줄(CW → CC)을 고친다(copy 길은 글 편집이 있을 때만 줄 정보를 싣는다)
    const lines = await h.lines.of("a", h.sources.get("a")!);
    const print = (await lines.page(0)).model!.lines[0]!.print;
    const { result } = await computeLines(lines, 0, [{ line: 0, print, text: "CC" }]);
    const o = result!.outcomes[0]!;
    assert.ok(o.ok);
    const edited = putLineEdit(state, "a:0", { line: 0, print, text: "CC", verdict: o.verdict });
    const out = await buildPreview(h, screenPreviewState(withArea(edited, "a:0", [...BAND]), "a:0"), FONTS);
    assert.ok(out.lines !== undefined);
    assert.deepEqual(out.lines.lines.map((l) => [l.text, l.block]), [["CC", null], ["", "redacted"]]);
  });
}
