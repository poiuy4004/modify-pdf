// 개체를 쓴 쪽의 옛 자원 사전이 고아로 남지 않는다(과제 6 재검토 M-F — 개체 써넣기는 쪽 자원을 얕게 복사해 바꾼다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import { deletePages, rotatePages } from "../core/page-ops.ts";
import { buildDocument } from "./build.ts";
import { reachableFromTrailer } from "./build-sweep.ts";
import type { AssetPayload } from "./protocol.ts";
import { session } from "./test-support/build-check.ts";
import { jpegOf } from "./test-support/object-docs.ts";
import { sampleObjects, withObjects } from "./test-support/preview-docs.ts";

const NOW = new Date(Date.UTC(2026, 11, 13, 1, 2, 3));
const ASSETS: AssetPayload = { images: { "img-1": jpegOf("#0000ff", 8, 8) }, fonts: {} };
const N = (s: string): PDFName => PDFName.of(s);

type Layout = "parentDirect" | "parentIndirect" | "sharedIndirect" | "grandparent";

/**
 * 쪽 셋, 자원은 상속(배치마다 다르게): 글꼴 /F1(모든 쪽)과 그림 /ImX(1쪽만 — 지울 쪽). 자원 사전의 하위 사전(/Font)은 간접 객체
 * parentDirect: 부모 /Pages 의 직접 사전, parentIndirect: 부모의 간접 사전, sharedIndirect: 쪽마다 같은 간접 사전, grandparent: 조부모의 간접 사전
 */
async function inheritedDoc(layout: Layout): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const font = c.register(c.obj({ Type: "Font", Subtype: "Type1", BaseFont: "Helvetica" }));
  const img = c.register(c.stream(new Uint8Array(300).fill(7), { Type: "XObject", Subtype: "Image", Width: 10, Height: 10, ColorSpace: "DeviceGray", BitsPerComponent: 8 }));
  const fonts = c.register(c.obj({ F1: font }));
  const resources = c.obj({ Font: fonts, XObject: c.obj({ ImX: img }) });
  const resRef = c.register(resources);
  const root = d.catalog.get(N("Pages")) as PDFRef;
  const rootDict = c.lookup(root, PDFDict);
  let parent = root;
  if (layout === "grandparent") {
    const mid = c.register(c.obj({ Type: "Pages", Parent: root, Kids: [], Count: 0 }));
    rootDict.set(N("Kids"), c.obj([mid]));
    parent = mid;
  }
  const parentDict = c.lookup(parent, PDFDict);
  if (layout === "parentDirect") parentDict.set(N("Resources"), resources);
  if (layout === "parentIndirect") parentDict.set(N("Resources"), resRef);
  if (layout === "grandparent") rootDict.set(N("Resources"), resRef);
  const kids: PDFRef[] = [];
  for (let i = 0; i < 3; i++) {
    const body = i === 1 ? "q 50 0 0 50 10 10 cm /ImX Do Q BT /F1 12 Tf 10 100 Td (one) Tj ET" : `BT /F1 12 Tf 10 100 Td (p${i}) Tj ET`;
    const leaf = c.obj({ Type: "Page", Parent: parent, MediaBox: [0, 0, 200, 200], Contents: c.register(c.stream(body)) });
    if (layout === "sharedIndirect") leaf.set(N("Resources"), resRef);
    kids.push(c.register(leaf));
  }
  parentDict.set(N("Kids"), c.obj(kids));
  parentDict.set(N("Count"), c.obj(3));
  if (layout === "grandparent") rootDict.set(N("Count"), c.obj(3));
  return d.save({ useObjectStreams: false, addDefaultPage: false });
}

/** 저장 결과에서 트레일러로부터 닿지 않는 간접 객체(객체 스트림·교차 참조 스트림 같은 구조 객체는 뺀다) */
async function orphans(bytes: Uint8Array): Promise<string[]> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const { refs } = reachableFromTrailer(pdf);
  const out: string[] = [];
  for (const [ref, obj] of pdf.context.enumerateIndirectObjects()) {
    if (refs.has(ref)) continue;
    const type = obj instanceof PDFStream || obj instanceof PDFRawStream ? obj.dict.get(N("Type")) : undefined;
    if (type === N("ObjStm") || type === N("XRef")) continue;
    out.push(`${ref.toString()} ${obj.toString().slice(0, 80)}`);
  }
  return out;
}

for (const layout of ["parentDirect", "parentIndirect", "sharedIndirect", "grandparent"] as const) {
  test(`M-F(${layout}): 상속 자원 쪽에 개체를 쓰고 다른 쪽을 지워도 고아 객체가 없다`, async () => {
    const { sources, state } = await session([["a", await inheritedDoc(layout)]]);
    const edited = withObjects(deletePages(state, ["a:1"]), { "a:0": sampleObjects(200, 200, "img-1") });
    const out = await buildDocument(sources, edited, { now: NOW, assets: ASSETS });
    assert.deepEqual(await orphans(out.bytes), []);
    // 개체를 둘 다에 쓰고(같은 옛 사전을 두 쪽이 나눠 씀) 돌린 경우도
    const both = withObjects(rotatePages(deletePages(state, ["a:1"]), ["a:2"], 90), { "a:0": sampleObjects(200, 200, "img-1"), "a:2": sampleObjects(200, 200, "img-1") });
    assert.deepEqual(await orphans((await buildDocument(sources, both, { now: NOW, assets: ASSETS })).bytes), []);
  });
}

test("M-F: 옛 자원 사전을 아직 쓰는 쪽(개체 없는 쪽)이 있으면 지우지 않는다 — 그 쪽 글자가 그대로", async () => {
  const { sources, state } = await session([["a", await inheritedDoc("sharedIndirect")]]);
  const edited = withObjects(state, { "a:0": sampleObjects(200, 200, "img-1") });
  const out = await buildDocument(sources, edited, { now: NOW, assets: ASSETS });
  assert.deepEqual(await orphans(out.bytes), []);
  const pdf = await PDFDocument.load(out.bytes, { updateMetadata: false });
  for (const i of [1, 2]) {
    const res = pdf.getPage(i).node.lookup(N("Resources"));
    const fonts = res instanceof PDFDict ? pdf.context.lookup(res.get(N("Font"))) : undefined;
    assert.ok(fonts instanceof PDFDict && fonts.has(N("F1")), `쪽 ${i} 의 /F1 이 살아 있다`);
  }
});
