// 폼 대상의 남은 그리기와 둘째 걸음(5단계 B2 과제 8b — 계획 D17, 개정 1 C1): isXObjectDrawnElsewhere 가 쪽 수준 폼 Do·폼 안 폼 Do·읽지 못한 내용(참)을
// 바르게 보고, 그림 대상에서는 isDrawnElsewhere 와 같은 답을 낸다. dropGoneForms 는 더 그리지 않는 원래 폼 이름을 닿는 /XObject 사전에서 뺀다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFRef, PDFStream, type PDFDocument } from "@cantoo/pdf-lib";
import { isDrawnElsewhere, isXObjectDrawnElsewhere } from "./image-draw-uses.ts";
import { dropGoneForms, formKeptCount } from "./redact-form-cleanup.ts";
import { buildSynthetic, type SyntheticSpec } from "./test-support/synthetic-pdf.ts";

const IMG = { kind: "image" } as const;

/** 문서와, 쪽 0 자원의 이름 → 스트림, 쪽들을 대상으로 한 판정 */
async function docOf(spec: SyntheticSpec, tweak?: (doc: PDFDocument) => void) {
  const doc = await buildSynthetic(spec);
  tweak?.(doc);
  const leaf = (i: number) => doc.getPage(i).node;
  const xo = leaf(0).Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  const of = (name: string) => xo.lookup(PDFName.of(name), PDFStream);
  const pages = (list: readonly number[]) => list.map((i) => ({ leaf: leaf(i), skip: new Set<number>() }));
  return { doc, xo, of, pages };
}

test("쪽 수준 폼 Do 가 그 폼을 그리면 참, 그리지 않으면 거짓", async () => {
  const d = await docOf({ pages: [{ content: "/Fm0 Do", uses: ["Fm0"] }, { content: "", uses: ["Fm0"] }], xobjects: { Fm0: { kind: "form", content: "0 0 1 1 re f" } }, sharedResources: true });
  assert.equal(isXObjectDrawnElsewhere(d.doc.context, d.of("Fm0"), d.pages([0])), true);
  assert.equal(isXObjectDrawnElsewhere(d.doc.context, d.of("Fm0"), d.pages([1])), false);
});

test("폼 안 폼 Do 가 그 폼을 그리면 참", async () => {
  const d = await docOf({
    pages: [{ content: "/Fm1 Do", uses: ["Fm1", "Fm0"] }],
    xobjects: { Fm0: { kind: "form", content: "0 0 1 1 re f" }, Fm1: { kind: "form", content: "/Fm0 Do", uses: ["Fm0"] } },
  });
  assert.equal(isXObjectDrawnElsewhere(d.doc.context, d.of("Fm0"), d.pages([0])), true);
});

test("읽지 못한 내용이 있으면 남았다고 본다(참)", async () => {
  const d = await docOf({ pages: [{ content: "/Fm1 Do", uses: ["Fm1", "Fm0"] }], xobjects: { Fm0: { kind: "form", content: "" }, Fm1: { kind: "form", content: "q q" } } }, (doc) => {
    const fm1 = doc.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict).lookup(PDFName.of("Fm1"), PDFStream);
    fm1.dict.set(PDFName.of("Filter"), PDFName.of("FlateDecode")); // 풀 수 없는 스트림
  });
  assert.equal(isXObjectDrawnElsewhere(d.doc.context, d.of("Fm0"), d.pages([0])), true);
});

test("Type3 글리프가 쪽 자원의 폼을 부르면 참(자기 자원 없는 Type3 은 쪽 자원으로 — 8b 검토 M6), Type3 글꼴이 없으면 거짓(자원의 Type3 은 찍지 않아도 걷는다 — 남기는 쪽)", async () => {
  const spec = (content: string): SyntheticSpec => ({ pages: [{ content, uses: ["Fm0"] }], xobjects: { Fm0: { kind: "form", content: "0 0 1 1 re f" } } });
  const withT3 = (doc: PDFDocument) => {
    const ctx = doc.context;
    const proc = ctx.register(ctx.stream("0 0 d0 /Fm0 Do"));
    const font = ctx.register(ctx.obj({
      Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1, 1], FontMatrix: [1, 0, 0, 1, 0, 0],
      CharProcs: { a: proc }, Encoding: { Type: "Encoding", Differences: [97, "a"] }, FirstChar: 97, LastChar: 97, Widths: [1],
    }));
    doc.getPage(0).node.Resources()!.set(PDFName.of("Font"), ctx.obj({ T3: font }));
  };
  const drawn = await docOf(spec("BT /T3 10 Tf (a) Tj ET"), withT3);
  assert.equal(isXObjectDrawnElsewhere(drawn.doc.context, drawn.of("Fm0"), drawn.pages([0])), true);
  const none = await docOf(spec("BT /T3 10 Tf (a) Tj ET"));
  assert.equal(isXObjectDrawnElsewhere(none.doc.context, none.of("Fm0"), none.pages([0])), false);
});

test("그림 대상은 isDrawnElsewhere 와 같은 답(쪽 수준·폼 안)", async () => {
  const d = await docOf({ pages: [{ content: "/Fm0 Do", uses: ["Fm0", "Im0"] }, { content: "/Im0 Do", uses: ["Im0"] }], xobjects: { Im0: IMG, Fm0: { kind: "form", content: "/Im0 Do", uses: ["Im0"] } } });
  for (const list of [[0], [1], [0, 1]]) {
    assert.equal(isXObjectDrawnElsewhere(d.doc.context, d.of("Im0"), d.pages(list)), isDrawnElsewhere(d.doc.context, d.of("Im0"), d.pages(list)));
  }
});

test("dropGoneForms: 더 그리지 않는 원래 폼 이름은 나눠 쓰는 /XObject 에서 빠지고, 남은 그리기가 있으면 남는다. formKeptCount 는 닿음으로 센다", async () => {
  const d = await docOf({
    pages: [{ content: "", uses: ["Fm0", "Fm1"] }, { content: "/Fm1 Do", uses: ["Fm0", "Fm1"] }],
    xobjects: { Fm0: { kind: "form", content: "" }, Fm1: { kind: "form", content: "" } },
    sharedResources: true,
  });
  const ctx = d.doc.context;
  const refOf = (n: string) => d.xo.get(PDFName.of(n)) as PDFRef;
  const gone = ["Fm0", "Fm1"].map((n) => ({ stream: d.of(n), ref: refOf(n) }));
  const leaves = [d.doc.getPage(0).node, d.doc.getPage(1).node];
  assert.equal(dropGoneForms(ctx, leaves, gone), 1);
  const xo = leaves[1]!.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  assert.deepEqual(xo.keys().map((k) => k.decodeText()), ["Fm1"]);
  assert.equal(d.xo.has(PDFName.of("Fm0")), true, "원래 사전은 고치지 않는다(사본으로 바꿔 끼운다)");
  assert.equal(formKeptCount(new Set([d.of("Fm1")]), gone), 1);
  assert.equal(formKeptCount(new Set(), gone), 0);
});
