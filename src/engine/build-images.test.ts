// 기존 그림 편집을 저장에 쓰기(5단계 A 과제 4 — 계획 D3·D12·D13·D14·D15, 개정 1 D2′·D3′·D13′·D14′, Global Constraints 16).
// 세션에 문서를 열고 그림 목록의 지문으로 편집 값을 만들어 build 요청으로 저장한 뒤 pdf-lib 로 다시 연다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream } from "@cantoo/pdf-lib";
import type { Matrix } from "../core/coords.ts";
import type { DocState } from "../core/doc-state.ts";
import { putImageEdit, type ImageEdit } from "../core/image-edits.ts";
import { effectiveMatrix, quadOf } from "../core/image-matrix.ts";
import { putLineEdit } from "../core/line-edits.ts";
import { insertSource, rotatePages } from "../core/page-ops.ts";
import { decodeContentStream } from "./content-balance.ts";
import { sharedDoc } from "./test-support/build-docs.ts";
import { bytesOf, drawsIn, imageSession, near } from "./test-support/image-session.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { lineDoc, simpleFont, textOf, widthsOf } from "./test-support/line-docs.ts";
import { contentOf } from "./test-support/line-session.ts";
import { jpegOf, pngOf, rect, resourceNames } from "./test-support/object-docs.ts";
import { withObjects } from "./test-support/preview-docs.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";

const IMG = { kind: "image" } as const;
const MOVE: Matrix = [1, 0, 0, 1, 15, -5];

async function synthetic(contents: readonly (string | readonly string[])[], tweak?: (doc: PDFDocument) => void): Promise<Uint8Array> {
  const doc = await buildSynthetic({ pages: contents.map((content) => ({ content, uses: ["Im0"] })), xobjects: { Im0: IMG } });
  tweak?.(doc);
  return doc.save({ useObjectStreams: false });
}

type Detail = { images?: { transformed: number; removed: number; replaced: number; dataKept: number } };
const detailOf = (r: unknown): Detail => (r as { result: { detail: Detail } }).result.detail;
const errorOf = (r: unknown) => (r as { ok: boolean; error?: { code: string; image?: unknown } });

test("옮기기 저장: 다시 읽은 CTM 이 기대 행렬과 같고 닿지 않은 스트림의 바이트는 그대로", async () => {
  const bytes = await synthetic([["0 g", "q 50 0 0 30 10 20 cm /Im0 Do Q"]]);
  const t = await imageSession(bytes);
  const edit = await t.editOf(0, 0, { delta: MOVE });
  const r = await t.build(putImageEdit(t.state, "a:0", edit));
  const out = bytesOf(r);
  near((await drawsIn(out, 0))[0]!.ctm, effectiveMatrix([50, 0, 0, 30, 10, 20], edit));
  near((await drawsIn(out, 0))[0]!.ctm, [50, 0, 0, 30, 25, 15]);
  const pdf = await PDFDocument.load(out, { updateMetadata: false });
  const first = pdf.context.lookup(pdf.context.lookup(pdf.getPage(0).node.get(PDFName.of("Contents")), PDFArray).get(0), PDFStream);
  assert.equal(textOf(decodeContentStream(first)), "0 g");
  assert.deepEqual(detailOf(r).images, { transformed: 1, removed: 0, replaced: 0, dataKept: 0 });
});

test("지우기 저장(그림이 그 그리기뿐): 결과 어디에도 그 그림 바이트가 없다", async () => {
  const d = await sharedDoc("rm");
  const t = await imageSession(d.bytes);
  const r = await t.build(putImageEdit(t.state, "a:0", await t.editOf(0, 0, { removed: true })));
  const out = bytesOf(r);
  assert.equal(await appearsAnywhere(out, d.imageBytes[0]!), false, "지운 그림 자료가 남았다");
  assert.equal(await appearsAnywhere(out, d.imageBytes[1]!), true, "다른 쪽 그림은 남는다");
  assert.deepEqual((await drawsIn(out, 0)).length, 0);
});

test("공유 사전: 1쪽 그림만 지우면 2·3쪽은 그대로, 지운 그림 자료는 다른 쪽이 그리지 않으면 사라지고 dataKept 0", async () => {
  const d = await sharedDoc("sh");
  const t = await imageSession(d.bytes);
  const r = await t.build(putImageEdit(t.state, "a:0", await t.editOf(0, 0, { removed: true })));
  const out = bytesOf(r);
  assert.deepEqual((await drawsIn(out, 1)).map((x) => x.name), ["Im1"]);
  assert.deepEqual((await drawsIn(out, 2)).map((x) => x.name), ["Im2"]);
  const pdf = await PDFDocument.load(out, { updateMetadata: false });
  for (const i of [1, 2]) assert.deepEqual(resourceNames(pdf, i, "XObject").sort(), ["Im1", "Im2"]);
  assert.equal(await appearsAnywhere(out, d.imageBytes[0]!), false);
  assert.equal(detailOf(r).images?.dataKept, 0);
});

