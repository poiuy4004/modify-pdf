// 다시 쓴 그림 사본의 정체(5단계 B2 최종 검토 I1): 사본을 나눠 쓰는 열쇠에 원래 객체가 들어간다. 날바이트·요약이 같아 결과 열쇠가 같은 서로 다른
// 그림 객체 둘은 사본을 따로 받아, 각 사본이 자기 원본의 /ColorSpace(팔레트)·/OC·/StructParent 를 지닌다. 같은 객체를 같은 칸으로 그린 그리기만 사본 하나를 나눠 쓴다(D9).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument } from "@cantoo/pdf-lib";
import type { PageId } from "../core/doc-state.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { AREA_LEFT, IMG_DRAW, addFlateImage, figureTree, imagePdf } from "./test-support/redact-image-docs.ts";
import { facts, planOf, saved } from "./test-support/redact-image-session.ts";

const IDX = Uint8Array.from({ length: 64 }, (_, i) => i % 4);
const PAL_A = "000000FF000000FF000000FFFFFFFF";
const PAL_B = "FFFF00FF00FF00FFFF808080";
const BOTH: [PageId, readonly number[]][] = [["a:0", AREA_LEFT], ["a:1", AREA_LEFT]];

/** 같은 색인 표본·같은 hival 3 이고 팔레트·/OC 만 다른 Indexed 그림 */
function indexed(ctx: PDFContext, palette: string, ocName: string): PDFRef {
  const oc = ctx.register(ctx.obj({ Type: "OCG", Name: ocName }));
  const cs = ctx.obj([PDFName.of("Indexed"), PDFName.of("DeviceRGB"), ctx.obj(3), PDFHexString.of(palette)]);
  return addFlateImage(ctx, IDX, { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: cs, OC: oc } as never);
}

/** 결과 쪽 i 의 다시 쓴 그림(RdI…) ref */
function copyOn(doc: PDFDocument, i: number): PDFRef {
  const xo = doc.context.lookup(doc.getPage(i).node.Resources()!.get(PDFName.of("XObject")), PDFDict);
  const hit = [...xo.entries()].find(([k]) => k.decodeText().startsWith("RdI"));
  assert.ok(hit !== undefined && hit[1] instanceof PDFRef, `쪽 ${i} 에 다시 쓴 그림이 없다`);
  return hit[1];
}

/** 사본의 팔레트(16진)와 /OC 이름 */
function looks(doc: PDFDocument, ref: PDFRef): { palette: string; oc: string } {
  const s = doc.context.lookup(ref, PDFStream);
  const cs = doc.context.lookup(s.dict.get(PDFName.of("ColorSpace")), PDFArray);
  const oc = doc.context.lookup(s.dict.get(PDFName.of("OC")), PDFDict);
  return { palette: (doc.context.lookup(cs.get(3)) as PDFHexString).asString(), oc: String(oc.get(PDFName.of("Name"))) };
}

test("(I1) 같은 바이트·다른 팔레트·다른 /OC 그림 둘 → 사본이 둘이고, 각 사본이 자기 원본의 팔레트·/OC 를 지닌다", async () => {
  const bytes = await imagePdf((ctx) => [
    { content: IMG_DRAW, xobjects: { Im0: indexed(ctx, PAL_A, "A") } },
    { content: IMG_DRAW, xobjects: { Im0: indexed(ctx, PAL_B, "B") } },
  ]);
  const r = await saved(bytes, BOTH);
  const doc = await reopen(r.bytes);
  const [c0, c1] = [copyOn(doc, 0), copyOn(doc, 1)];
  assert.notEqual(c0, c1, "서로 다른 원본이 사본 하나를 나눠 쓴다");
  assert.deepEqual(looks(doc, c0), { palette: PAL_A, oc: "/A" });
  assert.deepEqual(looks(doc, c1), { palette: PAL_B, oc: "/B" });
  const plan = await planOf(r.t, r.t.state, BOTH);
  assert.deepEqual(plan.pages.map(facts), r.reports.map(facts), "확인 창 셈 = 내려받기 셈");
});

test("(I1) 같은 바이트 그림 둘이 각자 Figure 에 속하면 → 사본마다 자기 /StructParent, OBJR 이 자기 사본을 가리킨다", async () => {
  const gray = { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray" } as const;
  const ims: PDFRef[] = [];
  const bytes = await imagePdf((ctx) => {
    ims.push(addFlateImage(ctx, IDX, gray), addFlateImage(ctx, IDX, gray));
    return [{ content: IMG_DRAW, xobjects: { Im0: ims[0]! } }, { content: IMG_DRAW, xobjects: { Im0: ims[1]! } }];
  }, (doc, pages) => void figureTree(doc, [{ page: pages[0]!, image: ims[0]! }, { page: pages[1]!, image: ims[1]! }]));
  const r = await saved(bytes, BOTH);
  const doc = await reopen(r.bytes);
  const root = doc.context.lookup(doc.catalog.get(PDFName.of("StructTreeRoot")), PDFDict);
  const elems = doc.context.lookup(root.get(PDFName.of("K")), PDFArray).asArray().map((e) => doc.context.lookup(e, PDFDict));
  for (const i of [0, 1]) {
    const copy = copyOn(doc, i);
    const sp = doc.context.lookup(copy, PDFStream).dict.get(PDFName.of("StructParent")) as PDFNumber;
    assert.equal(sp.asNumber(), i, `쪽 ${i} 사본의 열쇠`);
    const objr = doc.context.lookup(elems[i]!.get(PDFName.of("K")), PDFDict);
    assert.equal(objr.get(PDFName.of("Obj")), copy, `Figure ${i} 의 OBJR`);
  }
  const plan = await planOf(r.t, r.t.state, BOTH);
  assert.deepEqual(plan.pages.map(facts), r.reports.map(facts));
});

test("(I1·D9) 같은 객체를 두 쪽에서 같은 칸으로 그리면 사본 하나를 나눠 쓴다", async () => {
  const bytes = await imagePdf((ctx) => {
    const im = indexed(ctx, PAL_A, "A");
    return [{ content: IMG_DRAW, xobjects: { Im0: im } }, { content: IMG_DRAW, xobjects: { Im0: im } }];
  });
  const r = await saved(bytes, BOTH);
  const doc = await reopen(r.bytes);
  assert.equal(copyOn(doc, 0), copyOn(doc, 1));
});
