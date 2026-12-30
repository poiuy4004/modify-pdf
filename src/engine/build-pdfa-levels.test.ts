// 엔진 재검토 r4 Minor 10: 편집 저장의 PDF/A 표시 제거를 모든 부(1~4)·적합 수준(A·B·U·E·F, PDF/A-4 의 수준 없음)에서.
// pdf-lib 판정(parsePDFAConformanceFromXmp)은 1B·2B·2U·3B·3U 만 PDF/A 로 보므로, 그 밖은 pdfaid:part 가 있는지로 직접 가린다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { rotatePages } from "../core/page-ops.ts";
import { buildDocument } from "./build.ts";
import { session } from "./test-support/build-check.ts";
import { readFixture } from "./test-support/fixtures.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { NOW } from "./test-support/build7.ts";

const xmp = (props: string, body = ""): string =>
  `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">` +
  `<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" ${props}>${body}</rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;

const CASES: Record<string, string> = {
  "1A 속성": xmp(`pdfaid:part="1" pdfaid:conformance="A"`),
  "2A 원소": xmp("", "<pdfaid:part>2</pdfaid:part><pdfaid:conformance>A</pdfaid:conformance>"),
  "3A 속성": xmp(`pdfaid:part="3" pdfaid:conformance="A"`),
  "4 수준 없음(rev)": xmp(`pdfaid:part="4" pdfaid:rev="2020"`),
  "4E 원소": xmp("", "<pdfaid:part>4</pdfaid:part><pdfaid:conformance>E</pdfaid:conformance><pdfaid:rev>2020</pdfaid:rev>"),
  "4F 속성": xmp(`pdfaid:part="4" pdfaid:conformance="F" pdfaid:rev="2020"`),
  "1U(pdf-lib 는 PDF/A 아님)": xmp(`pdfaid:part="1" pdfaid:conformance="U"`),
  "4 원소 + 자기 닫힌 amd": xmp("", "<pdfaid:part>4</pdfaid:part><pdfaid:amd/>"),
};

for (const [label, meta] of Object.entries(CASES)) {
  test(`PDF/A ${label}: 편집 저장이면 pdfaid 를 빼고 pdfa-removed`, async () => {
    const doc = await PDFDocument.load(readFixture("en-times.pdf"), { updateMetadata: false });
    doc.catalog.set(PDFName.of("Metadata"), doc.context.register(doc.context.stream(meta, { Type: "Metadata", Subtype: "XML" })));
    const { sources, state } = await session([["a", await doc.save()]]);
    const edited = await buildDocument(sources, rotatePages(state, ["a:0"], 90), { now: NOW });
    assert.ok(edited.notices.includes("pdfa-removed"));
    for (const k of ["pdfaid:part", "pdfaid:conformance", "pdfaid:rev", "pdfaid:amd"]) assert.equal(await appearsAnywhere(edited.bytes, k), false, k);
  });
}

// 최종 검토 m1(엔진 재검토 r5 Minor 4 를 바꿈): UTF-8 로 엄격히 읽히지 않는 XMP(규격상 잘못된 꼴 — latin1 é 등)는 바이트 하나를 글자 하나로 읽어
// 같은 방법으로 pdfaid 를 빼고 같은 방식으로 되돌려 쓴다 — pdfaid 밖의 바이트(0xE9 등)는 그대로 남는다. 열기 암호 문서도 저장된다.
// UTF-16 XMP 는 그대로 둔다(pdf-lib 도 PDF/A 로 보지 않는다 — 문서화된 한계).
const latin1 = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 0xff);
const LATIN1_TITLE = `<dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">Caf\xE9 r\xE9sum\xE9</dc:title>`;
const countE9 = (b: Uint8Array): number => b.filter((x) => x === 0xe9).length;

async function metadataBytes(bytes: Uint8Array, password?: string): Promise<Buffer> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, ...(password !== undefined ? { password } : {}) });
  const meta = doc.context.lookup(doc.catalog.get(PDFName.of("Metadata")));
  assert.ok(meta instanceof PDFRawStream);
  return Buffer.from(decodePDFRawStream(meta).decode());
}

/** en-times 에 XMP 를 단 문서(password 가 있으면 표시를 달기 전에 열기 암호를 건다 — pdf-lib 는 PDF/A 에 암호를 거절한다) */
async function withXmp(meta: Uint8Array, password?: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(readFixture("en-times.pdf"), { updateMetadata: false });
  if (password !== undefined) doc.encrypt({ userPassword: password, ownerPassword: "own", algorithm: "AES-256" });
  doc.catalog.set(PDFName.of("Metadata"), doc.context.register(doc.context.stream(meta, { Type: "Metadata", Subtype: "XML" })));
  return doc.save();
}

for (const [label, password] of [["암호 없는 편집 저장", undefined], ["열기 암호 문서의 편집 저장", "pw"]] as const) {
  test(`UTF-8 이 아닌 XMP(latin1 é, 2B): ${label}이면 pdfaid 를 빼고 pdfa-removed — 다른 바이트는 그대로`, async () => {
    const meta = latin1(xmp(`pdfaid:part="2" pdfaid:conformance="B"`, LATIN1_TITLE));
    assert.equal(countE9(meta), 3);
    const { sources, state } = await session([["a", await withXmp(meta, password), ...(password !== undefined ? [password] : [])] as [string, Uint8Array, string?]]);
    const edited = await buildDocument(sources, rotatePages(state, ["a:0"], 90), { now: NOW });
    assert.ok(edited.notices.includes("pdfa-removed"));
    const out = await metadataBytes(edited.bytes, password);
    assert.deepEqual(out, Buffer.from(latin1(xmp(" ", LATIN1_TITLE))), "pdfaid 두 속성만 빠지고(사이 공백은 남는다) 나머지 바이트는 같다");
    assert.equal(countE9(out), 3);
  });
}

test("UTF-16 XMP 는 편집 저장에서 그대로 둔다(문서화된 한계): 바이트 같음·알림 없음", async () => {
  const text = xmp(`pdfaid:part="2" pdfaid:conformance="B"`);
  const meta = new Uint8Array(2 + text.length * 2);
  meta.set([0xfe, 0xff]);
  for (let i = 0; i < text.length; i++) meta.set([text.charCodeAt(i) >> 8, text.charCodeAt(i) & 0xff], 2 + 2 * i);
  const { sources, state } = await session([["a", await withXmp(meta)]]);
  const edited = await buildDocument(sources, rotatePages(state, ["a:0"], 90), { now: NOW });
  assert.ok(!edited.notices.includes("pdfa-removed"));
  assert.deepEqual(await metadataBytes(edited.bytes), Buffer.from(meta));
});
