// 같은 그림의 다른 그리기(5단계 B3 과제 6 고침 1 — 검토 C1·I1·I2·M1·M2, 판정 R1·R2): 자리를 정하지 못하는 그리기(Type3 글리프·주석 모양·무늬 셀·
// 소프트 마스크 그룹·남은 그림의 마스크·읽지 못한 폼의 하위 폼)는 조용히 0 이 아니라 셈으로, 자리는 쪽 상자로 잘라 늘 정규형으로.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFStream, type PDFDocument } from "@cantoo/pdf-lib";
import { isNormalRect } from "../core/redactions.ts";
import { imageDrawHits } from "./remnant-image-draws.ts";
import { buildSynthetic, type SyntheticSpec } from "./test-support/synthetic-pdf.ts";

const IMAGE_PAGE = { content: "", uses: ["Im0"] };
const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);

function streamOf(doc: PDFDocument, i: number, name: string): PDFStream {
  const xo = doc.getPage(i).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  return doc.context.lookup(xo.get(PDFName.of(name)), PDFStream);
}

/** 쪽 0 을 짓고(쪽 1 은 Im0 을 자원으로 가진 빈 쪽 — 대상 스트림 꺼내기용) 손본 뒤 쪽 0 의 결과 */
async function hitsOn(page0: SyntheticSpec["pages"][number], tweak: (doc: PDFDocument, im: PDFStream) => void, extra: SyntheticSpec["xobjects"] = {}) {
  const doc = await buildSynthetic({ pages: [page0, IMAGE_PAGE], xobjects: { Im0: { kind: "image" }, ...extra } });
  const im = streamOf(doc, 1, "Im0");
  tweak(doc, im);
  return imageDrawHits(doc, doc.getPage(0).node, "a:0", new Set([im]), 200);
}

/** 그림 im 을 자원 Im0 으로 갖는 스트림 */
function drawing(doc: PDFDocument, im: PDFStream, content: string, dict: Record<string, unknown>): PDFStream {
  const ctx = doc.context;
  return ctx.stream(bytes(content), { ...dict, Resources: { XObject: { Im0: ctx.getObjectRef(im)! } } } as never);
}

const setRes = (doc: PDFDocument, cat: string, v: Record<string, unknown>): void => doc.getPage(0).node.Resources()!.set(PDFName.of(cat), doc.context.obj(v as never));

test("C1 Type3 글리프 안의 대상 그리기는 셈 1 — 쪽 수준 Tf 로 부른 글리프도 폼 안처럼", async () => {
  const r = await hitsOn({ content: "BT /T3 12 Tf (a) Tj ET" }, (doc, im) => {
    const ctx = doc.context;
    const proc = ctx.register(ctx.stream(bytes("0 0 d0 q 1 0 0 1 0 0 cm /Im0 Do Q"), {}));
    const font = ctx.register(ctx.obj({
      Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1, 1], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: { a: proc },
      Encoding: { Type: "Encoding", Differences: [97, "a"] }, FirstChar: 97, LastChar: 97, Widths: [1000], Resources: { XObject: { Im0: ctx.getObjectRef(im)! } },
    }));
    setRes(doc, "Font", { T3: font });
  });
  assert.deepEqual({ rects: r.hits.rects.length, unlocated: r.unlocated }, { rects: 0, unlocated: 1 });
});

test("C1 주석 /AP /N 안의 대상 그리기는 셈 1, 상태 사전(/On·/Off)이면 상태마다 센다", async () => {
  const one = await hitsOn({ content: "" }, (doc, im) => {
    const ap = doc.context.register(drawing(doc, im, "q 50 0 0 50 0 0 cm /Im0 Do Q", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 50, 50] }));
    const annot = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Stamp", Rect: [10, 10, 60, 60], AP: { N: ap } }));
    doc.getPage(0).node.set(PDFName.of("Annots"), doc.context.obj([annot]));
  });
  assert.equal(one.unlocated, 1);
  const states = await hitsOn({ content: "" }, (doc, im) => {
    const form = { Type: "XObject", Subtype: "Form", BBox: [0, 0, 50, 50] };
    const on = doc.context.register(drawing(doc, im, "/Im0 Do", form)), off = doc.context.register(drawing(doc, im, "q /Im0 Do Q", form));
    const annot = doc.context.register(doc.context.obj({ Type: "Annot", Subtype: "Widget", Rect: [10, 10, 60, 60], AP: { N: { On: on, Off: off } } }));
    doc.getPage(0).node.set(PDFName.of("Annots"), doc.context.obj([annot]));
  });
  assert.equal(states.unlocated, 2);
});

