// 과제 7: 바탕 문서의 양식 — 지운 쪽에만 있던 칸은 양식 목록에서도 빼고, 남은 칸은 그대로 동작한다(스펙 5.2).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFRef, PDFString } from "@cantoo/pdf-lib";
import { richDoc } from "./test-support/rich-pdf.ts";
import type { RichDoc } from "./test-support/rich-pdf.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { keepPages, load, name } from "./test-support/build7.ts";
import { acroForm, pagesDoc, pg, textWidget } from "./test-support/fix7-docs.ts";

let cache: RichDoc | undefined;
const rich = async (): Promise<RichDoc> => (cache ??= await richDoc());
const all = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const without = (...gone: number[]): number[] => all.filter((i) => !gone.includes(i));
const fieldNames = async (bytes: Uint8Array): Promise<string[]> => (await load(bytes)).getForm().getFields().map((f) => f.getName()).sort();

test("바탕 양식: 쪽0 삭제 → f3, f38 · f0 의 값·모양 글자가 결과에 없다", async () => {
  const r = await rich();
  const out = await keepPages(r.bytes, without(0));
  assert.deepEqual(await fieldNames(out.bytes), ["f3", "f38"]);
  assert.equal(await appearsAnywhere(out.bytes, "f0-value"), false);
  assert.equal(await appearsAnywhere(out.bytes, "AP-f0"), false);
});

test("바탕 양식: 쪽3 삭제 → f0, f38 이고 f38 위젯은 하나(쪽8) · f3 의 값·모양 글자 없음", async () => {
  const r = await rich();
  const out = await keepPages(r.bytes, without(3));
  const doc = await load(out.bytes);
  assert.deepEqual(await fieldNames(out.bytes), ["f0", "f38"]);
  const f38 = doc.getForm().getField("f38");
  assert.equal(f38.acroField.getWidgets().length, 1);
  const kids = f38.acroField.dict.lookup(name("Kids"), PDFArray);
  const widget = doc.context.lookup(kids.get(0), PDFDict);
  assert.equal(doc.context.lookup(widget.get(name("P"))), doc.getPages()[7]?.node);
  assert.equal(await appearsAnywhere(out.bytes, "f3-value"), false);
  assert.equal(await appearsAnywhere(out.bytes, "(AP-f3)"), false); // "AP-f3" 만 찾으면 남는 "AP-f38" 에 걸린다
});

test("바탕 양식: 쪽3·8 삭제 → f0 뿐, f38 값·모양 글자 없음", async () => {
  const r = await rich();
  const out = await keepPages(r.bytes, without(3, 8));
  assert.deepEqual(await fieldNames(out.bytes), ["f0"]);
  assert.equal(await appearsAnywhere(out.bytes, "f38-value"), false);
  assert.equal(await appearsAnywhere(out.bytes, "AP-f38"), false);
});

test("바탕 양식: /CO(계산 순서)에서 뺀 칸이 지워진다", async () => {
  const r = await rich();
  const src = await load(r.bytes);
  const form = src.context.lookup(src.catalog.get(name("AcroForm")), PDFDict);
  const fields = src.context.lookup(form.get(name("Fields")), PDFArray).asArray();
  form.set(name("CO"), src.context.obj(fields.slice(0, 2) as PDFRef[]));
  const out = await keepPages(await src.save({ useObjectStreams: false }), without(3));
  const doc = await load(out.bytes);
  const co = doc.context.lookup(doc.context.lookup(doc.catalog.get(name("AcroForm")), PDFDict).get(name("CO")), PDFArray);
  assert.equal(co.size(), 1);
});

test("바탕 양식: 순서만 바꿈 → 셋 다 남고 f0 에 값을 넣어 저장하면 다시 읽힌다", async () => {
  const r = await rich();
  const out = await keepPages(r.bytes, [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
  assert.deepEqual(await fieldNames(out.bytes), ["f0", "f3", "f38"]);
  const doc = await load(out.bytes);
  doc.getForm().getTextField("f0").setText("new-value");
  const again = await load(await doc.save());
  assert.equal(again.getForm().getTextField("f0").getText(), "new-value");
  assert.ok(again.getForm().getTextField("f3").acroField.dict.get(name("V")) instanceof PDFString);
});

// 고침 1(검토 I4): /Fields 에 같은 칸이 두 번 있거나, 칸이 두 부모(부모의 /Kids 와 /Fields 최상위)에 걸려도 한 번만 세고 저장한다
for (const variant of ["dup", "twoParents"] as const) {
  test(`바탕 양식: /Fields ${variant} → 쪽1 삭제가 저장되고, 지운 쪽 칸 값이 없다`, async () => {
    const bytes = await pagesDoc(2, (p) => {
      const w0 = textWidget(p, pg(p, 0), "a", { V: PDFString.of("A-KEEP") });
      const w1 = textWidget(p, pg(p, 1), "b", { V: PDFString.of("B-GONE-SECRET") });
      if (variant === "dup") {
        acroForm(p, [w0, w1, w0, w1]);
        return;
      }
      const parent = p.ctx.register(p.ctx.obj({ T: PDFString.of("grp"), Kids: [w0, w1] }));
      for (const w of [w0, w1]) p.ctx.lookup(w, PDFDict).set(name("Parent"), parent);
      acroForm(p, [parent, w0, w1]);
    });
    const out = await keepPages(bytes, [0]);
    assert.equal(await appearsAnywhere(out.bytes, "B-GONE-SECRET"), false);
    assert.equal(await appearsAnywhere(out.bytes, "A-KEEP"), true);
    const doc = await load(out.bytes);
    const fields = doc.context.lookup(doc.context.lookup(doc.catalog.get(name("AcroForm")), PDFDict).get(name("Fields")), PDFArray);
    assert.equal(fields.size(), 2); // dup: [w0 w0], twoParents: [grp w0]
  });
}
