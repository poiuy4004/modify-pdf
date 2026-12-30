// 5단계 B3 최종 고침(미뤄 둔 T4 M4): 가리기가 뺀 글자 수(보고의 counts.glyphs)와 모은 뺀 글(removedLines)의 글자 수가 같다 —
// 회전한 쪽·폼·폼 안 폼·Type 3 글꼴·한 쪽 여러 영역. 덮는 곳에는 공백이 없게 골랐다(가상의 공백 " " 은 글자가 아니다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, type PDFContext, type PDFDocument } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { redactTargets, writeRedactions } from "./redact-write.ts";
import { RedactImageStore } from "./redact-image-store.ts";
import { session } from "./test-support/build-check.ts";
import { nodeCMaps } from "./test-support/line-docs.ts";
import { addForm, redactDoc, reopen, withArea } from "./test-support/redact-docs.ts";

async function written(bytes: Uint8Array, areas: readonly (readonly [string, Box])[]) {
  const { state } = await session([["a", bytes]]);
  const s = areas.reduce((acc, [page, rect]) => withArea(acc, page, rect), state);
  const pdf = await reopen(bytes);
  const targets = redactTargets(pdf.context, pdf.getPages().map((p) => p.ref), s.order, s, new Map());
  return writeRedactions(pdf, targets, "report", { loadCMap: nodeCMaps, images: new RedactImageStore(null) });
}

/** 뺀 글자 수(보고)와 뺀 글의 글자 수 — 둘이 같고 0 이 아니어야 한다 */
async function both(bytes: Uint8Array, areas: readonly (readonly [string, Box])[]): Promise<[number, number]> {
  const r = await written(bytes, areas);
  const glyphs = r.reports.flatMap((p) => p.areas).reduce((n, a) => n + a.counts.glyphs, 0);
  const chars = r.removedLines.flat().join("").replace(/ /g, "").length;
  assert.ok(glyphs > 0, "뺀 글자가 있다");
  return [glyphs, chars];
}

const LINE = "BT /F1 20 Tf 100 600 Td (KIM7731X) Tj ET BT /F1 20 Tf 100 500 Td (ZZ99Q) Tj ET";

test("한 쪽 여러 영역", async () => {
  const [g, c] = await both(await redactDoc([LINE]), [["a:0", [141, 590, 179, 625]], ["a:0", [121, 490, 159, 525]]]);
  assert.equal(c, g);
});

test("회전한 쪽(/Rotate 90)", async () => {
  const bytes = await redactDoc([LINE], (doc: PDFDocument) => doc.getPage(0).node.set(PDFName.of("Rotate"), doc.context.obj(90)));
  const [g, c] = await both(bytes, [["a:0", [0, 0, 792, 612]]]);
  assert.equal(c, g);
});

test("폼과 폼 안 폼", async () => {
  const bytes = await redactDoc(["q /Fm0 Do Q"], (doc: PDFDocument, ctx: PDFContext) => {
    addForm(doc, 0, "BT /F1 20 Tf 100 600 Td (OUT77) Tj ET /Fm1 Do", [0, 0, 612, 792]);
    const res = doc.getPage(0).node.Resources()!;
    const font = res.get(PDFName.of("Font"))!;
    const inner = ctx.register(ctx.stream("BT /F1 20 Tf 100 400 Td (IN55) Tj ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 612, 792] }));
    const outer = ctx.lookup(res.lookup(PDFName.of("XObject"), PDFDict).get(PDFName.of("Fm0"))) as unknown as { dict: PDFDict };
    outer.dict.set(PDFName.of("Resources"), ctx.obj({ Font: font, XObject: { Fm1: inner } }));
  });
  const [g, c] = await both(bytes, [["a:0", [99, 590, 160, 625]], ["a:0", [99, 390, 160, 425]]]);
  assert.equal(c, g);
});

test("Type 3 글꼴", async () => {
  const bytes = await redactDoc(["BT /T3 20 Tf 100 600 Td (ab) Tj ET"], (doc: PDFDocument, ctx: PDFContext) => {
    const stream = (t: string) => ctx.register(ctx.stream(t));
    const font = ctx.register(ctx.obj({
      Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1000, 1000], FontMatrix: [0.001, 0, 0, 0.001, 0, 0],
      CharProcs: { a: stream("1000 0 0 0 1000 1000 d1 0 0 1000 1000 re f"), b: stream("1000 0 0 0 1000 1000 d1 0 0 1000 1000 re f") },
      Encoding: { Type: "Encoding", Differences: [97, "a", "b"] }, FirstChar: 97, LastChar: 98, Widths: [1000, 1000],
    } as never));
    (doc.getPage(0).node.Resources()!.lookup(PDFName.of("Font")) as PDFDict).set(PDFName.of("T3"), font);
  });
  const [g, c] = await both(bytes, [["a:0", [95, 595, 145, 625]]]);
  assert.equal(c, g);
});
