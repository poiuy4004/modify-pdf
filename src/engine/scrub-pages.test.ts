// 5단계 B3 과제 11: scrubPagesOf(계획 D25 ① — 개정 3 m9). found = 통째로 뺄 주석(/Contents·/RC)이 든 쪽 + 값을 지울 칸(/V·/DV·/Opt)의 위젯이 든 쪽,
// /T·/Subj·/TU 만 걸린 쪽은 화소가 바뀌지 않아 넣지 않는다. attachments = FileAttachment 주석이 든 쪽. 쪽은 kept[i] ↔ order[i] 의 PageId(D1).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFString } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { fullDocScan } from "./scrub-scan.ts";
import { scrubPagesOf } from "./scrub-pages.ts";
import { remnantDoc } from "./test-support/remnant-docs.ts";
import { addFileAnnot } from "./test-support/remnant-session.ts";
import { PLANT, SCRUB_TERMS } from "./test-support/scrub-docs.ts";
import { N } from "./test-support/scrub-docs-found.ts";

/** 1쪽 Text(/Contents PLANT), 2쪽 위젯(값 PLANT), 3쪽 FileAttachment, 4쪽 Text(/T 만 PLANT) */
async function fourPages() {
  const doc = await remnantDoc([["plain"], ["plain"], ["plain"], ["plain"]]);
  const c = doc.context;
  const put = (i: number, d: Record<string, unknown>) => {
    const ref = c.register(c.obj({ Type: "Annot", Rect: [10, 10, 30, 30], P: doc.getPage(i).ref, ...d } as never));
    doc.getPage(i).node.set(N("Annots"), c.obj([ref]));
    return ref;
  };
  put(0, { Subtype: "Text", Contents: PDFString.of(PLANT) });
  const w = put(1, { Subtype: "Widget", FT: "Tx", T: PDFString.of("f"), V: PDFString.of(PLANT) });
  doc.catalog.set(N("AcroForm"), c.obj({ Fields: [w] }));
  addFileAnnot(doc, 2);
  put(3, { Subtype: "Text", Contents: PDFString.of("memo"), T: PDFString.of(PLANT) });
  return doc;
}

test("found = [1쪽, 2쪽](4쪽 /T 만은 없음), attachments = [3쪽]", async () => {
  const doc = await fourPages();
  const kept = doc.getPages().map((p) => p.ref);
  const scan = await fullDocScan(doc, kept, buildTermIndex(SCRUB_TERMS), async () => {});
  assert.deepEqual(scrubPagesOf(doc, scan, kept, ["a:0", "a:1", "a:2", "a:3"]), { found: ["a:0", "a:1"], attachments: ["a:2"] });
});

test("차례를 바꾼 상태: kept 와 order 를 같이 뒤집어도 PageId 가 맞다", async () => {
  const doc = await fourPages();
  const kept = doc.getPages().map((p) => p.ref).reverse();
  const scan = await fullDocScan(doc, kept, buildTermIndex(SCRUB_TERMS), async () => {});
  const got = scrubPagesOf(doc, scan, kept, ["p3", "p2", "p1", "p0"]);
  assert.deepEqual({ found: [...got.found].sort(), attachments: got.attachments }, { found: ["p0", "p1"], attachments: ["p2"] });
});
