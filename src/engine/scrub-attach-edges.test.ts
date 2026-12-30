// 5단계 B3 최종 고침(미뤄 둔 T13 R-1·R-2): 첨부 지우기를 켜면 트리가 없어도 /Collection 을 지우고(내용이 남지 않게 쓸기도 돈다),
// /F·/UF 없이 /EF 만 가진 명세는 빈 이름 /F 를 달아 이름 없는 명세로 남지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { savedFound } from "./test-support/scrub-docs-found.ts";
import { attachPathDoc, hasCollection } from "./test-support/scrub-docs-attach-paths.ts";

test("R-1: 트리 없이 /AF·링크로만 첨부한 문서의 /Collection 도 빠지고 그 글이 저장 바이트에 없다", async () => {
  const doc = await attachPathDoc("gotoR");
  doc.catalog.set(PDFName.of("Collection"), doc.context.obj({ Type: "Collection", D: PDFString.of("FOLIO-NAME-77"), View: "D" }));
  const out = await savedFound(doc, (s) => s, { attachments: true });
  assert.equal(hasCollection(await reopen(out.bytes)), false);
  assert.equal(await appearsAnywhere(out.bytes, "FOLIO-NAME-77"), false);
});

test("R-2: /EF 만 가진 명세는 /EF 를 뺀 뒤 빈 이름 /F 를 단다", async () => {
  const doc = await attachPathDoc("gotoR");
  const c = doc.context;
  const link = c.lookup(c.lookup(doc.getPage(0).node.get(PDFName.of("Annots")), PDFArray).get(0), PDFDict);
  c.lookup(c.lookup(link.get(PDFName.of("A")), PDFDict).get(PDFName.of("F")), PDFDict).delete(PDFName.of("F"));
  const after = await reopen((await savedFound(doc, (s) => s, { attachments: true })).bytes);
  const a = after.context;
  const link2 = a.lookup(a.lookup(after.getPage(0).node.get(PDFName.of("Annots")), PDFArray).get(0), PDFDict);
  const spec = a.lookup(a.lookup(link2.get(PDFName.of("A")), PDFDict).get(PDFName.of("F")), PDFDict);
  assert.deepEqual([spec.has(PDFName.of("EF")), spec.get(PDFName.of("F"))?.toString()], [false, "()"]);
});
