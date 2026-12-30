// 5단계 B3 최종 고침(T17 M9 잔여): 쪽·그림·폼 XMP 는 값으로 모으지 않고 스트림 해시로 본다 — 저장 전 문서의 /Metadata 스트림 가운데 꼬리표를 걷은
// 글에 말이 걸린 것은, 지우기를 켠 저장의 XMP 꼴 스트림(/Type /Metadata·/Subtype /XML) 푼 바이트 해시들에 없어야 한다(엔진은 걸린 스트림을 통째로 뺀다 — D16)
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName } from "@cantoo/pdf-lib";
import { xmpStreamRows } from "./redact-b3-xmp-hash.mjs";

const XMP = (v) => `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description dc:title="${v}"/></rdf:RDF></x:xmpmeta>`;

async function docWith(values) {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  values.forEach((v, i) => {
    const s = doc.context.register(doc.context.stream(XMP(v), { Type: "Metadata", Subtype: "XML" }));
    if (i === 0) page.node.set(PDFName.of("Metadata"), s);
    else doc.catalog.set(PDFName.of(`Alias${i}`), doc.context.obj({ Metadata: s }));
  });
  return doc.save({ useObjectStreams: false });
}

test("xmpStreamRows: 말이 걸린 XMP 스트림만 행으로, 저장에 같은 스트림이 남으면 after", async () => {
  const pre = await docWith(["KIM 7731 page", "plain only"]);
  const kept = await xmpStreamRows(pre, pre, null, ["kim7731", "kim", "7731"]);
  assert.equal(kept.length, 1, "말이 걸린 스트림은 하나");
  assert.deepEqual([kept[0].source, kept[0].before, kept[0].after], ["xmp", true, true]);
  assert.match(kept[0].id, /^xmp-stream:[0-9a-f]{12}$/);
  const gone = await xmpStreamRows(pre, await docWith(["plain only"]), null, ["kim7731", "kim", "7731"]);
  assert.deepEqual(gone.map((r) => r.after), [false]);
  assert.deepEqual(await xmpStreamRows(pre, pre, null, []), [], "말이 없으면 행 없음");
});
