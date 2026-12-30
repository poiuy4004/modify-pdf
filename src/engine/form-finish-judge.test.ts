// 5단계 C 과제 10 고침 M4: 지우기 뒤 판정(judgeFilled) — 칸 사전과 위젯이 나뉜 한글 글 칸의 /DA 되돌림.
// 파이프라인에서는 fillTextLike 가 칸 사전 /DA 를 이미 되돌리므로 칸 /DA 되돌림은 이 단위 시험에서만 보인다(칸 /DA 를 바뀐 채로 두고 판정의 약속을 본다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFString, type PDFObject, type PDFRef } from "@cantoo/pdf-lib";
import { NO_FILL, type FilledField, type FormFillReport } from "./form-fill.ts";
import { judgeFilled } from "./form-finish-judge.ts";
import { N } from "./pdf-name.ts";
import { formDoc } from "./test-support/form-docs.ts";

const OURS = "/NotoSansKR-Fill 10 Tf 0 g", ORIGINAL = "/KR 10 Tf 0 g";

/** 쪽 1 에 칸 사전(부모, /DA ORIGINAL)과 위젯(아이, /DA 없음)이 나뉜 글 칸을 더하고, 채운 뒤의 꼴(둘 다 우리 /DA, 위젯에 우리 /AP)로 둔다 */
async function splitField() {
  const pdf = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  const c = pdf.context, page = pdf.getPage(0).node;
  const ap = c.register(c.stream("BT ET", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 50, 10] }));
  const parentRef = c.nextRef();
  const widget = c.obj({ Type: "Annot", Subtype: "Widget", Rect: [120, 20, 170, 30], Parent: parentRef, P: page, AP: { N: ap }, DA: PDFString.of(OURS) });
  const widgetRef = c.register(widget);
  const parent = c.obj({ FT: "Tx", T: PDFString.of("kosplit"), DA: PDFString.of(OURS), Kids: [widgetRef] });
  c.assign(parentRef, parent);
  page.lookup(N("Annots"), PDFArray).push(widgetRef);
  const originalDa = new Map<PDFDict, PDFObject | undefined>([[parent, PDFString.of(ORIGINAL)], [widget, undefined]]);
  const field: FilledField = { name: "kosplit", dict: parent, outcome: "substitute", widgets: [widget], originalDa, apRefs: new Map<PDFDict, PDFRef>([[widget, ap]]) };
  const fill: FormFillReport = { ...NO_FILL, substitute: 1, fields: [field] };
  return { pdf, page, parent, widget, widgetRef, fill };
}

const da = (d: PDFDict): string | undefined => (d.get(N("DA")) as PDFString | undefined)?.decodeText();

test("B1 꼴(위젯이 결과 쪽에 없음): 채운 셈에서 빼고 scrubbed 가 아니며, 칸 사전 /DA 를 원래 값으로 되돌린다", async () => {
  const { pdf, page, parent, widgetRef, fill } = await splitField();
  const annots = page.lookup(N("Annots"), PDFArray);
  page.set(N("Annots"), pdf.context.obj(annots.asArray().filter((r) => r !== widgetRef)));
  assert.deepEqual(judgeFilled(pdf, fill, pdf.getPages().map((p) => p.ref)), { scrubbed: 0, subtracted: { filled: 0, substitute: 1 } });
  assert.equal(da(parent), ORIGINAL);
});

test("B3 꼴(/V·/AP 지움): scrubbed 로 세고, 위젯 /DA(없던 열쇠 — 지움)와 칸 사전 /DA 를 되돌린다", async () => {
  const { pdf, parent, widget, fill } = await splitField();
  widget.delete(N("AP"));
  assert.deepEqual(judgeFilled(pdf, fill, pdf.getPages().map((p) => p.ref)), { scrubbed: 1, subtracted: { filled: 0, substitute: 1 } });
  assert.equal(da(widget), undefined);
  assert.equal(da(parent), ORIGINAL);
});

test("우리 모양이 남은 위젯: 셈도 되돌림도 없다", async () => {
  const { pdf, parent, widget, fill } = await splitField();
  parent.set(N("V"), PDFString.of("x"));
  assert.deepEqual(judgeFilled(pdf, fill, pdf.getPages().map((p) => p.ref)), { scrubbed: 0, subtracted: { filled: 0, substitute: 0 } });
  assert.equal(da(widget), OURS);
  assert.equal(da(parent), OURS);
});
