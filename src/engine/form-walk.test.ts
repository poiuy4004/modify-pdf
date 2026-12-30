import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { FORM_MAX_DEPTH, FORM_MAX_NODES } from "./build-forms.ts";
import { chainIntact, inherited, walkFields } from "./form-walk.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";

const acro = (d: PDFDocument) => d.context.lookup(d.catalog.get(PDFName.of("AcroForm")), PDFDict);

test("walkFields: 상속 칸 이름은 person.name, 라디오는 위젯 셋, complete", async () => {
  const d = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  const w = walkFields(d.context, acro(d));
  assert.equal(w.complete, true);
  const byName = new Map(w.fields.map((f) => [f.name, f]));
  assert.ok(byName.has(FIELD.single));
  assert.equal(byName.get(FIELD.radio)!.widgets.length, 3);
  assert.equal(byName.get(FIELD.single)!.chain.length, 2);
});

test("walkFields: /Parent·/Kids 순환은 멈추지 않고 방문 집합으로 끊는다", async () => {
  const d = await PDFDocument.load(await formDoc({ cycle: true }), { updateMetadata: false });
  const w = walkFields(d.context, acro(d));
  assert.ok(w.fields.length > 0);
});

// 저수준 사전으로 칸 트리를 짓는다(부모 없이 /Kids 만 — 걸음은 /Kids 만 따라간다)
async function lowDoc() {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const field = (t: string, kids?: PDFRef[]): [PDFRef, PDFDict] => {
    const dict = c.obj({ T: PDFString.of(t), FT: "Tx", ...(kids ? { Kids: kids } : {}) }) as PDFDict;
    return [c.register(dict), dict];
  };
  const widget = () => c.register(c.obj({ Type: "Annot", Subtype: "Widget", Rect: [0, 0, 1, 1] }));
  const root = (fields: PDFRef[]) => c.obj({ Fields: fields }) as PDFDict;
  return { c, field, widget, root };
}
const setKids = (c: PDFContext, d: PDFDict, kids: PDFRef[]) => d.set(PDFName.of("Kids"), c.obj(kids));

test("walkFields: /Kids 가 조상을 다시 가리키면 complete 거짓(I1)", async () => {
  const { c, field, root } = await lowDoc();
  const [ra, a] = field("A"), [rb, b] = field("B");
  setKids(c, a, [rb]); setKids(c, b, [ra]);
  assert.equal(walkFields(c, root([ra])).complete, false);
});

test("walkFields: 같은 칸이 /Fields 에 두 번 와도 정상 중복이라 complete 참", async () => {
  const { c, field, widget, root } = await lowDoc();
  const [ra] = field("A", [widget()]);
  const w = walkFields(c, root([ra, ra]));
  assert.equal(w.complete, true);
  assert.equal(w.fields.length, 1);
});

test("walkFields: 깊이 한도를 넘는 중첩은 complete 거짓", async () => {
  const { c, field, widget, root } = await lowDoc();
  let [r] = field("leaf", [widget()]);
  for (let i = 0; i < FORM_MAX_DEPTH; i++) [r] = field(`n${i}`, [r]);
  assert.equal(walkFields(c, root([r])).complete, false); // 깊이 33
  let [ok] = field("leaf", [widget()]);
  for (let i = 0; i < FORM_MAX_DEPTH - 2; i++) [ok] = field(`n${i}`, [ok]);
  assert.equal(walkFields(c, root([ok])).complete, true);
});

test("walkFields: 노드 한도를 넘으면 complete 거짓", async () => {
  const { c, field, root } = await lowDoc();
  const refs: PDFRef[] = [];
  for (let i = 0; i <= FORM_MAX_NODES; i++) refs.push(field("f")[0]);
  assert.equal(walkFields(c, root(refs)).complete, false);
});

test("walkFields: 칸 아이와 위젯 아이가 섞인 /Kids 는 complete 거짓(M1)", async () => {
  const { c, field, widget, root } = await lowDoc();
  const [rb] = field("B", [widget()]);
  const [ra] = field("A", [rb, widget()]);
  assert.equal(walkFields(c, root([ra])).complete, false);
});

test("walkFields: 칸 둘이 위젯 사전을 나눠 쓰면 뒤 칸이 잃으므로 complete 거짓(M1)", async () => {
  const { c, field, widget, root } = await lowDoc();
  const shared = widget();
  const [ra] = field("A", [shared]), [rb] = field("B", [shared]);
  assert.equal(walkFields(c, root([ra, rb])).complete, false);
});

test("chainIntact: 보통 칸 참, /Parent 순환·/Parent 없는 아이는 거짓(개정 1 C2)", async () => {
  for (const [spec, want] of [[{}, true], [{ cycle: true }, false], [{ orphan: true }, false]] as const) {
    const d = await PDFDocument.load(await formDoc(spec), { updateMetadata: false });
    const f = walkFields(d.context, acro(d)).fields.find((x) => x.name === FIELD.single);
    assert.equal(f !== undefined && chainIntact(d.context, f.chain), want, JSON.stringify(spec));
  }
});

test("walkFields: 시간 한도가 지나면 complete 거짓", async () => {
  const d = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  let t = 0;
  const w = walkFields(d.context, acro(d), { now: () => (t += 1000), at: 1, expired: false });
  assert.equal(w.complete, false);
});

test("inherited: 자기에게 없으면 부모의 /DA 를 읽는다", async () => {
  const d = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  const f = walkFields(d.context, acro(d)).fields.find((x) => x.name === FIELD.single)!;
  assert.equal(f.dict.get(PDFName.of("DA")), undefined);
  assert.equal((inherited(d.context, f.chain, "DA") as PDFString).decodeText(), "/Helv 0 Tf 0 g");
  assert.equal(inherited(d.context, f.chain, "FT")?.toString(), "/Tx");
  assert.equal(inherited(d.context, f.chain, "NoSuchKey"), undefined);
});
