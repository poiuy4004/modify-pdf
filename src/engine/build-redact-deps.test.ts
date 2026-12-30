// 가리기의 딸린 것 정리(5단계 B1 과제 6c — 계획 D12, 개정 1 I4·I13/D13′·I14): 쪽 지우기가 없어도 가리기가 지운 주석의 짝·양식 칸·구조 트리 OBJR,
// 지운 그림을 가리키는 OBJR, 손댄 MCID 를 담은 StructElem 의 대체 글, 위젯을 지웠을 때 XFA 를 정리한다. 시험 4 는 과제 6 본문의 번호.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFRef, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { deletePages } from "../core/page-ops.ts";
import { bytesOf, drawsIn } from "./test-support/image-session.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { built } from "./test-support/line-session.ts";
import { countObjects, isImage, resourceNames } from "./test-support/object-docs.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";
import { AREA_A, TEXT, redactDoc, redactSession, reopen, withArea } from "./test-support/redact-docs.ts";

const N = (s: string) => PDFName.of(s);
const IMG_AREA = [5, 15, 65, 55] as const;
const DRAW = "q 50 0 0 30 10 20 cm /Im0 Do Q";
/** 글자 A 에 걸치는 상자(AREA_A 안) */
const HIT_RECT = [112, 600, 118, 610];
const FAR_RECT = [400, 100, 450, 120];

/** 구조 트리 뿌리에서 닿는 요소와 OBJR 의 /Obj(참조 그대로) */
function structWalk(pdf: PDFDocument): { elems: PDFDict[]; objrTargets: PDFObject[] } {
  const c = pdf.context;
  const elems: PDFDict[] = [];
  const objrTargets: PDFObject[] = [];
  const root = pdf.catalog.lookupMaybe(N("StructTreeRoot"), PDFDict);
  const visit = (raw: PDFObject | undefined, depth: number): void => {
    if (raw === undefined || depth > 50) return;
    const v = c.lookup(raw);
    if (v instanceof PDFArray) return v.asArray().forEach((x) => visit(x, depth + 1));
    if (!(v instanceof PDFDict)) return;
    if (v.get(N("Type")) === N("OBJR")) return void objrTargets.push(v.get(N("Obj"))!);
    if (v.get(N("Type")) === N("MCR")) return;
    if (v !== root) elems.push(v);
    visit(v.get(N("K")), depth + 1);
  };
  if (root !== undefined) visit(root, 0);
  return { elems, objrTargets };
}

const str = (d: PDFDict, key: string): string | undefined => d.lookupMaybe(N(key), PDFString)?.asString();

/** 구조 트리를 단다: 최상위 요소들(뿌리 /K) — 각 요소는 /P 뿌리 */
function addStructure(doc: PDFDocument, ctx: PDFContext, elems: (root: PDFRef) => Record<string, unknown>[]): void {
  const root = ctx.nextRef();
  const refs = elems(root).map((e) => ctx.register(ctx.obj({ Type: "StructElem", P: root, ...e } as never)));
  ctx.assign(root, ctx.obj({ Type: "StructTreeRoot", K: refs }));
  doc.catalog.set(N("StructTreeRoot"), root);
  doc.catalog.set(N("MarkInfo"), ctx.obj({ Marked: true }));
}

/** 위젯 모양 스트림(글자 표지를 그린다) */
function widget(ctx: PDFContext, page: PDFRef, rect: number[], tag: string, extra: Record<string, unknown> = {}): PDFRef {
  const ap = ctx.register(ctx.stream(`BT /F1 8 Tf 3 10 Td (AP-${tag}) Tj ET`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 60, 30] }));
  return ctx.register(ctx.obj({ Type: "Annot", Subtype: "Widget", Rect: rect, P: page, F: 4, FT: "Tx", T: PDFString.of(tag), V: PDFString.of(`V-${tag}`), AP: { N: ap }, ...extra } as never));
}

