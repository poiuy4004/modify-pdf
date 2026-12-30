// 과제 7: 구조 정보(태그)·쪽 이름표·글 흐름 — 지운 쪽 부분만 빼고(결정 P5 prune-partial), 불확실하면 통째로 뺀다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { rotatePages } from "../core/page-ops.ts";
import { buildDocument } from "./build.ts";
import { session } from "./test-support/build-check.ts";
import { sharedDoc } from "./test-support/build-docs.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { richDoc } from "./test-support/rich-pdf.ts";
import type { RichDoc } from "./test-support/rich-pdf.ts";
import { structDoc } from "./test-support/struct-docs.ts";
import { NOW, insertAll, keepPages, load, name } from "./test-support/build7.ts";

let cache: RichDoc | undefined;
const rich = async (): Promise<RichDoc> => (cache ??= await richDoc());
const all = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const without = (...gone: number[]): number[] => all.filter((i) => !gone.includes(i));
const structRoot = (doc: PDFDocument): PDFDict | undefined => doc.context.lookup(doc.catalog.get(name("StructTreeRoot"))) as PDFDict | undefined;

/** 숫자 트리의 열쇠(잎을 차례로)와 잎들의 /Limits */
function numberTree(doc: PDFDocument, node: PDFObject | undefined, keys: number[] = [], limits: number[][] = []): { keys: number[]; limits: number[][] } {
  const n = doc.context.lookup(node) as PDFDict;
  const nums = n.lookup(name("Nums"));
  if (nums instanceof PDFArray) {
    for (let i = 0; i < nums.size(); i += 2) keys.push((nums.get(i) as PDFNumber).asNumber());
    const lim = n.lookup(name("Limits"));
    if (lim instanceof PDFArray) limits.push(lim.asArray().map((x) => (x as PDFNumber).asNumber()));
  }
  const kids = n.lookup(name("Kids"));
  if (kids instanceof PDFArray) for (const k of kids.asArray()) numberTree(doc, k, keys, limits);
  return { keys, limits };
}