test("공유 사전: 같은 그림을 2쪽도 그리면 자료가 남고 dataKept 1", async () => {
  const d = await sharedDoc("kp");
  const doc = await PDFDocument.load(d.bytes, { updateMetadata: false });
  doc.getPage(1).node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream("q 40 0 0 40 20 120 cm /Im0 Do Q")));
  const t = await imageSession(await doc.save({ useObjectStreams: false }));
  const r = await t.build(putImageEdit(t.state, "a:0", await t.editOf(0, 0, { removed: true })));
  const out = bytesOf(r);
  assert.equal(await appearsAnywhere(out, d.imageBytes[0]!), true);
  assert.deepEqual((await drawsIn(out, 1)).map((x) => x.name), ["Im0"]);
  assert.equal(detailOf(r).images?.dataKept, 1);
});

test("자기 자원 없는 폼이 같은 이름을 쓰면 쪽 수준 그리기를 지워도 이름이 남는다(D14′ a)", async () => {
  const doc = await buildSynthetic({
    pages: [{ content: "q 50 0 0 30 10 20 cm /Im0 Do Q /Fm0 Do", uses: ["Im0", "Fm0"] }],
    xobjects: { Im0: IMG, Fm0: { kind: "form", content: "q 10 0 0 10 0 0 cm /Im0 Do Q", noResources: true } },
  });
  const t = await imageSession(await doc.save({ useObjectStreams: false }));
  const r = await t.build(putImageEdit(t.state, "a:0", await t.editOf(0, 0, { removed: true })));
  const pdf = await PDFDocument.load(bytesOf(r), { updateMetadata: false });
  assert.ok(resourceNames(pdf, 0, "XObject").includes("Im0"));
  assert.equal(detailOf(r).images?.dataKept, 1);
});

for (const [label, payload] of [["JPEG", jpegOf("#f00", 8, 4)], ["PNG", pngOf("#f00", 8, 4)]] as const) {
  test(`갈기(${label}): 결과 그림이 새 그림이고 원래 상자 안에 바로 서서 비율 맞춤(90° CTM·세로 상자)`, async () => {
    const bytes = await synthetic(["q 0 40 -20 0 60 20 cm /Im0 Do Q"]);
    const t = await imageSession(bytes);
    const edit = await t.editOf(0, 0, { replacement: { asset: "new", width: 8, height: 4, fitRotation: 0 } });
    const r = await t.build(putImageEdit(t.state, "a:0", edit), { new: payload });
    const out = bytesOf(r);
    const [draw] = await drawsIn(out, 0);
    assert.equal(draw!.width, 8);
    assert.equal(draw!.height, 4);
    near(draw!.ctm, [20, 0, 0, 10, 40, 35]);
    near(draw!.ctm, effectiveMatrix([0, 40, -20, 0, 60, 20], edit));
    assert.deepEqual(detailOf(r).images, { transformed: 0, removed: 0, replaced: 1, dataKept: 0 });
  });
}