/** 시험 4 의 문서: 글자 A 위 링크·위젯, 멀리 있는 위젯, 구조 트리의 OBJR 셋. xfa 면 /AcroForm /XFA 를 단다 */
async function linkWidgetDoc(xfa = false): Promise<Uint8Array> {
  return redactDoc([TEXT], (doc, ctx) => {
    const page = doc.getPage(0).ref;
    const link = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: HIT_RECT, Border: [0, 0, 0], StructParent: 0 }));
    const hit = widget(ctx, page, [110, 596, 120, 618], "WSECRET");
    const far = widget(ctx, page, FAR_RECT, "WKEEP");
    doc.getPage(0).node.set(N("Annots"), ctx.obj([link, hit, far]));
    const xfaStream = ctx.register(ctx.stream("<xdp>XFA-SECRET</xdp>"));
    doc.catalog.set(N("AcroForm"), ctx.obj({ Fields: [hit, far], ...(xfa ? { XFA: xfaStream } : {}) }));
    addStructure(doc, ctx, () => [
      { S: "Link", Pg: page, K: [ctx.obj({ Type: "OBJR", Obj: link })] },
      { S: "Form", Pg: page, K: [ctx.obj({ Type: "OBJR", Obj: hit }), ctx.obj({ Type: "OBJR", Obj: far })] },
    ]);
  });
}

const annotTags = (pdf: PDFDocument): string[] => (pdf.getPage(0).node.lookupMaybe(N("Annots"), PDFArray)?.asArray() ?? [])
  .map((a) => { const d = pdf.context.lookup(a, PDFDict); return str(d, "T") ?? String(d.get(N("Subtype"))); });

test("4: 링크·위젯이 영역과 겹침 → /Annots·/Fields·구조 트리 OBJR 에서 빠지고 위젯 모양 바이트가 결과에 없다", async () => {
  const bytes = await linkWidgetDoc();
  assert.equal(await appearsAnywhere(bytes, "AP-WSECRET"), true);
  const t = await redactSession(bytes);
  const r = built(await t.build(withArea(t.state, "a:0", AREA_A)));
  const out = new Uint8Array(r.bytes);
  const pdf = await reopen(out);
  assert.deepEqual(annotTags(pdf), ["WKEEP"]);
  const fields = pdf.catalog.lookup(N("AcroForm"), PDFDict).lookup(N("Fields"), PDFArray).asArray().map((f) => str(pdf.context.lookup(f, PDFDict), "T"));
  assert.deepEqual(fields, ["WKEEP"]);
  const { elems, objrTargets } = structWalk(pdf);
  assert.deepEqual(objrTargets.map((o) => str(pdf.context.lookup(o, PDFDict), "T")), ["WKEEP"]);
  assert.deepEqual(elems.map((e) => String(e.get(N("S")))), ["/Form"], "OBJR 을 다 잃은 Link 요소도 빠진다");
  assert.equal(await appearsAnywhere(out, "AP-WSECRET"), false);
  assert.equal(await appearsAnywhere(out, "AP-WKEEP"), true);
  assert.equal(r.notices.includes("xfa-removed"), false, "XFA 가 없던 문서");
});

test("I14: 위젯을 지우면 /AcroForm /XFA 를 빼고 xfa-removed 를 알린다. 위젯을 지우지 않으면 XFA 는 그대로", async () => {
  const bytes = await linkWidgetDoc(true);
  const t = await redactSession(bytes);
  const r = built(await t.build(withArea(t.state, "a:0", AREA_A)));
  const out = new Uint8Array(r.bytes);
  assert.equal(await appearsAnywhere(out, "XFA-SECRET"), false);
  assert.ok(r.notices.includes("xfa-removed"), r.notices.join());
  const keep = built(await t.build(withArea(t.state, "a:0", [101, 590, 109, 625]))); // X 만 — 주석과 겹치지 않음
  assert.equal(await appearsAnywhere(new Uint8Array(keep.bytes), "XFA-SECRET"), true);
  assert.equal(keep.notices.includes("xfa-removed"), false);
});