test("구조 정보: 돌리기만·순서만·끼워 넣기만 → /StructTreeRoot 그대로, tags-removed 없음, /PageLabels 는 돌리기만일 때 그대로", async () => {
  const r = await rich();
  const { sources, state } = await session([["a", r.bytes]]);
  const rotated = await buildDocument(sources, rotatePages(state, ["a:1"], 90), { now: NOW });
  const rd = await load(rotated.bytes);
  assert.ok(structRoot(rd) !== undefined && rd.catalog.get(name("PageLabels")) !== undefined);
  assert.ok(!rotated.notices.includes("tags-removed"));
  const reordered = await keepPages(r.bytes, [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  const od = await load(reordered.bytes);
  assert.ok(structRoot(od) !== undefined && !reordered.notices.includes("tags-removed"));
  assert.equal(od.catalog.get(name("PageLabels")), undefined);
  const inserted = (await insertAll(r.bytes, readFixture("en-times.pdf"))).result;
  const id = await load(inserted.bytes);
  assert.ok(structRoot(id) !== undefined && !inserted.notices.includes("tags-removed"));
  assert.equal(id.catalog.get(name("PageLabels")), undefined);
});

test("구조 정보: rich 쪽3 삭제 → 쪽3 요소만 빠짐(/Alt·글자 없음), ParentTree 열쇠 3 없음, tags-removed", async () => {
  const r = await rich();
  const out = await keepPages(r.bytes, without(3));
  const doc = await load(out.bytes);
  const root = structRoot(doc) as PDFDict;
  assert.ok(root !== undefined);
  assert.ok(!numberTree(doc, root.get(name("ParentTree"))).keys.includes(3));
  assert.ok(out.notices.includes("tags-removed"));
  assert.equal(await appearsAnywhere(out.bytes, "ALT-3-figure"), false);
  assert.equal(await appearsAnywhere(out.bytes, r.marks[3] as string), false);
});

test("구조 정보: 원래 없던 문서에서 쪽 삭제 → tags-removed 없음", async () => {
  const d = await sharedDoc("nostruct");
  const out = await keepPages(d.bytes, [0, 2]);
  assert.ok(!out.notices.includes("tags-removed"));
});

test("구조 정보: 4쪽 중 쪽2 삭제 → 잎 /Limits 다시 적기, /IDTree 에서 id-2 빠짐, 남은 요소의 /Alt 는 남음", async () => {
  const out = await keepPages(await structDoc(4), [0, 1, 3]);
  const doc = await load(out.bytes);
  const root = structRoot(doc) as PDFDict;
  const tree = numberTree(doc, root.get(name("ParentTree")));
  assert.deepEqual(tree.keys, [0, 1, 3]);
  assert.deepEqual(tree.limits, [[0, 1], [3, 3]]);
  const ids = doc.context.lookup(root.get(name("IDTree")), PDFDict).lookup(name("Names"), PDFArray).asArray()
    .filter((_, i) => i % 2 === 0).map((s) => (s as PDFString).decodeText());
  assert.deepEqual(ids, ["id-0", "id-1", "id-3"]);
  assert.equal(await appearsAnywhere(out.bytes, "ALT-2"), false);
  assert.equal(await appearsAnywhere(out.bytes, "ALT-3"), true);
  assert.equal(await appearsAnywhere(out.bytes, "PAGE-2-BODY"), false);
});

test("구조 정보: MCR /Stm 이 지운 쪽 내용 스트림을, OBJR 이 지운 쪽 그림을 가리켜도 저장되고 그 내용이 없다", async () => {
  const img = Uint8Array.from({ length: 48 }, (_, k) => (k * 7 + 22) & 0xff);
  const bytes = await structDoc(2, ({ ctx, pages, root, addTop }) => {
    const leaf1 = ctx.lookup(pages[1]) as PDFDict;
    const im = ctx.register(ctx.stream(img, { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
    leaf1.set(PDFName.of("Resources"), ctx.obj({ XObject: { ImS: im }, Font: (ctx.lookup((ctx.lookup(pages[0]) as PDFDict).get(PDFName.of("Resources"))) as PDFDict).get(PDFName.of("Font")) as PDFDict }));
    addTop(ctx.register(ctx.obj({ Type: "StructElem", S: "P", P: root, Pg: pages[0], K: { Type: "MCR", Pg: pages[1], Stm: leaf1.get(PDFName.of("Contents")), MCID: 0 } })));
    addTop(ctx.register(ctx.obj({ Type: "StructElem", S: "Figure", P: root, Pg: pages[1], K: { Type: "OBJR", Obj: im, Pg: pages[1] } })));
  });
  const out = await keepPages(bytes, [0]);
  assert.equal(await appearsAnywhere(out.bytes, "PAGE-1-BODY"), false);
  assert.equal(await appearsAnywhere(out.bytes, img), false);
  assert.ok(structRoot(await load(out.bytes)) !== undefined);
});

test("구조 정보: /Pg 없는 OBJR 이 지운 쪽 주석을 가리키면 그 아이만 빠지고, 그림을 가리키면(판정 불가) 통째로 뺀다", async () => {
  const annotCase = await structDoc(2, ({ ctx, pages, root, addTop }) => {
    const a = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 10, 10], Contents: PDFString.of("OBJR-MEMO"), StructParent: 9 }));
    (ctx.lookup(pages[1]) as PDFDict).set(PDFName.of("Annots"), ctx.obj([a]));
    addTop(ctx.register(ctx.obj({ Type: "StructElem", S: "Annot", P: root, K: { Type: "OBJR", Obj: a } })));
  });
  const a = await keepPages(annotCase, [0]);
  assert.equal(await appearsAnywhere(a.bytes, "OBJR-MEMO"), false);
  assert.ok(structRoot(await load(a.bytes)) !== undefined);
  const imgCase = await structDoc(2, ({ ctx, root, addTop }) => {
    const im = ctx.register(ctx.stream(new Uint8Array(3), { Type: "XObject", Subtype: "Image", Width: 1, Height: 1, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
    addTop(ctx.register(ctx.obj({ Type: "StructElem", S: "Figure", P: root, K: { Type: "OBJR", Obj: im } })));
  });
  const w = await keepPages(imgCase, [0]);
  const wd = await load(w.bytes);
  assert.equal(structRoot(wd), undefined);
  assert.equal(wd.getPages()[0]?.node.get(name("StructParents")), undefined);
  assert.ok(w.notices.includes("tags-removed"));
  assert.equal(w.detail.tagsRemovedWhole, true);
});

test("끼워 넣은 쪽과 그 주석의 /StructParents·/StructParent 는 지운다, 글 흐름(/Threads)은 쪽을 지우면 뺀다", async () => {
  const r = await rich();
  const { result } = await insertAll(readFixture("en-times.pdf"), r.bytes);
  const doc = await load(result.bytes);
  for (const p of doc.getPages().slice(1)) assert.equal(p.node.get(name("StructParents")), undefined);
  const src = await load(r.bytes);
  src.catalog.set(name("Threads"), src.context.obj([src.context.obj({ Type: "Thread" })]));
  const out = await keepPages(await src.save({ useObjectStreams: false }), without(3));
  assert.equal((await load(out.bytes)).catalog.get(name("Threads")), undefined);
});
