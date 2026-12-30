// 5단계 B3 과제 10: [문서 정보 지우기](계획 D16) — 적용 영역이 있는 상태를 저장(build)한 바이트를 본다.
// /Info 의 Title·Author·Subject·Keywords 는 늘, 그 밖의 열쇠는 걸린 것만(배열 안 글이면 맨 위 열쇠) 지운다. 카탈로그 XMP 는 통째로,
// 걸린 그림 XMP 는 그것을 가리키는 주인마다 뺀다. PDF/A 알림은 XMP 를 빼기 전에 판정해 한 번(N6).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument, PDFName, PDFStream } from "@cantoo/pdf-lib";
import type { DocState } from "../core/doc-state.ts";
import { NO_SCRUBS, type Scrubs } from "../core/scrubs.ts";
import { appearsAnywhere, appearsAnywhereMany } from "./test-support/leak-search.ts";
import { built } from "./test-support/line-session.ts";
import { redactSession, reopen, withArea } from "./test-support/redact-docs.ts";
import { plantedForms } from "./test-support/remnant-docs.ts";
import { CATALOG_XMP, catalogXmpDoc, metaDoc, OTHER, PLANT, SCRUB_AREA, SCRUB_TERMS } from "./test-support/scrub-docs.ts";

const on = (state: DocState, s: Partial<Scrubs>): DocState => ({ ...withArea(state, "a:0", SCRUB_AREA), scrubs: { ...NO_SCRUBS, terms: SCRUB_TERMS, ...s } });

async function saved(pdfa: boolean | Uint8Array, s: Partial<Scrubs>) {
  const t = await redactSession(typeof pdfa === "boolean" ? await metaDoc(pdfa) : pdfa);
  const r = built(await t.build(on(t.state, s)));
  return { notices: r.notices, bytes: new Uint8Array(r.bytes) };
}

test("docInfo 켬: 네 열쇠와 걸린 Comments·Custom 이 없고 Producer 는 있다, 카탈로그·걸린 그림 XMP 가 없고 걸리지 않은 그림 XMP 는 있다", async () => {
  const out = await saved(false, { docInfo: true });
  const doc = await reopen(out.bytes);
  const c = doc.context;
  const info = c.lookup(c.trailerInfo.Info, PDFDict);
  for (const k of ["Title", "Author", "Subject", "Keywords", "Comments", "Custom"]) assert.equal(info.has(PDFName.of(k)), false, k);
  assert.equal(info.has(PDFName.of("Producer")), true);
  assert.equal(doc.catalog.has(PDFName.of("Metadata")), false);
  const xobjects = doc.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
  const meta = (name: string) => xobjects.lookup(PDFName.of(name), PDFStream).dict.has(PDFName.of("Metadata"));
  assert.deepEqual([meta("Im1"), meta("Im2"), meta("Im3")], [false, false, true], "나눠 쓰는 걸린 XMP 는 두 주인 다에서 빠진다");
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, plantedForms(PLANT)))], [], "심은 글이 저장 바이트에 남았다");
  assert.equal(await appearsAnywhere(out.bytes, OTHER), true, "걸리지 않은 값까지 지웠다");
});

test("docInfo 끔(같은 말): 심은 글이 그대로 남는다 — 지우기는 깃발이 켜졌을 때만", async () => {
  const out = await saved(false, { altText: true });
  assert.equal(await appearsAnywhere(out.bytes, PLANT), true);
});

test("PDF/A 표시가 있던 문서: docInfo 를 켜도 끈 것도 pdfa-removed 는 한 번(N6 — XMP 를 빼기 전에 판정)", async () => {
  const count = (n: readonly string[]) => n.filter((x) => x === "pdfa-removed").length;
  assert.equal(count((await saved(true, { docInfo: true })).notices), 1);
  assert.equal(count((await saved(true, { altText: true })).notices), 1);
  assert.equal(count((await saved(false, { docInfo: true })).notices), 0, "PDF/A 가 아닌 문서에 알림이 났다");
});

test("걸리지 않은 카탈로그 XMP 를 그림도 가리키면 그 주인에서도 빼 스트림이 파일에서 사라진다(고침 1 I1 — 판정 10)", async () => {
  const out = await saved(await catalogXmpDoc(), { docInfo: true });
  const doc = await reopen(out.bytes);
  const im = doc.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict).lookup(PDFName.of("Im1"), PDFStream);
  assert.equal(im.dict.has(PDFName.of("Metadata")), false);
  assert.equal(await appearsAnywhere(out.bytes, CATALOG_XMP), false, "카탈로그 XMP 스트림이 남았다");
});

/** metaDoc(PDF/A) 의 카탈로그 XMP 를 PDF/A·PDF/UA 식별을 함께 든 것으로 바꾼 문서(과제 15 고침 2 — 확인 창 docInfo 줄의 근거) */
async function pdfUaDoc(): Promise<Uint8Array> {
  const doc = await PDFDocument.load(await metaDoc(true));
  const c = doc.context;
  const xml = `<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"` +
    ` xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/" pdfaid:part="2" pdfaid:conformance="B" pdfuaid:part="1"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  doc.catalog.set(PDFName.of("Metadata"), c.register(c.stream(new TextEncoder().encode(xml), { Type: "Metadata", Subtype: "XML" })));
  return doc.save({ useObjectStreams: false });
}

test("docInfo 켬: 카탈로그 XMP 를 통째로 빼므로 PDF/UA 식별(pdfuaid)도 사라진다 — 끄면 남는다. PDF/A 식별은 켜든 끄든 편집 저장이 뺀다(과제 15 고침 2)", async () => {
  const src = await pdfUaDoc();
  const on = await saved(src, { docInfo: true });
  assert.equal((await reopen(on.bytes)).catalog.has(PDFName.of("Metadata")), false);
  assert.equal(await appearsAnywhere(on.bytes, "pdfuaid:part"), false, "docInfo 를 켰는데 PDF/UA 식별이 남았다");
  const off = await saved(src, { altText: true });
  assert.equal(await appearsAnywhere(off.bytes, "pdfuaid:part"), true, "docInfo 를 끄면 PDF/UA 식별은 남아야 한다(줄이 docInfo 에만 붙는 근거)");
  assert.equal(await appearsAnywhere(off.bytes, "pdfaid:part"), false, "PDF/A 식별은 docInfo 와 무관하게 빠진다");
  assert.equal(off.notices.filter((n) => n === "pdfa-removed").length, 1);
});
