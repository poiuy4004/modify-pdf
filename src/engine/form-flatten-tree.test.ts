// 5단계 C 과제 11 — 9.1 C ⑥ 의 굳히기 가운데 딸린 것(구조 나무·동작·가린 칸)·칸 나무 한도·PDF/A(최종 고침 E9 에서 form-flatten.test.ts 를 나눔).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString, type PDFRef } from "@cantoo/pdf-lib";
import { saveFilled, fontToUnicodeText, utf16Needle } from "./test-support/form-session.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { annotRef, edited, widgetCount } from "./test-support/form-flatten-out.ts";

const N = (s: string) => PDFName.of(s);

test("굳힌 위젯을 가리키는 구조 나무 OBJR 이 남지 않는다 — 위젯 사전이 파일에 없다", async () => {
  const pdf = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  const c = pdf.context;
  const page = pdf.getPage(0);
  const first = (page.node.lookup(N("Annots"), PDFArray)).get(0) as PDFRef;
  const elem = c.register(c.obj({ Type: "StructElem", S: "Form", P: c.nextRef(), K: { Type: "OBJR", Obj: first, Pg: page.ref } }));
  pdf.catalog.set(N("StructTreeRoot"), c.obj({ Type: "StructTreeRoot", K: [elem] }));
  const bytes = await pdf.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false });
  const flat = await saveFilled(bytes, {}, { flatten: true });
  assert.equal(await widgetCount(flat.bytes), 0);
});

test("이월: 모든 칸이 굳거나 가려져 /AcroForm 이 떨어져도 가린 칸의 값·글꼴은 파일에 없다(회귀 고정)", async () => {
  const out = await saveFilled(await formDoc({}), {
    [FIELD.single]: { kind: "text", text: "홍길동" }, // 가린다
    [FIELD.multi]: { kind: "text", text: "서울" }, // 굳는다
    [FIELD.helv]: { kind: "text", text: "KIM-7731" }, // 굳는다
  }, { redactWidget: FIELD.single, flatten: true });
  assert.equal(await out.hasAcroForm(), false);
  assert.equal(await widgetCount(out.bytes), 0);
  const cmap = await fontToUnicodeText(out.bytes);
  for (const ch of "홍길동") assert.equal(cmap.includes(ch), false, ch);
  assert.ok(cmap.includes("서"), "양성 대조: 굳힌 칸의 글꼴은 쪽 내용이 쓴다");
  assert.equal(await appearsAnywhere(out.bytes, utf16Needle("홍길동")), false); // 과제 17 고침 I2: /V 의 UTF-16BE 글(양성 대조는 form-redact 시험)
});

test("굳힌 칸을 가리키는 남은 칸의 동작(/Hide /T)이 남지 않는다 — 굳힌 위젯 사전이 파일에 없다", async () => {
  const bytes = await edited(await formDoc({ signature: true }), (pdf) => {
    const target = annotRef(pdf, 0, (d) => d.lookup(N("T"), PDFString).decodeText() === FIELD.helv);
    const sig = pdf.context.lookup(annotRef(pdf, 1, (d) => d.get(N("FT")) === N("Sig")), PDFDict);
    sig.set(N("A"), pdf.context.obj({ S: "Hide", T: [target] }));
  });
  const flat = await saveFilled(bytes, {}, { flatten: true });
  assert.deepEqual(await flat.fieldKinds(), ["signature"]);
  assert.equal(await widgetCount(flat.bytes), 0);
});

test("M5: 칸 나무가 한도를 넘으면 굳히지 않고 알린다(stopped) — 칸·위젯이 그대로", async () => {
  const bytes = await edited(await formDoc({}), (pdf) => {
    const c = pdf.context;
    let node = c.register(c.obj({ T: "leaf", FT: "Tx" }));
    for (let i = 0; i < 40; i++) node = c.register(c.obj({ T: `n${i}`, Kids: [node] }));
    const acro = pdf.catalog.lookup(N("AcroForm"), PDFDict);
    acro.lookup(N("Fields"), PDFArray).push(node);
  });
  const flat = await saveFilled(bytes, {}, { flatten: true });
  assert.equal(flat.detail.forms?.flattenStopped, 1);
  assert.ok(flat.notices.includes("form-flattened"));
  assert.equal(await flat.hasAcroForm(), true);
  assert.ok(await widgetCount(flat.bytes) > 0);
});

test("M6: PDF/A 표시가 있는 양식 문서는 값 없이 굳혀도 pdfa-removed, 굳히지 않으면 원본 그대로", async () => {
  const xmp = '<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="1" pdfaid:conformance="B"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>';
  const bytes = await edited(await formDoc({}), (pdf) => {
    const c = pdf.context;
    pdf.catalog.set(N("Metadata"), c.register(c.stream(xmp, { Type: "Metadata", Subtype: "XML" })));
  });
  const flat = await saveFilled(bytes, {}, { flatten: true });
  assert.ok(flat.notices.includes("pdfa-removed"));
  assert.equal((await saveFilled(bytes, {})).identity, true);
});
