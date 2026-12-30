// 이름 값이 간접 객체(/Widget·/Form·/GoTo 등을 가리키는 참조)여도 엔진이 뷰어(PDF.js·poppler — 둘 다 참조를 풀어 읽는다)와 같게
// 판정하는지(과제 6 재검토 M-B 훑기 → 수정 3회차). 자리마다 간접 값 문서로 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { deletePages, insertSource, movePages } from "../core/page-ops.ts";
import { buildDocument } from "./build.ts";
import { normalizeDocument } from "./rewrite.ts";
import { session } from "./test-support/build-check.ts";
import { diffPixels } from "./test-support/pdfjs-raster.ts";
import { drawPage } from "./test-support/preview-docs.ts";

const NOW = new Date(Date.UTC(2026, 11, 13, 1, 2, 3));
const N = (s: string): PDFName => PDFName.of(s);
const save = (d: PDFDocument): Promise<Uint8Array> => d.save({ useObjectStreams: false, addDefaultPage: false });
const load = (b: Uint8Array): Promise<PDFDocument> => PDFDocument.load(b, { updateMetadata: false });
/** 이름 s 를 담은 간접 객체 */
const ind = (c: PDFContext, s: string): PDFRef => c.register(N(s));

/**
 * 쪽 둘이 자원 사전 하나를 나눠 쓴다. 0쪽은 양식 /Fm0 만 그리고, 양식(자기 /Resources 없음 — 부른 쪽 자원에서 /Im0 을 찾는다)이
 * 그림 /Im0 을 그린다. 1쪽(지울 쪽)은 /Im1 만 그린다. 양식의 /Subtype 은 간접 이름 /Form.
 */
async function indirectFormDoc(): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const img = (v: number) => c.register(c.stream(new Uint8Array(12).fill(v), { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
  const form = c.register(c.stream("q 100 0 0 100 50 50 cm /Im0 Do Q", { Type: "XObject", Subtype: ind(c, "Form"), BBox: [0, 0, 300, 300] }));
  const res = c.register(c.obj({ XObject: c.obj({ Fm0: form, Im0: img(40), Im1: img(200) }) }));
  for (const body of ["/Fm0 Do", "q 100 0 0 100 50 50 cm /Im1 Do Q"]) {
    const page = d.addPage([300, 300]);
    page.node.set(N("Resources"), res);
    page.node.set(N("Contents"), c.register(c.stream(body)));
  }
  return save(d);
}

test("build-walk-steps: 간접 /Subtype /Form 양식이 부른 쪽 자원에서 쓰는 그림을, 다른 쪽을 지울 때 가지치기가 지우지 않는다(남는 쪽 그림 그대로)", async () => {
  const bytes = await indirectFormDoc();
  const { sources, state } = await session([["a", bytes]]);
  const out = await buildDocument(sources, deletePages(state, ["a:1"]), { now: NOW });
  assert.equal(diffPixels(await drawPage(out.bytes, 1), await drawPage(bytes, 1)), 0);
  const pdf = await load(out.bytes);
  const res = pdf.getPage(0).node.lookup(N("Resources"));
  const xo = res instanceof PDFDict ? pdf.context.lookup(res.get(N("XObject"))) : undefined;
  assert.ok(xo instanceof PDFDict && xo.has(N("Im0")) && !xo.has(N("Im1")), "Im0 은 남고 지운 쪽만 쓰던 Im1 은 빠진다");
});

/** 바탕 양식: 칸 하나(/Kids 아래 위젯 둘, 위젯 /Subtype 간접). 지운 쪽 위젯은 칸에서 빠지고 남는 쪽 위젯은 남는다 */
async function indirectFormFieldDoc(): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const field = c.nextRef();
  const kids: PDFRef[] = [];
  for (let i = 0; i < 2; i++) {
    const page = d.addPage([200, 200]);
    const w = c.register(c.obj({ Type: "Annot", Subtype: ind(c, "Widget"), Parent: field, Rect: [10, 10, 60, 40], P: page.ref }));
    page.node.set(N("Annots"), c.obj([w]));
    kids.push(w);
  }
  c.assign(field, c.obj({ FT: "Tx", T: PDFString.of("f"), Kids: kids }));
  d.catalog.set(N("AcroForm"), c.obj({ Fields: [field] }));
  return save(d);
}

test("build-forms: 위젯 /Subtype 이 간접이어도 칸의 /Kids 아이를 위젯으로 본다 — 지운 쪽 위젯만 빠지고 칸은 남는다", async () => {
  const { sources, state } = await session([["a", await indirectFormFieldDoc()]]);
  const pdf = await load((await buildDocument(sources, deletePages(state, ["a:1"]), { now: NOW })).bytes);
  const c = pdf.context;
  const form = c.lookup(pdf.catalog.get(N("AcroForm")));
  const fields = form instanceof PDFDict ? c.lookup(form.get(N("Fields"))) : undefined;
  assert.ok(fields !== undefined);
  const field = c.lookup((fields as unknown as { get(i: number): PDFRef }).get(0));
  const kids = field instanceof PDFDict ? c.lookup(field.get(N("Kids"))) : undefined;
  const list = (kids as unknown as { asArray(): PDFRef[] }).asArray();
  assert.deepEqual(list.map((r) => r.toString()), [pdf.getPage(0).node.lookup(N("Annots"), PDFArray).get(0)!.toString()]);
});

/** 팝업(/Subtype 간접 /Popup)의 /Parent 가 지운 쪽 주석을 가리킨다 */
async function indirectPopupDoc(): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const p0 = d.addPage([200, 200]), p1 = d.addPage([200, 200]);
  const note = c.register(c.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 20, 20], Contents: PDFString.of("n"), P: p1.ref }));
  p1.node.set(N("Annots"), c.obj([note]));
  const popup = c.register(c.obj({ Type: "Annot", Subtype: ind(c, "Popup"), Rect: [20, 20, 120, 80], Parent: note }));
  p0.node.set(N("Annots"), c.obj([popup]));
  return save(d);
}

