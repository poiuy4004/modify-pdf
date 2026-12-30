// 과제 7 고침 1: 검토 Minor — 거짓 실패(/Names /AP·/MK /I), 이름 트리 /Limits 없음, 살아남은 변이 M2(/Count 부호)·M18(/Popup 끊기).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { annotsOf, keepPages, load, name, outlineItems } from "./test-support/build7.ts";
import { S, acroForm, addAnnots, link, pagesDoc, pg } from "./test-support/fix7-docs.ts";
import type { Parts } from "./test-support/fix7-docs.ts";

/** 쪽1(지울 쪽)의 도장 주석과 그 모양 스트림 */
function stamp(p: Parts, text: string): { annot: ReturnType<Parts["ctx"]["register"]>; ap: ReturnType<Parts["ctx"]["register"]> } {
  const ap = p.ctx.register(p.ctx.stream(`BT /F1 10 Tf 2 5 Td (${text}) Tj ET`, { Type: "XObject", Subtype: "Form", BBox: [0, 0, 100, 20], Resources: { Font: { F1: p.font } } }));
  const annot = p.ctx.register(p.ctx.obj({ Type: "Annot", Subtype: "Stamp", Rect: [10, 10, 110, 30], Name: "Approved", AP: { N: ap } }));
  addAnnots(p.ctx, pg(p, 1), [annot]);
  return { annot, ap };
}

test("/Names /AP 가 지운 쪽 도장 모양을 가리켜도 저장되고 그 모양 글자는 없다(이름은 빠진다)", async () => {
  const bytes = await pagesDoc(2, (p) => {
    const { ap } = stamp(p, "STAMP-DEL-SECRET");
    p.doc.catalog.set(PDFName.of("Names"), p.ctx.obj({ AP: p.ctx.obj({ Names: [S("Approved"), ap] }) }));
  });
  const out = await keepPages(bytes, [0]);
  assert.equal(await appearsAnywhere(out.bytes, "STAMP-DEL-SECRET"), false);
  const doc = await load(out.bytes);
  assert.equal(doc.context.lookup(doc.catalog.get(name("Names")), PDFDict).get(name("AP")), undefined);
});

test("남긴 쪽 위젯의 /MK /I 아이콘이 지운 쪽 주석 모양과 같은 스트림이어도 저장된다(아이콘은 남는다)", async () => {
  const bytes = await pagesDoc(2, (p) => {
    const { ap } = stamp(p, "ICON-SHARED");
    const btn = p.ctx.register(p.ctx.stream("0 0 10 10 re S", { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10] }));
    const w = p.ctx.register(p.ctx.obj({ Type: "Annot", Subtype: "Widget", FT: "Btn", Ff: 65536, T: S("b"), Rect: [10, 10, 20, 20], MK: { I: ap }, AP: { N: btn } }));
    addAnnots(p.ctx, pg(p, 0), [w]);
    acroForm(p, [w]);
  });
  const out = await keepPages(bytes, [0]);
  assert.equal(await appearsAnywhere(out.bytes, "ICON-SHARED"), true);
});

test("이름 트리 잎에 /Limits 가 없어도(규격 위반) 지울 이름만 빼고 나머지는 남는다", async () => {
  const bytes = await pagesDoc(3, (p) => {
    const leaf = p.ctx.register(p.ctx.obj({ Names: [S("a-keep0"), [pg(p, 0), "Fit"], S("b-del1"), [pg(p, 1), "Fit"], S("c-keep2"), [pg(p, 2), "Fit"]] }));
    p.doc.catalog.set(PDFName.of("Names"), p.ctx.obj({ Dests: p.ctx.obj({ Kids: [leaf] }) }));
    link(p, pg(p, 0), { Dest: S("c-keep2") });
  });
  const doc = await load((await keepPages(bytes, [0, 2])).bytes);
  const root = doc.context.lookup(doc.context.lookup(doc.catalog.get(name("Names")), PDFDict).get(name("Dests")), PDFDict);
  const leaf = doc.context.lookup(doc.context.lookup(root.get(name("Kids")), PDFArray).get(0), PDFDict);
  const keys = doc.context.lookup(leaf.get(name("Names")), PDFArray).asArray().filter((_, i) => i % 2 === 0).map((k) => (k as ReturnType<typeof S>).decodeText());
  assert.deepEqual(keys, ["a-keep0", "c-keep2"]);
});

test("책갈피: 닫힌 부모(/Count 음수) 아래 항목을 지워도 부모는 닫힌 채 남은 자식 수로(변이 M2)", async () => {
  const bytes = await pagesDoc(3, (p) => {
    const outlines = p.ctx.nextRef(), parent = p.ctx.nextRef(), k1 = p.ctx.nextRef(), k2 = p.ctx.nextRef();
    p.ctx.assign(k1, p.ctx.obj({ Title: S("k1"), Parent: parent, Next: k2, Dest: [pg(p, 1), "Fit"] }));
    p.ctx.assign(k2, p.ctx.obj({ Title: S("k2"), Parent: parent, Prev: k1, Dest: [pg(p, 2), "Fit"] }));
    p.ctx.assign(parent, p.ctx.obj({ Title: S("parent"), Parent: outlines, First: k1, Last: k2, Count: -2, Dest: [pg(p, 0), "Fit"] }));
    p.ctx.assign(outlines, p.ctx.obj({ Type: "Outlines", First: parent, Last: parent, Count: 1 }));
    p.doc.catalog.set(PDFName.of("Outlines"), outlines);
  });
  const doc = await load((await keepPages(bytes, [0, 2])).bytes);
  const [parent] = outlineItems(doc);
  assert.equal((parent?.get(name("Count")) as PDFNumber).asNumber(), -1);
});

test("주석: 남긴 쪽 주석의 /Popup 이 지운 쪽 팝업(그 /Parent 는 지운 쪽 메모)을 가리키면 끊는다 — 메모 내용이 없다(변이 M18)", async () => {
  const bytes = await pagesDoc(2, (p) => {
    const memo = p.ctx.register(p.ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 20, 20], Contents: S("MEMO-VIA-POPUP-SECRET") }));
    const popup = p.ctx.register(p.ctx.obj({ Type: "Annot", Subtype: "Popup", Rect: [0, 0, 80, 40], Parent: memo }));
    addAnnots(p.ctx, pg(p, 1), [memo, popup]);
    const keptNote = p.ctx.register(p.ctx.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 20, 20], Contents: S("kept"), Popup: popup }));
    addAnnots(p.ctx, pg(p, 0), [keptNote]);
  });
  const out = await keepPages(bytes, [0]);
  assert.equal(await appearsAnywhere(out.bytes, "MEMO-VIA-POPUP-SECRET"), false);
  const doc = await load(out.bytes);
  assert.equal(annotsOf(doc, 0)[0]?.get(name("Popup")), undefined);
});
