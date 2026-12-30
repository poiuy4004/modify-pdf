// 5단계 C 최종 고침 E3·E4·E8: /DA 사전 주입, 옛 서식 글(/RV), 선택 없는 고르기 칸의 /V.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { parseDa } from "./form-da.ts";
import { walkFields } from "./form-walk.ts";
import { N } from "./pdf-name.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { pdfjsFieldObjects } from "./test-support/form-pdfjs.ts";
import { firstWidget, rawDa, rawV } from "./test-support/form-read-out.ts";
import { saveFilled } from "./test-support/form-session.ts";

const SAVE = { useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false } as const;

/** formDoc 를 열어 고친 뒤 저장한 바이트 */
async function edited(edit: (pdf: PDFDocument) => void): Promise<Uint8Array> {
  const pdf = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  edit(pdf);
  return pdf.save(SAVE);
}
const leafOf = (pdf: PDFDocument, name: string) =>
  walkFields(pdf.context, pdf.context.lookup(pdf.catalog.get(N("AcroForm")), PDFDict)).fields.find((f) => f.name === name)!;

test("E3: 이스케이프한 괄호가 든 /DA 를 고쳐 써도 위젯 사전에 열쇠가 끼어들지 않고 /DA 글이 그대로다", async () => {
  // 합법적인 문자열: 균형이 맞지 않는 괄호를 이스케이프로 품는다(풀면 ") /AA << … >> /TU (")
  const raw = "/Helv 9 Tf 0 g \\) /AA << /K << /S /JavaScript /JS \\(app.alert\\(1\\)\\) >> >> /TU \\(";
  const doc = await edited((pdf) => leafOf(pdf, FIELD.helv).widgets[0]!.dict.set(N("DA"), PDFString.of(raw)));
  const out = await saveFilled(doc, { [FIELD.helv]: { kind: "text", text: "abc" } });
  assert.equal(out.detail.forms!.filled, 1);
  const w = firstWidget(out.reloaded.pdf, FIELD.helv);
  assert.equal(w.has(PDFName.of("AA")), false);
  assert.equal(w.has(PDFName.of("TU")), false);
  const da = rawDa(out.reloaded, FIELD.helv);
  assert.ok(da.endsWith(" 9 Tf 0 g ) /AA << /K << /S /JavaScript /JS (app.alert(1)) >> >> /TU ("), da);
  assert.equal(parseDa(da).size, 9);
});

test("E4: 글 칸을 쓰면 끝 칸의 /RV(옛 서식 글)를 지운다. /DV 와 부모 /V 는 그대로 둔다", async () => {
  const doc = await edited((pdf) => {
    const helv = leafOf(pdf, FIELD.helv).dict;
    helv.set(N("V"), PDFString.of("OLD-A")); helv.set(N("RV"), PDFString.of("<body><p>OLD-A</p></body>")); helv.set(N("DV"), PDFString.of("OLD-D"));
    leafOf(pdf, FIELD.single).chain[0]!.set(N("V"), PDFString.of("OLD-P"));
  });
  const out = await saveFilled(doc, { [FIELD.helv]: { kind: "text", text: "new" }, [FIELD.single]: { kind: "text", text: "x" } });
  const helv = leafOf(out.reloaded.pdf, FIELD.helv);
  assert.equal(helv.dict.has(N("RV")), false);
  assert.equal(rawV(out.reloaded, FIELD.helv), "new");
  assert.equal((helv.dict.get(N("DV")) as PDFString).decodeText(), "OLD-D");
  assert.equal((leafOf(out.reloaded.pdf, FIELD.single).chain[0]!.get(N("V")) as PDFString).decodeText(), "OLD-P");
});

/** 콤보에 BUS 를 넣은 문서(edit 로 /DV·부모를 더함)에서 선택을 모두 지우고 저장한 뒤, 끝 칸 /V 와 pdf.js 가 읽은 값 */
async function cleared(name: string, edit: (pdf: PDFDocument, leaf: PDFDict) => void = () => {}) {
  const doc = await edited((pdf) => {
    const leaf = leafOf(pdf, FIELD.combo).dict;
    leaf.set(N("V"), PDFString.of("BUS"));
    edit(pdf, leaf);
  });
  const out = await saveFilled(doc, { [name]: { kind: "choice", values: [] } });
  assert.equal(out.detail.forms!.filled + out.detail.forms!.substitute, 1);
  assert.equal(out.detail.forms!.scrubbed, 0); // 값 없는 채움을 [찾은 것 지우기]로 지운 것으로 세지 않는다
  const v = leafOf(out.reloaded.pdf, name).dict.get(N("V"));
  const widgets = ((await pdfjsFieldObjects(out.reloaded)).get(name) ?? []).filter((o) => "value" in o); // 첫 항목은 값 없는 부모 {} 일 수 있다
  assert.ok(widgets.length > 0);
  return { v: v === undefined ? "없음" : v instanceof PDFArray ? `[${v.size()}]` : String(v), values: widgets.map((o) => o.value) };
}

// pdf.js: 고르기 칸의 fieldValue 가 비면 value null(설치본 ChoiceWidgetAnnotation.getFieldObject), /V 가 없으면 /DV 를 값으로 쓴다(_decodeFormValue 뒤 defaultFieldValue)
test("E8·R1: /DV·조상 /V 가 둘 다 없으면 선택을 지운 칸의 /V·/I 열쇠를 지운다 — pdf.js 는 고른 것 없음으로 읽는다", async () => {
  assert.deepEqual(await cleared(FIELD.combo), { v: "없음", values: [null] });
});

test("E8·R1: 끝 칸에 /DV 가 있으면 /V []를 둔다 — /V 를 지우면 pdf.js 가 /DV 를 값으로 읽어 다시 그린다", async () => {
  assert.deepEqual(await cleared(FIELD.combo, (_, leaf) => leaf.set(N("DV"), PDFString.of("BUS"))), { v: "[0]", values: [null] });
});

test("E8·R1: 조상이 /V 를 가지면 /V []를 둔다 — 지운 끝 칸이 부모 값을 물려받지 않는다", async () => {
  const name = `grp.${FIELD.combo}`;
  assert.deepEqual(await cleared(name, (pdf, leaf) => {
    const c = pdf.context, fields = c.lookup(c.lookup(pdf.catalog.get(N("AcroForm")), PDFDict).get(N("Fields")), PDFArray);
    const at = fields.asArray().findIndex((r) => c.lookup(r) === leaf);
    const leafRef = fields.get(at);
    const parentRef = c.register(c.obj({ T: PDFString.of("grp"), FT: "Ch", V: PDFString.of("SEL"), Kids: [leafRef] }));
    leaf.set(N("Parent"), parentRef);
    fields.set(at, parentRef);
  }), { v: "[0]", values: [null] });
});
