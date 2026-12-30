// 엔진 시험 전용(5단계 B3 과제 11): [찾은 것 지우기](계획 D18·D26) 시험의 문서와 저장 도우미. 제품 코드가 import 하지 않는다.
// 쪽은 remnantDoc 길(/Widths 를 준 내장 글꼴 F1 — GC23·B2-6, 쪽 글 "plain"). 심는 글은 PLANT, 채우는 글은 "memo"(말과 겹치지 않는다).
// widgetDoc(과제 7 도우미)은 넣지 않은 Helvetica 를 쓰고 쪽에 /Widths 글꼴이 없어 적용 영역 시험에 맞지 않으므로 같은 꼴(부모 칸 + 위젯 둘)을 여기서 짓는다.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import type { DocState } from "../../core/doc-state.ts";
import { NO_SCRUBS, type Scrubs } from "../../core/scrubs.ts";
import { built } from "./line-session.ts";
import { redactSession, withArea } from "./redact-docs.ts";
import { remnantDoc } from "./remnant-docs.ts";
import { applyScrubs, scrubCountsOf } from "../scrub-apply.ts";
import { PLANT, SCRUB_AREA, SCRUB_TERMS, scanFor } from "./scrub-docs.ts";

export const N = (s: string): PDFName => PDFName.of(s);
const str = (s: string): PDFString => PDFString.of(s);
const reg = (c: PDFContext, v: Record<string, unknown>): PDFRef => c.register(c.obj(v as never));

/** 걸린 값을 그리는 위젯 모양(쪽 글꼴 F1) */
export const look = (c: PDFContext, font: PDFObject | undefined, text: string): PDFRef =>
  c.register(c.stream(`BT /F1 10 Tf 2 5 Td (${text}) Tj ET`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 20], Resources: { Font: { F1: font } } }));

/** 판정 불가 구조 나무(요소 a·b 가 서로 아이 — build-structure 가 Uncertain 으로 본다). 있던 /K 에 더한다 */
export function addCycleStruct(doc: PDFDocument): void {
  const c = doc.context;
  let root = c.lookupMaybe(doc.catalog.get(N("StructTreeRoot")), PDFDict);
  if (root === undefined) {
    root = c.obj({ Type: "StructTreeRoot", K: [] });
    doc.catalog.set(N("StructTreeRoot"), c.register(root));
  }
  const rootRef = doc.catalog.get(N("StructTreeRoot")) as PDFRef;
  const a = reg(c, { Type: "StructElem", S: "P", P: rootRef, Pg: doc.getPage(0).ref });
  const b = reg(c, { Type: "StructElem", S: "Span", P: a, K: [a] });
  c.lookup(a, PDFDict).set(N("K"), c.obj([b]));
  const k = c.lookupMaybe(root.get(N("K")), PDFArray);
  if (k === undefined) root.set(N("K"), c.obj([a]));
  else k.push(a);
}

/**
 * 주석 문서: T1 Text(/Contents PLANT, /NM 앞서 이 앱으로 저장한 꼴 modifypdf-obj-1, 짝 Popup, 구조 OBJR 이 가리킴), T2 Text(/T 만 PLANT),
 * R Text(답글 — /IRT T1). 구조 나무는 요소 E(OBJR → T1)와 /ParentTree 0 → E
 */
export async function annotDoc(tweak?: (doc: PDFDocument) => void): Promise<PDFDocument> {
  const doc = await remnantDoc([["plain"]]);
  const c = doc.context;
  const page = doc.getPage(0).ref;
  const t1 = reg(c, { Type: "Annot", Subtype: "Text", Rect: [10, 10, 30, 30], P: page, Contents: str(PLANT), NM: str("modifypdf-obj-1"), StructParent: 0 });
  const pop = reg(c, { Type: "Annot", Subtype: "Popup", Rect: [40, 10, 140, 60], P: page, Parent: t1 });
  c.lookup(t1, PDFDict).set(N("Popup"), pop);
  const t2 = reg(c, { Type: "Annot", Subtype: "Text", Rect: [10, 40, 30, 60], P: page, Contents: str("memo"), T: str(PLANT) });
  const r = reg(c, { Type: "Annot", Subtype: "Text", Rect: [10, 70, 30, 90], P: page, Contents: str("memo"), IRT: t1, RT: "R" });
  doc.getPage(0).node.set(N("Annots"), c.obj([t1, pop, t2, r]));
  const root = c.nextRef();
  const e = reg(c, { Type: "StructElem", S: "Annot", P: root, Pg: page, K: { Type: "OBJR", Obj: t1, Pg: page } });
  c.assign(root, c.obj({ Type: "StructTreeRoot", K: [e], ParentTree: { Nums: [0, e] }, ParentTreeNextKey: 1 }));
  doc.catalog.set(N("StructTreeRoot"), root);
  doc.catalog.set(N("MarkInfo"), c.obj({ Marked: true }));
  tweak?.(doc);
  return PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
}