test("build-annots: /Subtype 이 간접 /Popup 인 팝업의 /Parent 가 지운 쪽 주석이면 뗀다", async () => {
  const { sources, state } = await session([["a", await indirectPopupDoc()]]);
  const pdf = await load((await buildDocument(sources, deletePages(state, ["a:1"]), { now: NOW })).bytes);
  const annots = pdf.getPage(0).node.lookup(N("Annots"));
  const popup = pdf.context.lookup((annots as unknown as { get(i: number): PDFRef }).get(0));
  assert.ok(popup instanceof PDFDict && !popup.has(N("Parent")));
});

/** 책갈피·열기 동작·링크가 아닌 주석의 /A 가 /S 간접 /GoTo 로 지울 쪽(1쪽)을 가리킨다. 책갈피만 있고 /PageMode /UseOutlines(간접) */
async function indirectGotoDoc(): Promise<Uint8Array> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const p0 = d.addPage([200, 200]), p1 = d.addPage([200, 200]);
  const go = () => c.obj({ S: ind(c, "GoTo"), D: [p1.ref, N("Fit")] });
  const outlines = c.nextRef(), item = c.nextRef();
  c.assign(item, c.obj({ Title: PDFString.of("one"), Parent: outlines, A: go() }));
  c.assign(outlines, c.obj({ Type: "Outlines", First: item, Last: item, Count: 1 }));
  d.catalog.set(N("Outlines"), outlines);
  d.catalog.set(N("PageMode"), ind(c, "UseOutlines"));
  d.catalog.set(N("OpenAction"), go());
  const sq = c.register(c.obj({ Type: "Annot", Subtype: "Square", Rect: [10, 10, 50, 50], C: [1, 0, 0], A: go() }));
  p0.node.set(N("Annots"), c.obj([sq]));
  return save(d);
}

test("build-context·build-dests·build-outline·build-link-remap: /S 간접 /GoTo 동작도 지운 쪽 대상으로 정리하고, 책갈피가 다 빠지면 간접 /UseOutlines 도 뺀다", async () => {
  const { sources, state } = await session([["a", await indirectGotoDoc()]]);
  const out = await buildDocument(sources, deletePages(state, ["a:1"]), { now: NOW });
  const pdf = await load(out.bytes);
  assert.equal(pdf.catalog.get(N("Outlines")), undefined, "지운 쪽만 가리키던 책갈피가 빠진다");
  assert.equal(pdf.catalog.get(N("PageMode")), undefined, "책갈피가 없으니 /UseOutlines 도 뺀다");
  assert.equal(pdf.catalog.get(N("OpenAction")), undefined, "지운 쪽을 여는 동작을 뺀다");
});