test("D12: 지운 메모의 팝업·답글 짝을 끊어 그 /Contents 바이트가 결과에 없다(답글·팝업 자신은 남는다)", async () => {
  const bytes = await redactDoc([TEXT], (doc, ctx) => {
    const page = doc.getPage(0).ref;
    const note = ctx.nextRef();
    const popup = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Popup", Rect: [300, 300, 400, 400], Parent: note, P: page }));
    const reply = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Text", Rect: FAR_RECT, IRT: note, RT: "R", Contents: PDFString.of("REPLY-OK"), P: page }));
    ctx.assign(note, ctx.obj({ Type: "Annot", Subtype: "Text", Rect: HIT_RECT, Contents: PDFString.of("NOTE-SECRET"), Popup: popup, P: page }));
    doc.getPage(0).node.set(N("Annots"), ctx.obj([note, popup, reply]));
  });
  assert.equal(await appearsAnywhere(bytes, "NOTE-SECRET"), true);
  const t = await redactSession(bytes);
  const out = bytesOf(await t.build(withArea(t.state, "a:0", AREA_A)));
  assert.equal(await appearsAnywhere(out, "NOTE-SECRET"), false);
  assert.equal(await appearsAnywhere(out, "REPLY-OK"), true);
  const pdf = await reopen(out);
  const left = (pdf.getPage(0).node.lookup(N("Annots"), PDFArray).asArray()).map((a) => pdf.context.lookup(a, PDFDict));
  assert.deepEqual(left.map((a) => String(a.get(N("Subtype")))), ["/Popup", "/Text"]);
  assert.equal(left[0]!.get(N("Parent")), undefined);
  assert.equal(left[1]!.get(N("IRT")), undefined);
});

test("D12: 쪽 지우기 없는 정리는 지운 주석 기준이라 가리기와 무관한 짝(/Annots 밖 팝업)·칸(어느 쪽에도 없는 위젯)은 그대로", async () => {
  const bytes = await redactDoc([TEXT], (doc, ctx) => {
    const page = doc.getPage(0).ref;
    const note = ctx.nextRef();
    const popup = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Popup", Rect: [300, 300, 400, 400], Parent: note }));
    ctx.assign(note, ctx.obj({ Type: "Annot", Subtype: "Text", Rect: FAR_RECT, Contents: PDFString.of("KEEP-NOTE"), Popup: popup, P: page }));
    const hit = widget(ctx, page, [110, 596, 120, 618], "WSECRET");
    const orphan = widget(ctx, page, [10, 10, 20, 20], "ORPHAN");
    doc.getPage(0).node.set(N("Annots"), ctx.obj([note, hit]));
    doc.catalog.set(N("AcroForm"), ctx.obj({ Fields: [hit, orphan] }));
  });
  const t = await redactSession(bytes);
  const pdf = await reopen(bytesOf(await t.build(withArea(t.state, "a:0", AREA_A))));
  const fields = pdf.catalog.lookup(N("AcroForm"), PDFDict).lookup(N("Fields"), PDFArray).asArray().map((f) => str(pdf.context.lookup(f, PDFDict), "T"));
  assert.deepEqual(fields, ["ORPHAN"]);
  const note = pdf.context.lookup(pdf.getPage(0).node.lookup(N("Annots"), PDFArray).get(0), PDFDict);
  assert.ok(note.get(N("Popup")) instanceof PDFRef, "/Annots 밖 팝업 짝은 끊지 않는다");
});

/** 글자 A 위 위젯 WSECRET 과, 그것을 가리키는 동작 하나(kind)를 가진 문서 */
async function actionDoc(kind: "reset" | "hide" | "open"): Promise<Uint8Array> {
  return redactDoc([TEXT], (doc, ctx) => {
    const page = doc.getPage(0).ref;
    const hit = widget(ctx, page, [110, 596, 120, 618], "WSECRET");
    const annots: PDFRef[] = [hit];
    const fields: PDFRef[] = [hit];
    if (kind === "reset") {
      const keep = widget(ctx, page, FAR_RECT, "WKEEP", { A: ctx.obj({ S: "ResetForm", Fields: [hit] }) });
      annots.push(keep);
      fields.push(keep);
    }
    if (kind === "hide") annots.push(ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: FAR_RECT, A: ctx.obj({ S: "Hide", T: hit }) })));
    if (kind === "open") doc.catalog.set(N("OpenAction"), ctx.obj({ S: "Hide", T: hit }));
    doc.getPage(0).node.set(N("Annots"), ctx.obj(annots));
    doc.catalog.set(N("AcroForm"), ctx.obj({ Fields: fields }));
  });
}

