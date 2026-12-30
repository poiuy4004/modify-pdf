// 과제 6 재검토 r2 의 도장(stamp) 재현(과제 7 에서 주석 모양 확인 면제를 없앤 뒤): 지운 쪽1 의 주석 모양이 그림 ImS 를 그리고,
// 그 모양의 /XObject 하위 사전 X 를 남긴 쪽0 이 (a) 내용 자원으로 함께 씀 (b) 그리지 않는 양식의 자원으로만 가짐(읽지 않는 길)
// (c) 지운 쪽의 주석이 양식 칸(위젯)이라 /Fields 로도 닿음.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { isEngineError } from "./errors.ts";
import { renderPage } from "./test-support/build-check.ts";
import { keepPages } from "./test-support/build7.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";

const img = (seed: number): Uint8Array => Uint8Array.from({ length: 48 }, (_, k) => (k * seed + 101) & 0xff);
const SECRET = img(13), PUBLIC = img(29);
const image = (ctx: PDFContext, b: Uint8Array): PDFRef =>
  ctx.register(ctx.stream(b, { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
const draw = (n: string): string => `q 100 0 0 100 20 20 cm /${n} Do Q`;

async function stampDoc(kind: "a" | "b" | "c"): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const ctx = doc.context;
  const s = image(ctx, SECRET), p = image(ctx, PUBLIC);
  const x = ctx.register(ctx.obj({ ImS: s, ImP: p }));
  const ap = ctx.register(ctx.stream(draw("ImS"), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 200], Resources: { XObject: x } }));
  const p0 = doc.addPage([200, 200]);
  const unused = ctx.register(ctx.stream("", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 1, 1], Resources: { XObject: x } }));
  p0.node.set(PDFName.of("Resources"), kind === "b" ? ctx.obj({ XObject: { ImP: p, Unused: unused } }) : ctx.obj({ XObject: x }));
  p0.node.set(PDFName.of("Contents"), ctx.register(ctx.stream(draw("ImP"))));
  const p1 = doc.addPage([200, 200]);
  p1.node.set(PDFName.of("Contents"), ctx.register(ctx.stream("")));
  const common = { Type: "Annot", Rect: [0, 0, 200, 200], AP: { N: ap }, P: p1.ref };
  const annot = ctx.register(ctx.obj(kind === "c" ? { ...common, Subtype: "Widget", FT: "Btn", Ff: 65536, T: PDFString.of("btn") } : { ...common, Subtype: "Stamp" }));
  if (kind === "c") doc.catalog.set(PDFName.of("AcroForm"), ctx.obj({ Fields: [annot] }));
  p1.node.set(PDFName.of("Annots"), ctx.obj([annot]));
  return doc.save({ useObjectStreams: false });
}

for (const kind of ["a", "c"] as const) {
  test(`r2 도장(${kind}): 쪽1 을 지우면 그 주석 모양의 그림이 없고 남긴 쪽0 은 화소가 같다`, async () => {
    const bytes = await stampDoc(kind);
    assert.ok(await appearsAnywhere(bytes, SECRET), "전제: 원본에 있다");
    const out = await keepPages(bytes, [0]);
    assert.equal(await appearsAnywhere(out.bytes, SECRET), false);
    assert.deepEqual(renderPage(out.bytes, 1), renderPage(bytes, 1));
  });
}

test("r2 도장(b): 그리지 않는 양식의 자원으로만 남는 길은 읽지 않으므로 지울 수 없어 저장 실패(unsafe-remnant — 6-I2 unread 와 같은 한계)", async () => {
  await assert.rejects(keepPages(await stampDoc("b"), [0]), (e: unknown) => isEngineError(e) && e.code === "unsafe-remnant");
});