test("build-link-remap: 끼워 넣은 원본의 주석 동작이 /S 간접 /GoTo 로 함께 들어오지 않는 쪽을 가리키면 쪽 이동을 뗀다(주석은 남는다)", async () => {
  const base = await PDFDocument.create({ updateMetadata: false });
  base.addPage([200, 200]);
  const { sources, state } = await session([["a", await save(base)], ["x", await indirectGotoDoc()]]);
  const x = sources.get("x")!;
  const s = deletePages(insertSource(state, { id: "x", name: "x.pdf", byteLength: x.original.length, pageCount: x.pages.length }, 1), ["x:1"]);
  const out = await buildDocument(sources, s, { now: NOW });
  const pdf = await load(out.bytes);
  assert.equal(pdf.getPageCount(), 2);
  const annots = pdf.getPage(1).node.lookup(N("Annots"));
  const sq = pdf.context.lookup((annots as unknown as { get(i: number): PDFRef }).get(0));
  assert.ok(sq instanceof PDFDict && !sq.has(N("A")) && !sq.has(N("Dest")), "링크가 아닌 주석의 쪽 이동을 뗀다");
});

test("build-int-dests: 바탕 /OpenAction 이 /S 간접 /GoTo + 정수 쪽 번호면 차례가 바뀔 때 원래 쪽 ref 로 고정한다", async () => {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  d.addPage([200, 200]);
  const p1 = d.addPage([300, 300]);
  d.catalog.set(N("OpenAction"), c.obj({ S: ind(c, "GoTo"), D: [1, N("Fit")] }));
  const { sources, state } = await session([["a", await save(d)]]);
  const pdf = await load((await buildDocument(sources, movePages(state, ["a:1"], "a:0"), { now: NOW })).bytes);
  const open = pdf.context.lookup(pdf.catalog.get(N("OpenAction")));
  const dest = open instanceof PDFDict ? pdf.context.lookup(open.get(N("D"))) : undefined;
  assert.equal((dest as unknown as { get(i: number): unknown }).get(0), pdf.getPage(0).ref, "원래 1쪽(이제 결과 0쪽)을 가리킨다");
  void p1;
});

test("build-dests: 지운 쪽을 여는 /OpenAction(/S 간접 /GoTo)은 직접 이름일 때와 같은 길로 빠진다(동작 정리 알림 없음)", async () => {
  const result = async (indirect: boolean) => {
    const d = await PDFDocument.create({ updateMetadata: false });
    const c = d.context;
    d.addPage([200, 200]);
    const p1 = d.addPage([200, 200]);
    d.catalog.set(N("OpenAction"), c.obj({ S: indirect ? ind(c, "GoTo") : N("GoTo"), D: [p1.ref, N("Fit")] }));
    const { sources, state } = await session([["a", await save(d)]]);
    const out = await buildDocument(sources, deletePages(state, ["a:1"]), { now: NOW });
    return { open: (await load(out.bytes)).catalog.get(N("OpenAction")), actions: out.detail.removedActions, notices: out.notices };
  };
  const direct = await result(false), indirect = await result(true);
  assert.equal(indirect.open, undefined);
  assert.deepEqual(indirect, direct);
});

test("build-actions actionKind: 끼워 넣은 쪽 링크의 /S 가 간접 /URI 여도 URI 동작으로 남긴다", async () => {
  const base = await PDFDocument.create({ updateMetadata: false });
  base.addPage([200, 200]);
  const x = await PDFDocument.create({ updateMetadata: false });
  const c = x.context;
  const page = x.addPage([200, 200]);
  page.node.set(N("Annots"), c.obj([c.register(c.obj({ Type: "Annot", Subtype: "Link", Rect: [0, 0, 50, 50], A: c.obj({ S: ind(c, "URI"), URI: PDFString.of("https://example.com") }) }))]));
  const { sources, state } = await session([["a", await save(base)], ["x", await save(x)]]);
  const xs = sources.get("x")!;
  const s = insertSource(state, { id: "x", name: "x.pdf", byteLength: xs.original.length, pageCount: xs.pages.length }, 1);
  const pdf = await load((await buildDocument(sources, s, { now: NOW })).bytes);
  const annots = pdf.getPage(1).node.lookup(N("Annots"));
  const link = pdf.context.lookup((annots as unknown as { get(i: number): PDFRef }).get(0));
  const action = link instanceof PDFDict ? pdf.context.lookup(link.get(N("A"))) : undefined;
  assert.ok(action instanceof PDFDict && action.has(N("URI")), "URI 동작이 남는다");
});

test("개체·편집 없는 저장 = 정규화본: 간접 이름 문서들도 고친 판정에서 같은 바이트", async () => {
  for (const make of [indirectFormDoc, indirectFormFieldDoc, indirectPopupDoc, indirectGotoDoc]) {
    const { sources, state } = await session([["a", await make()]]);
    const forced = await buildDocument(sources, state, { now: NOW, forceRewrite: true });
    assert.deepEqual(forced.bytes, await normalizeDocument(sources.get("a")!, { now: NOW }));
  }
});
