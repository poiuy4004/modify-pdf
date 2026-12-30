// 그림 객체의 남은 그리기(5단계 A 과제 3 — 계획 D10, 개정 1 D10′): 다른 쪽·같은 쪽의 다른 그리기·폼·자기 자원 없는 폼·Type3 글리프에서 그리면 참,
// 상태의 그림 편집이 지우거나 간 그리기(skip)는 빼고 센다. 읽지 못한 내용은 남았다고 본다(알림 쪽 안전).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFStream, type PDFDocument } from "@cantoo/pdf-lib";
import { drawnSetDetail, isDrawnElsewhere } from "./image-draw-uses.ts";
import { buildSynthetic, type SyntheticSpec } from "./test-support/synthetic-pdf.ts";

const IMG = { kind: "image" } as const;

/** 문서를 만들고 Im0 객체와 쪽 잎을 준다 */
async function docOf(spec: SyntheticSpec, tweak?: (doc: PDFDocument) => void) {
  const doc = await buildSynthetic(spec);
  tweak?.(doc);
  const leaf = (i: number) => doc.getPage(i).node;
  const xo = leaf(0).Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  const target = xo.lookup(PDFName.of("Im0"), PDFStream);
  const drawn = (pages: readonly [number, readonly number[]][]) => isDrawnElsewhere(doc.context, target, pages.map(([i, skip]) => ({ leaf: leaf(i), skip: new Set(skip) })));
  return { doc, drawn };
}

test("공유 자원: 다른 쪽이 같은 그림을 그리면 참, 그 그리기뿐이면 거짓", async () => {
  const { drawn } = await docOf({ pages: [{ content: "/Im0 Do", uses: ["Im0"] }, { content: "/Im0 Do", uses: ["Im0"] }], xobjects: { Im0: IMG }, sharedResources: true });
  assert.equal(drawn([[0, [0]], [1, []]]), true);
  assert.equal(drawn([[0, [0]], [1, [0]]]), false);
  assert.equal(drawn([[0, [0]]]), false); // 둘째 쪽이 상태의 쪽 차례에 없다
});

test("같은 쪽의 다른 그리기", async () => {
  const { drawn } = await docOf({ pages: [{ content: "/Im0 Do q /Im0 Do Q", uses: ["Im0"] }], xobjects: { Im0: IMG } });
  assert.equal(drawn([[0, [0]]]), true);
  assert.equal(drawn([[0, [0, 1]]]), false);
});

test("폼 안에서만 다시 그려도 참 — 자기 자원이 있는 폼·없는 폼(부른 쪽 자원) 모두. 순환 폼은 멈춘다", async () => {
  const own = await docOf({ pages: [{ content: "/Im0 Do /Fm0 Do", uses: ["Im0", "Fm0"] }], xobjects: { Im0: IMG, Fm0: { kind: "form", content: "/Im0 Do", uses: ["Im0"] } } });
  assert.equal(own.drawn([[0, [0]]]), true);
  const bare = await docOf({ pages: [{ content: "/Im0 Do /Fm0 Do", uses: ["Im0", "Fm0"] }], xobjects: { Im0: IMG, Fm0: { kind: "form", content: "/Im0 Do", noResources: true } } });
  assert.equal(bare.drawn([[0, [0]]]), true);
  const loop = await docOf({
    pages: [{ content: "/Im0 Do /Fm0 Do", uses: ["Im0", "Fm0"] }],
    xobjects: { Im0: IMG, Fm0: { kind: "form", content: "/Fm1 Do", uses: ["Fm1"] }, Fm1: { kind: "form", content: "/Fm0 Do", uses: ["Fm0"] } },
  });
  assert.equal(loop.drawn([[0, [0]]]), false);
});

test("Type3 글리프가 그림을 그리면 참(자기 자원 없는 Type3 은 쪽 자원으로)", async () => {
  const { drawn } = await docOf({ pages: [{ content: "/Im0 Do BT /T3 10 Tf (a) Tj ET", uses: ["Im0"] }], xobjects: { Im0: IMG } }, (doc) => {
    const ctx = doc.context;
    const proc = ctx.register(ctx.stream("0 0 d0 /Im0 Do"));
    const font = ctx.register(ctx.obj({
      Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1, 1], FontMatrix: [1, 0, 0, 1, 0, 0],
      CharProcs: { a: proc }, Encoding: { Type: "Encoding", Differences: [97, "a"] }, FirstChar: 97, LastChar: 97, Widths: [1],
    }));
    doc.getPage(0).node.Resources()!.set(PDFName.of("Font"), ctx.obj({ T3: font }));
  });
  assert.equal(drawn([[0, [0]]]), true);
});

test("다른 쪽 내용을 읽지 못하면 남았다고 본다", async () => {
  const { drawn } = await docOf({ pages: [{ content: "/Im0 Do", uses: ["Im0"] }, { content: "(unclosed", uses: ["Im0"] }], xobjects: { Im0: IMG }, sharedResources: true });
  assert.equal(drawn([[0, [0]]]), false);
  assert.equal(drawn([[0, [0]], [1, []]]), true);
});

test("(8c N1 — 최종 고침) 읽지 못하는 쪽 뒤의 쪽도 걷는다: 뒤 쪽에서 확실히 그리면 found 에 들고, complete 는 거짓(읽지 못한 쪽은 그대로 모름)", async () => {
  const pages = [{ content: "/Im0 Do", uses: ["Im0"] }, { content: "(unclosed", uses: ["Im0"] }, { content: "/Im0 Do", uses: ["Im0"] }];
  const doc = await buildSynthetic({ pages, xobjects: { Im0: IMG }, sharedResources: true });
  const target = doc.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict).lookup(PDFName.of("Im0"), PDFStream);
  const at = (skips: readonly (readonly number[])[]) => drawnSetDetail(doc.context, new Set([target]), skips.map((skip, i) => ({ leaf: doc.getPage(i).node, skip: new Set(skip) })));
  const later = at([[0], [], []]);
  assert.deepEqual([later.found.has(target), later.complete], [true, false], "뒤 쪽의 그리기를 찾지 못했다");
  const none = at([[0], [], [0]]);
  assert.deepEqual([none.found.has(target), none.complete], [false, false], "대조: 뒤 쪽도 지우면 찾은 것이 없다");
});