for (const kind of ["reset", "hide", "open"] as const) {
  test(`D12 수정: 남은 동작(${kind})이 지운 위젯을 가리키면 그 대상을 빼서 위젯의 모양 글·값이 결과에 없다`, async () => {
    const bytes = await actionDoc(kind);
    assert.equal(await appearsAnywhere(bytes, "AP-WSECRET"), true);
    const t = await redactSession(bytes);
    const r = built(await t.build(withArea(t.state, "a:0", AREA_A)));
    const out = new Uint8Array(r.bytes);
    assert.equal(await appearsAnywhere(out, "AP-WSECRET"), false);
    assert.equal(await appearsAnywhere(out, "V-WSECRET"), false);
    assert.ok(r.notices.includes("actions-removed"), r.notices.join());
  });
}

test("D12 수정: 가리기와 무관한 동작 대상(남은 칸, 원래부터 없던 이름, 어느 쪽에도 없는 위젯)은 그대로", async () => {
  const bytes = await redactDoc([TEXT], (doc, ctx) => {
    const page = doc.getPage(0).ref;
    const hit = widget(ctx, page, [110, 596, 120, 618], "WSECRET");
    const keep = widget(ctx, page, FAR_RECT, "WKEEP");
    const orphan = widget(ctx, page, [10, 10, 20, 20], "ORPHAN");
    doc.getPage(0).node.set(N("Annots"), ctx.obj([hit, keep]));
    doc.catalog.set(N("AcroForm"), ctx.obj({ Fields: [hit, keep, orphan] }));
    doc.catalog.set(N("OpenAction"), ctx.obj({ S: "Hide", T: [hit, keep, orphan, PDFString.of("NO-SUCH-FIELD")] }));
  });
  const t = await redactSession(bytes);
  const out = bytesOf(await t.build(withArea(t.state, "a:0", AREA_A)));
  const pdf = await reopen(out);
  const targets = pdf.catalog.lookup(N("OpenAction"), PDFDict).lookup(N("T"), PDFArray).asArray().map((x) => {
    const v = pdf.context.lookup(x);
    return v instanceof PDFDict ? str(v, "T") : (v as PDFString).asString();
  });
  assert.deepEqual(targets, ["WKEEP", "ORPHAN", "NO-SUCH-FIELD"]);
  assert.equal(await appearsAnywhere(out, "AP-WSECRET"), false);
});

test("I13 수정: 손댄 MCID 의 조상 요소 대체 글도 빼고, 손대지 않은 형제 가지의 대체 글은 남는다", async () => {
  const far = "BT /F1 20 Tf 100 300 Td (XAB) Tj ET";
  const bytes = await redactDoc([`/Span <</MCID 0>> BDC ${TEXT} EMC /Span <</MCID 1>> BDC ${far} EMC`], (doc, ctx) => {
    const page = doc.getPage(0).ref;
    const root = ctx.nextRef();
    const p = ctx.nextRef();
    const span = ctx.register(ctx.obj({ Type: "StructElem", S: "Span", P: p, Pg: page, K: 0, Alt: PDFString.of("CHILD-ALT") }));
    ctx.assign(p, ctx.obj({ Type: "StructElem", S: "P", P: root, Pg: page, K: [span], ActualText: PDFString.of("ANC-ACTUAL") }));
    const q = ctx.nextRef();
    const span2 = ctx.register(ctx.obj({ Type: "StructElem", S: "Span", P: q, Pg: page, K: 1, Alt: PDFString.of("SIB-CHILD") }));
    ctx.assign(q, ctx.obj({ Type: "StructElem", S: "P", P: root, Pg: page, K: [span2], ActualText: PDFString.of("SIB-ACTUAL") }));
    const sect = ctx.register(ctx.obj({ Type: "StructElem", S: "Sect", P: root, K: [p, q], E: PDFString.of("TOP-E") }));
    ctx.assign(root, ctx.obj({ Type: "StructTreeRoot", K: [sect] }));
    doc.catalog.set(N("StructTreeRoot"), root);
    doc.catalog.set(N("MarkInfo"), ctx.obj({ Marked: true }));
  });
  const t = await redactSession(bytes);
  const out = bytesOf(await t.build(withArea(t.state, "a:0", AREA_A)));
  for (const s of ["CHILD-ALT", "ANC-ACTUAL", "TOP-E"]) assert.equal(await appearsAnywhere(out, s), false, `${s} 가 남았다`);
  for (const s of ["SIB-CHILD", "SIB-ACTUAL"]) assert.equal(await appearsAnywhere(out, s), true, `${s} 가 빠졌다`);
});