/**
 * 양식 문서: 부모 칸 P(/V·/DV PLANT, 위젯 둘 — 모양이 PLANT 를 그림), 고르기 칸 C(/Opt [a PLANT b], /V PLANT, /I [1]),
 * 칸 U(/TU 만 PLANT, /V memo), 단추 B(/A ResetForm /Fields [P]). xfa 면 /XFA 에 PLANT 를 품은 datasets
 */
export async function fieldDoc(opts: { xfa?: boolean; tweak?: (doc: PDFDocument) => void } = {}): Promise<PDFDocument> {
  const doc = await remnantDoc([["plain"]]);
  const c = doc.context;
  const page = doc.getPage(0).ref;
  const font = doc.getPage(0).node.Resources()!.lookup(N("Font"), PDFDict).get(N("F1"));
  const widget = (rect: number[], text: string, extra: Record<string, unknown> = {}): PDFRef =>
    reg(c, { Type: "Annot", Subtype: "Widget", Rect: rect, P: page, F: 4, AP: { N: look(c, font, text) }, ...extra });
  const w1 = widget([50, 100, 150, 120], PLANT), w2 = widget([50, 130, 150, 150], PLANT);
  const p = reg(c, { FT: "Tx", T: str("name"), V: str(PLANT), DV: str(PLANT), Kids: [w1, w2] });
  for (const w of [w1, w2]) c.lookup(w, PDFDict).set(N("Parent"), p);
  const ch = widget([50, 160, 150, 180], PLANT, { FT: "Ch", T: str("choice"), Opt: [str("a"), str(PLANT), str("b")], V: str(PLANT), I: [1] });
  const u = widget([50, 190, 150, 210], "memo", { FT: "Tx", T: str("tip"), TU: str(PLANT), V: str("memo") });
  const b = widget([50, 220, 150, 240], "memo", { FT: "Btn", Ff: 65536, T: str("reset"), A: { S: "ResetForm", Fields: [p] } });
  doc.getPage(0).node.set(N("Annots"), c.obj([w1, w2, ch, u, b]));
  const xfa = opts.xfa === true ? { XFA: c.register(c.stream(`<xfa:datasets><v>${PLANT}</v></xfa:datasets>`)) } : {};
  doc.catalog.set(N("AcroForm"), c.obj({ Fields: [p, ch, u, b], ...xfa }));
  opts.tweak?.(doc);
  return PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
}

/** 쪽 하나(plain) 문서에 build 로 객체를 단 뒤 저장·다시 연 것(검토 탐침의 꼴을 시험으로 옮길 때) */
export async function baseDoc(build: (doc: PDFDocument, c: PDFContext, page: PDFRef, font: PDFObject | undefined) => void): Promise<PDFDocument> {
  const doc = await remnantDoc([["plain"]]);
  build(doc, doc.context, doc.getPage(0).ref, doc.getPage(0).node.Resources()!.lookup(N("Font"), PDFDict).get(N("F1")));
  return PDFDocument.load(await doc.save({ useObjectStreams: false }), { updateMetadata: false });
}

/** 확인 창 셈(scrubCountsOf)과 저장 셈(applyScrubs done.found)과 limited */
export async function foundCountsOf(doc: PDFDocument) {
  const { pdf, kept, scan, ctx } = await scanFor(await doc.save({ useObjectStreams: false }));
  const want = scrubCountsOf(pdf, scan, "found");
  const out = applyScrubs(ctx, { ...NO_SCRUBS, terms: SCRUB_TERMS, found: true }, scan, kept);
  return { want, done: out.done.found!, limited: out.limited, scan };
}

/** 적용 영역(1쪽 첫 글자) + 지우기를 켠 상태 */
export const scrubbed = (state: DocState, s: Partial<Scrubs>): DocState =>
  ({ ...withArea(state, "a:0", SCRUB_AREA), scrubs: { ...NO_SCRUBS, terms: SCRUB_TERMS, ...s } });

/** 문서를 found 를 켜고(또는 more) 저장한 바이트와 알림 */
export async function savedFound(doc: PDFDocument, more: (s: DocState) => DocState = (s) => s, flags: Partial<Scrubs> = { found: true }) {
  const t = await redactSession(await doc.save({ useObjectStreams: false }));
  const r = built(await t.build(more(scrubbed(t.state, flags))));
  return { bytes: new Uint8Array(r.bytes), notices: r.notices, detail: r.detail };
}
