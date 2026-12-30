import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import { FIELD, formDoc } from "./form-docs.ts";
import { acro, fieldsOf, load, named } from "./form-docs-read.ts";

test("formDoc: 7.1 의 칸이 모두 있고 상속 칸(person.name)은 부모 /T 를 잇는다", async () => {
  const doc = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  // 시험 전용으로만 getForm 을 쓴다(엔진은 쓰지 않는다 — D1)
  const names = doc.getForm().getFields().map((f) => f.getName()).sort();
  for (const n of Object.values(FIELD)) assert.ok(names.includes(n), n);
});

test("formDoc: 라디오 plan 은 /Opt 와 겹친 내보내기 값을, gender 는 RadiosInUnison 을 가진다", async () => {
  const doc = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  const plan = doc.getForm().getRadioGroup(FIELD.radioOpt).acroField.dict;
  const opt = doc.context.lookup(plan.get(PDFName.of("Opt")), PDFArray).asArray().map((o) => (o as PDFString).decodeText());
  assert.deepEqual(opt, ["basic", "basic", "pro"]);
  const gender = doc.getForm().getRadioGroup(FIELD.radio).acroField.dict;
  const ff = (doc.context.lookup(gender.get(PDFName.of("Ff"))) as PDFNumber).asNumber();
  assert.equal(ff & 33554432, 33554432);
});

// 저수준 확인: pdf-lib 의 getForm 이 걸러 주는 것(순환·고아·떠돌이)은 사전을 직접 읽는다
// 저수준 확인
test("formDoc: 기본은 쪽 2 개, 위젯은 쪽 /Annots 와 /P 를 가지고 아이는 /FT 를 부모에서 상속한다", async () => {
  const d = await load(await formDoc({}));
  assert.equal(d.getPageCount(), 2);
  const [person] = named(d, "person");
  const kid = d.context.lookup(d.context.lookup(person!.get(PDFName.of("Kids")), PDFArray).get(0), PDFDict);
  assert.equal(kid.get(PDFName.of("FT")), undefined);
  assert.equal(kid.get(PDFName.of("Parent")), person && d.context.getObjectRef(person));
  const helv = named(d, "helv")[0]!;
  assert.ok(helv.get(PDFName.of("AP")) && helv.get(PDFName.of("P")));
  assert.ok((d.getPage(1).node.Annots()?.size() ?? 0) > 0);
});

test("formDoc: cycle·orphan·duplicate 는 칸 트리에 그 꼴을 심는다", async () => {
  const cyc = await load(await formDoc({ cycle: true }));
  assert.ok(named(cyc, "person")[0]!.get(PDFName.of("Parent")));
  const orphan = await load(await formDoc({ orphan: true }));
  const kids = orphan.context.lookup(named(orphan, "person")[0]!.get(PDFName.of("Kids")), PDFArray);
  assert.equal(orphan.context.lookup(kids.get(0), PDFDict).get(PDFName.of("Parent")), undefined);
  assert.equal(named(await load(await formDoc({ duplicate: true })), "helv").length, 2);
});

test("formDoc: strayKid 는 gender 의 첫 아이를 쪽 /Annots 밖에 둔다", async () => {
  const d = await load(await formDoc({ strayKid: true }));
  const kids = d.context.lookup(named(d, "gender")[0]!.get(PDFName.of("Kids")), PDFArray);
  assert.equal(kids.size(), 4);
  const first = kids.get(0);
  const annots = d.getPage(1).node.Annots()!.asArray();
  assert.ok(!annots.some((r) => r === first || String(r) === String(first)));
  assert.ok(annots.some((r) => String(r) === String(kids.get(1))));
});

test("formDoc: XFA·동적 XFA·XFA 전용·서명·NeedAppearances·bare 틀", async () => {
  const x = await load(await formDoc({ xfa: true, needAppearances: true, signature: true, bareWidget: true }));
  assert.ok(acro(x).get(PDFName.of("XFA")));
  assert.equal(acro(x).get(PDFName.of("NeedAppearances")), PDFBool.True);
  assert.ok(named(x, "sig")[0]!.get(PDFName.of("AP")));
  assert.equal(named(x, "bare")[0]!.get(PDFName.of("AP")), undefined);
  assert.equal(x.catalog.get(PDFName.of("NeedsRendering")), undefined);
  const dyn = await load(await formDoc({ dynamicXfa: true }));
  assert.equal(dyn.catalog.get(PDFName.of("NeedsRendering")), PDFBool.True);
  const only = await load(await formDoc({ xfaOnly: true }));
  assert.equal(fieldsOf(only).length, 0);
  assert.ok(acro(only).get(PDFName.of("XFA")));
});