test("I2 타일 무늬 셀·소프트 마스크 그룹(ExtGState /SMask /G) 안의 대상 그리기는 셈 1", async () => {
  const pat = await hitsOn({ content: "/Pattern cs /P0 scn 0 0 200 200 re f" }, (doc, im) => {
    const p = doc.context.register(drawing(doc, im, "q 20 0 0 20 0 0 cm /Im0 Do Q", { Type: "Pattern", PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 20, 20], XStep: 20, YStep: 20 }));
    setRes(doc, "Pattern", { P0: p });
  });
  assert.equal(pat.unlocated, 1);
  const group = await hitsOn({ content: "/GS0 gs 0 0 200 200 re f" }, (doc, im) => {
    const g = doc.context.register(drawing(doc, im, "q 200 0 0 200 0 0 cm /Im0 Do Q", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 200, 200], Group: { S: "Transparency", CS: "DeviceGray" } }));
    setRes(doc, "ExtGState", { GS0: { SMask: { S: "Luminosity", G: g } } });
  });
  assert.equal(group.unlocated, 1);
});

test("I1 쪽 밖 그리기는 셈, CropBox 에 걸친 그리기는 잘린 자리, 넘치는 행렬·큰 좌표의 얇은 그림도 정규형이 아니면 셈", async () => {
  const content = "q 50 0 0 50 500 500 cm /Im0 Do Q q 100 0 0 100 150 150 cm /Im0 Do Q q 1e308 0 0 1e308 1e308 0 cm /Im0 Do Q";
  const r = await hitsOn({ content, uses: ["Im0"] }, (doc) => doc.getPage(0).node.set(PDFName.of("CropBox"), doc.context.obj([0, 0, 180, 180])));
  assert.deepEqual(r.hits.rects, [[150, 150, 180, 180]]);
  assert.equal(r.unlocated, 2);
  const far = await hitsOn({ content: "q 100 0 0 0.2 20 1e16 cm /Im0 Do Q", uses: ["Im0"] }, (doc) => doc.getPage(0).node.set(PDFName.of("MediaBox"), doc.context.obj([0, 1e16 - 100, 200, 1e16 + 100])));
  assert.ok(far.hits.rects.every(isNormalRect), `정규형이 아닌 자리 ${JSON.stringify(far.hits.rects)}`);
  assert.equal(far.hits.rects.length + far.unlocated, 1);
});

test("I1 가장자리에 붙은 얇은 그림은 쪽 상자 안쪽으로 넓힌다", async () => {
  const r = await hitsOn({ content: "q 100 0 0 0.2 20 199.9 cm /Im0 Do Q", uses: ["Im0"] }, () => {});
  assert.equal(r.hits.rects.length, 1);
  const [x0, y0, x1, y1] = r.hits.rects[0]!;
  assert.deepEqual([x0, x1, y1], [20, 120, 200]);
  assert.ok(Math.abs(y0 - 199) < 1e-9 && isNormalRect(r.hits.rects[0]));
});

test("M2 남은 그림이 대상을 /SMask 로 쓰면 셈 1", async () => {
  const r = await hitsOn({ content: "q 10 0 0 10 5 5 cm /Im1 Do Q", uses: ["Im1"] }, (doc, im) => {
    streamOf(doc, 0, "Im1").dict.set(PDFName.of("SMask"), doc.context.getObjectRef(im)!);
  }, { Im1: { kind: "image", sample: 9 } });
  assert.deepEqual({ rects: r.hits.rects.length, unlocated: r.unlocated }, { rects: 0, unlocated: 1 });
});

test("M1 읽지 못한 폼은 그 하위 폼에서 닿는 대상이 있으면 1", async () => {
  const r = await hitsOn({ content: "/Fm0 Do", uses: ["Fm0"] }, () => {}, {
    Fm0: { kind: "form", content: "( /Fm1 Do", uses: ["Fm1"] },
    Fm1: { kind: "form", content: "/Im0 Do", uses: ["Im0"] },
  });
  assert.equal(r.unlocated, 1);
});