test("방어: 구조 트리 뿌리에서 OBJR 밖의 길로 지운 주석이 닿으면 구조 정보를 통째로 뺀다", async () => {
  const bytes = await redactDoc([TEXT], (doc, ctx) => {
    const page = doc.getPage(0).ref;
    const link = ctx.register(ctx.obj({ Type: "Annot", Subtype: "Link", Rect: HIT_RECT, Contents: PDFString.of("LINK-SECRET") }));
    doc.getPage(0).node.set(N("Annots"), ctx.obj([link]));
    addStructure(doc, ctx, () => [{ S: "P", Pg: page, K: [], Ref: [link] }]); // /Ref(ISO 32000-2) — OBJR 이 아닌 길
  });
  const t = await redactSession(bytes);
  const r = built(await t.build(withArea(t.state, "a:0", AREA_A)));
  const out = new Uint8Array(r.bytes);
  assert.equal(await appearsAnywhere(out, "LINK-SECRET"), false);
  const pdf = await reopen(out);
  assert.equal(pdf.catalog.get(N("StructTreeRoot")), undefined);
  assert.ok(r.notices.includes("tags-removed"), r.notices.join());
  assert.equal(r.detail.tagsRemovedWhole, true);
  assert.equal(r.detail.basePagesRemoved, false, "쪽을 지우지 않았다 — 화면이 가리기 까닭의 문구를 고른다(과제 9)");
});

/** 그림 Im0 을 그리는 200×200 쪽들 + 첫 쪽 그림을 가리키는 Figure 요소(OBJR) */
async function imageWithObjr(contents: readonly string[]): Promise<Uint8Array> {
  const doc = await buildSynthetic({ pages: contents.map((content) => ({ content, uses: ["Im0"] })), xobjects: { Im0: { kind: "image" } } });
  const ctx = doc.context;
  const page = doc.getPage(0);
  const im = page.node.Resources()!.lookup(N("XObject"), PDFDict).get(N("Im0")) as PDFRef;
  addStructure(doc, ctx, () => [
    { S: "Figure", Pg: page.ref, Alt: PDFString.of("FIG-ALT"), K: [ctx.obj({ Type: "OBJR", Obj: im })] },
    { S: "P", Pg: page.ref, K: [] },
  ]);
  return doc.save({ useObjectStreams: false });
}

test("D12: 지운 그림 XObject 를 가리키는 OBJR 을 빼서 그림 자료가 남지 않는다", async () => {
  const t = await redactSession(await imageWithObjr([DRAW]));
  const pdf = await reopen(bytesOf(await t.build(withArea(t.state, "a:0", [...IMG_AREA]))));
  assert.equal(countObjects(pdf, isImage), 0);
  const { elems, objrTargets } = structWalk(pdf);
  assert.deepEqual(objrTargets, []);
  assert.equal(elems.some((e) => str(e, "Alt") === "FIG-ALT"), false, "아이를 다 잃은 Figure 요소도 빠진다");
});

test("D12: 쪽 지우기와 함께여도 지운 그림의 OBJR 을 뺀다", async () => {
  const t = await redactSession(await imageWithObjr([DRAW, "0 g"]));
  const state = deletePages(withArea(t.state, "a:0", [...IMG_AREA]), ["a:1"]);
  const pdf = await reopen(bytesOf(await t.build(state)));
  assert.equal(countObjects(pdf, isImage), 0);
  assert.deepEqual(structWalk(pdf).objrTargets, []);
});