test("같은 쪽 글 편집 + 그림 편집: 둘 다 반영된다", async () => {
  const W = widthsOf({ A: 600, B: 600, C: 600 }, 32, 126);
  const doc = await lineDoc(["BT /F1 10 Tf 100 700 Td (ABA) Tj ET q 50 0 0 30 10 20 cm /Im0 Do Q"], (ctx) => ({ F1: simpleFont(ctx, { widths: W, embedded: true }) }));
  const res = doc.getPage(0).node.lookup(PDFName.of("Resources"), PDFDict);
  res.set(PDFName.of("XObject"), doc.context.obj({ Im0: doc.context.register(doc.context.stream(Uint8Array.of(0), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceGray", BitsPerComponent: 8 })) }));
  const t = await imageSession(await doc.save({ useObjectStreams: false }));
  let state = putLineEdit(t.state, "a:0", await t.edit(0, 0, "BAB"));
  state = putImageEdit(state, "a:0", await t.editOf(0, 0, { delta: MOVE }));
  const out = bytesOf(await t.build(state));
  assert.match(await contentOf(out, 0), /\(BAB\)/);
  near((await drawsIn(out, 0))[0]!.ctm, [50, 0, 0, 30, 25, 15]);
});

test("그림 편집이 없는 쪽의 내용 스트림은 원본 바이트 그대로이고 같은 상태의 저장은 같은 바이트", async () => {
  const bytes = await synthetic(["q 50 0 0 30 10 20 cm /Im0 Do Q", "q 20 0 0 20 5 5 cm /Im0 Do Q"]);
  const t = await imageSession(bytes);
  const state = putImageEdit(t.state, "a:0", await t.editOf(0, 0, { delta: MOVE }));
  const a = bytesOf(await t.build(state)), b = bytesOf(await t.build(state));
  assert.deepEqual(a, b);
  const raw = async (bs: Uint8Array) => {
    const pdf = await PDFDocument.load(bs, { updateMetadata: false });
    const list = pdf.context.lookup(pdf.getPage(1).node.get(PDFName.of("Contents")), PDFArray);
    return textOf(decodeContentStream(pdf.context.lookup(list.get(0), PDFStream)));
  };
  assert.equal(await raw(a), await raw(bytes));
});

test("그림 편집만 있는 상태는 원본 복사(identity)로 나가지 않는다", async () => {
  const t = await imageSession(await synthetic(["q 50 0 0 30 10 20 cm /Im0 Do Q"]));
  const r = await t.build(putImageEdit(t.state, "a:0", await t.editOf(0, 0, { delta: MOVE })));
  assert.equal((r as unknown as { result: { identity: boolean } }).result.identity, false);
});

test("암호 문서: 그림 편집 저장 → 같은 암호로 다시 열리고 그림이 옮겨져 있다", async () => {
  const plain = await PDFDocument.load(await synthetic(["q 50 0 0 30 10 20 cm /Im0 Do Q"]), { updateMetadata: false });
  plain.encrypt({ userPassword: "pw", ownerPassword: "owner" });
  const t = await imageSession(await plain.save({ rewrite: true }), "pw");
  const out = bytesOf(await t.build(putImageEdit(t.state, "a:0", await t.editOf(0, 0, { delta: MOVE }))));
  near((await drawsIn(out, 0, "pw"))[0]!.ctm, [50, 0, 0, 30, 25, 15]);
});

test("지문이 다른 편집을 실은 저장은 image-edit-refused(print)", async () => {
  const t = await imageSession(await synthetic(["q 50 0 0 30 10 20 cm /Im0 Do Q"]));
  const bad: ImageEdit = { draw: 0, print: "0000000000000000", delta: MOVE };
  const r = errorOf(await t.build(putImageEdit(t.state, "a:0", bad)));
  assert.equal(r.ok, false);
  assert.equal(r.error?.code, "image-edit-refused");
  assert.deepEqual(r.error?.image, { draw: 0, why: "print" });
});

test("CropBox 원점이 0 아닌 쪽·뒤집힘·90° 쪽·사각 클립: 다시 읽은 꼭짓점이 0.1pt 안(A②)", async () => {
  const bytes = await synthetic(["q 5 5 150 150 re W n q 50 0 0 -30 20 80 cm /Im0 Do Q Q"], (doc) => {
    const leaf = doc.getPage(0).node;
    leaf.set(PDFName.of("CropBox"), doc.context.obj([10, 20, 190, 190]));
    leaf.set(PDFName.of("Rotate"), doc.context.obj(90));
  });
  const t = await imageSession(bytes);
  const edit = await t.editOf(0, 0, { delta: [1, 0, 0, 1, 12, 7], replacement: { asset: "new", width: 8, height: 4, fitRotation: 90 } });
  const out = bytesOf(await t.build(putImageEdit(t.state, "a:0", edit), { new: pngOf("#00f", 8, 4) }));
  const got = quadOf((await drawsIn(out, 0))[0]!.ctm), want = quadOf(effectiveMatrix([50, 0, 0, -30, 20, 80], edit));
  got.forEach((p, i) => near([p.x, p.y], [want[i]!.x, want[i]!.y], 0.1));
});

// 최종 검토 I1: 갈기 맞춤을 갈 때의 보이는 회전(fitRotation)에 고정한다. 원본 /Rotate 90 + 상태 회전 90(보이는 180) + 사각 클립에서 갈고 옮긴 편집을
// 판정이 받은 뒤 쪽을 더 돌려도 저장이 받고, 다시 읽은 행렬이 사용자 공간에서 그대로다(갈아 낀 그림도 다른 내용처럼 쪽과 함께 돈다)
test("원본 /Rotate 90 + 상태 회전 + 사각 클립의 갈기·옮기기: 판정이 받은 편집은 쪽을 더 돌려도 저장되고 행렬이 같다(I1)", async () => {
  const bytes = await synthetic(["q 0 0 400 400 re W n q 200 0 0 100 100 100 cm /Im0 Do Q Q"], (doc) => {
    doc.getPage(0).node.set(PDFName.of("Rotate"), doc.context.obj(90));
  });
  const t = await imageSession(bytes);
  const turned = rotatePages(t.state, ["a:0"], 90); // 보이는 회전 180
  const edit = await t.editOf(0, 0, { delta: [1, 0, 0, 1, 170, 0], replacement: { asset: "new", width: 100, height: 200, fitRotation: 180 } });
  const judged = await t.ask({ type: "image-judge", sourceId: "a", index: 0, lines: [], images: [edit], target: 0, others: [], order: [0] });
  assert.deepEqual((judged as unknown as { result: unknown }).result, { ok: true, sharedElsewhere: false });
  const state = putImageEdit(turned, "a:0", edit);
  const assets = { new: pngOf("#00f", 100, 200) };
  const before = (await drawsIn(bytesOf(await t.build(state, assets)), 0))[0]!.ctm;
  near(before, effectiveMatrix([200, 0, 0, 100, 100, 100], edit));
  for (const by of [90, -90] as const) {
    const after = rotatePages(state, ["a:0"], by); // 보이는 회전 270·90 — 예전에는 맞춤이 200×100 이 되어 outside-clip 으로 거절됐다
    near((await drawsIn(bytesOf(await t.build(after, assets)), 0))[0]!.ctm, before);
    bytesOf(await t.preview(after, "a:0", assets)); // 미리보기도 거절하지 않는다
  }
});

test("끼워 넣은 원본 쪽의 그림 편집을 저장한다(옮김·지움, 지운 자료는 사라진다)", async () => {
  const base = await synthetic(["0 g"]);
  const other = await sharedDoc("ins");
  const t = await imageSession(base);
  const added = await t.ask({ type: "add-source", sourceId: "b", bytes: other.bytes.slice().buffer });
  assert.equal(added.ok, true, JSON.stringify(added));
  let state: DocState = insertSource(t.state, { id: "b", name: "b.pdf", byteLength: other.bytes.length, pageCount: 3 }, 1);
  state = putImageEdit(state, "b:0", await t.editOf(0, 0, { removed: true }, "b"));
  state = putImageEdit(state, "b:1", await t.editOf(1, 0, { delta: MOVE }, "b"));
  const r = await t.build(state);
  const out = bytesOf(r);
  assert.equal((await drawsIn(out, 1)).length, 0);
  near((await drawsIn(out, 2))[0]!.ctm, [40, 0, 0, 40, 35, 115]);
  assert.equal(await appearsAnywhere(out, other.imageBytes[0]!), false);
  assert.deepEqual(detailOf(r).images, { transformed: 1, removed: 1, replaced: 0, dataKept: 0 });
});

test("`cm/Im0 Do` 처럼 붙여 쓴 내용도 저장 후 다시 읽힌다", async () => {
  const t = await imageSession(await synthetic(["q 50 0 0 30 10 20 cm/Im0 Do Q"]));
  const out = bytesOf(await t.build(putImageEdit(t.state, "a:0", await t.editOf(0, 0, { delta: MOVE }))));
  near((await drawsIn(out, 0))[0]!.ctm, [50, 0, 0, 30, 25, 15]);
});

test("그림 편집이 없는 다시 쓰기의 그림 보고는 0 이다", async () => {
  const t = await imageSession(await synthetic(["q 50 0 0 30 10 20 cm /Im0 Do Q"]));
  const r = await t.build(rotatePages(t.state, ["a:0"], 90));
  assert.deepEqual(detailOf(r).images, { transformed: 0, removed: 0, replaced: 0, dataKept: 0 });
});

test("같은 쪽에 새 개체가 있어도 그림 패치 뒤에 개체 감싸기가 그대로 돈다", async () => {
  const t = await imageSession(await synthetic(["q 50 0 0 30 10 20 cm /Im0 Do Q"]));
  const state = withObjects(putImageEdit(t.state, "a:0", await t.editOf(0, 0, { delta: MOVE })), { "a:0": [rect({ cx: 100, cy: 100, w: 20, h: 20 })] });
  const out = bytesOf(await t.build(state));
  near((await drawsIn(out, 0))[0]!.ctm, [50, 0, 0, 30, 25, 15]);
  const text = await contentOf(out, 0);
  assert.ok(text.startsWith("q\n"), "개체 써넣기가 기존 내용을 q…Q 로 감쌌다");
  assert.match(text, / re\b/);
});

test("그림 편집이 있으면 결과 안내에 image-edits(5단계 A 과제 5 — D15), 없으면 없다", async () => {
  const bytes = await synthetic([["q 50 0 0 30 10 20 cm /Im0 Do Q"]]);
  const t = await imageSession(bytes);
  const noticesOf = (r: unknown): readonly string[] => (r as { result: { notices: readonly string[] } }).result.notices;
  const edited = await t.build(putImageEdit(t.state, "a:0", await t.editOf(0, 0, { delta: MOVE })));
  assert.ok(noticesOf(edited).includes("image-edits"), noticesOf(edited).join());
  const rotated = await t.build(rotatePages(t.state, ["a:0"], 90));
  assert.equal(noticesOf(rotated).includes("image-edits"), false);
});
