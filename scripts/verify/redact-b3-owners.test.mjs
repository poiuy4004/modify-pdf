// 5단계 B3 과제 17 고침 1 I3·고침 2 N7: r2 주인 닫힘 — 딸린 객체(/AP·/RC 등)는 따라가고, 구조 요소의 /K(아래 요소)·/Obj(OBJR 이 가리키는 주석)·/SE 와
// 위·옆으로 가는 열쇠는 따라가지 않는다(구조 요소 주인의 닫힘이 연결 주석·하위 구조 전체로 퍼지지 않게).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { elsewhereByKind, holderKinds } from "./redact-b3-holders.mjs";
import { ownerClosure } from "./redact-b3-owners.mjs";

test("주인 닫힘: 위젯 /AP 스트림은 들고, 구조 요소의 /K 아래 요소·OBJR /Obj 주석·/SE·/P 는 들지 않는다", async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  const c = doc.context;
  const ap = c.register(c.stream("BT ET"));
  const widget = c.register(c.obj({ Type: "Annot", Subtype: "Widget", AP: { N: ap } }));
  const kid = c.register(c.obj({ Type: "StructElem", S: "Span", Alt: "x" }));
  const objr = c.obj({ Type: "OBJR", Obj: widget });
  const span = c.register(c.obj({ Type: "StructElem", S: "P" }));
  const elem = c.register(c.obj({ Type: "StructElem", S: "Figure", Alt: "y", K: [kid, objr], SE: span, P: span }));
  const got = ownerClosure(c, [widget]);
  assert.ok(got.has(ap.toString()), "위젯의 모양 스트림");
  const s = ownerClosure(c, [elem]);
  assert.deepEqual([...s], [elem.toString()], "구조 요소 주인은 그 요소만");
});

test("elsewhere 보유 객체 종류(고침 2 N7): 쪽 내용·폼 XObject 는 content, 구조 요소는 struct, 나머지는 other 로 센다", async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  const c = doc.context;
  const content = c.register(c.flateStream("BT (zqxw-in-page) Tj ET"));
  page.node.set(PDFName.of("Contents"), content);
  const elem = c.register(c.obj({ Type: "StructElem", S: "P", ActualText: PDFString.of("zqxw-in-struct") }));
  const misc = c.register(c.obj({ Note: PDFString.of("zqxw-in-misc") }));
  doc.catalog.set(PDFName.of("Misc"), misc);
  doc.catalog.set(PDFName.of("StructTreeRoot"), c.obj({ Type: "StructTreeRoot", K: elem }));
  const kinds = holderKinds(doc);
  assert.equal(kinds.get(content.toString()), "content");
  assert.equal(kinds.get(elem.toString()), "struct");
  assert.equal(kinds.get(misc.toString()), undefined);
  const bytes = await doc.save({ useObjectStreams: false });
  const values = ["zqxw-in-page", "zqxw-in-struct", "zqxw-in-misc"].map((v) => ({ value: v, raw: Buffer.from(v, "latin1") }));
  assert.deepEqual(await elsewhereByKind(bytes, undefined, values, new Set(), kinds), [{ content: 1 }, { struct: 1 }, { other: 1 }]);
});