/** MCID 0(글자 A 를 담음)·1(멀리 있는 글)을 가진 쪽과 그 요소들. named 면 0 번을 /Properties 이름 속성으로 */
async function mcidDoc(named: boolean): Promise<Uint8Array> {
  const open0 = named ? "/P /MC0 BDC" : "/P <</MCID 0>> BDC";
  const far = "BT /F1 20 Tf 100 300 Td (XAB) Tj ET";
  return redactDoc([`${open0} ${TEXT} EMC /P <</MCID 1>> BDC ${far} EMC`], (doc, ctx) => {
    const page = doc.getPage(0);
    if (named) page.node.Resources()!.set(N("Properties"), ctx.obj({ MC0: { MCID: 0 } }));
    const alt = (tag: string) => ({ Alt: PDFString.of(`ALT-${tag}`), ActualText: PDFString.of(`AT-${tag}`), E: PDFString.of(`E-${tag}`) });
    addStructure(doc, ctx, () => [
      { S: "P", Pg: page.ref, K: named ? [ctx.obj({ Type: "MCR", MCID: 0, Pg: page.ref })] : 0, ...alt("HIT"), Lang: PDFString.of("ko") },
      { S: "P", Pg: page.ref, K: 1, ...alt("KEEP") },
    ]);
  });
}

for (const named of [false, true]) {
  test(`I13/D13′: 뺀 글자를 담은 MCID 의 StructElem 은 /Alt·/ActualText·/E 를 잃고 다른 요소는 그대로(${named ? "이름 속성·MCR" : "인라인·정수 MCID"})`, async () => {
    const bytes = await mcidDoc(named);
    const t = await redactSession(bytes);
    const out = bytesOf(await t.build(withArea(t.state, "a:0", AREA_A)));
    for (const s of ["ALT-HIT", "AT-HIT", "E-HIT"]) assert.equal(await appearsAnywhere(out, s), false, `${s} 가 남았다`);
    const { elems } = structWalk(await reopen(out));
    assert.equal(elems.length, 2);
    assert.equal(str(elems[0]!, "Lang"), "ko", "다른 열쇠는 그대로");
    assert.deepEqual([str(elems[1]!, "Alt"), str(elems[1]!, "ActualText"), str(elems[1]!, "E")], ["ALT-KEEP", "AT-KEEP", "E-KEEP"]);
  });
}

test("I13/D13′: 적용 영역이 MCID 밖 글자만 지우면 요소의 대체 글은 그대로", async () => {
  const bytes = await redactDoc([`/P <</MCID 0>> BDC BT /F1 20 Tf 100 300 Td (XAB) Tj ET EMC ${TEXT}`], (doc, ctx) => {
    addStructure(doc, ctx, () => [{ S: "P", Pg: doc.getPage(0).ref, K: 0, Alt: PDFString.of("ALT-STAY") }]);
  });
  const t = await redactSession(bytes);
  const out = bytesOf(await t.build(withArea(t.state, "a:0", AREA_A)));
  assert.equal(await appearsAnywhere(out, "ALT-STAY"), true);
});

test("6b Minor 3: 두 쪽이 나눠 쓰는 /Resources 에서 두 쪽 모두 그림을 그리면 다른 쪽은 그대로 그리고 남은 그림 객체 1", async () => {
  const doc = await buildSynthetic({ pages: [{ content: DRAW, uses: ["Im0"] }, { content: DRAW, uses: ["Im0"] }], xobjects: { Im0: { kind: "image" } }, sharedResources: true });
  const t = await redactSession(await doc.save({ useObjectStreams: false }));
  const r = built(await t.build(withArea(t.state, "a:0", [...IMG_AREA])));
  const out = new Uint8Array(r.bytes);
  const pdf = await reopen(out);
  assert.equal(countObjects(pdf, isImage), 1);
  assert.equal(resourceNames(pdf, 0, "XObject").includes("Im0"), false);
  assert.equal(resourceNames(pdf, 1, "XObject").includes("Im0"), true);
  assert.deepEqual((await drawsIn(out, 1)).map((d) => d.name), ["Im0"]);
  assert.equal(r.detail.redactions?.imageObjectsKept, 1);
  assert.equal(r.detail.redactions?.imagesKept, 0, "영역별 셈(이 쪽에 같은 이름 그리기가 남은 수)은 0");
});
