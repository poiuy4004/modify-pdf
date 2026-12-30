// 5단계 B3 과제 13 고침 1(I-2 Ruling): 트레일러에서 닿는 모든 파일 명세 가운데 /EF·/RF 를 가진 것이 첨부다 — GoToR·Launch·GoToE 의 /F,
// RichMedia /Assets, Screen 미디어 클립 /D, /RF 만 가진 명세, 포트폴리오(트리 + /Collection — M-1) 어디서 닿든.
// 셈은 명세 사전 하나당 하나, 빼기는 명세의 /EF·/RF 만 지운다(명세 사전과 /F 이름은 남아 동작 구조가 그대로). 확인 창 셈 = 저장 셈, 바이트에 내용·/EmbeddedFile 이 없다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import { scrubCountsOf } from "./scrub-apply.ts";
import { appearsAnywhere, appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { savedFound } from "./test-support/scrub-docs-found.ts";
import { scanFor } from "./test-support/scrub-docs.ts";
import { ATTACH_PATHS, attachPathDoc, hasCollection, pathContent } from "./test-support/scrub-docs-attach-paths.ts";

test("자리마다: 확인 창 셈 1 = 저장 셈, 저장 바이트에 첨부 내용과 /EmbeddedFile 이 없다", async () => {
  for (const path of ATTACH_PATHS) {
    const doc = await attachPathDoc(path);
    const before = await doc.save({ useObjectStreams: false });
    assert.equal(await appearsAnywhere(before, pathContent(path)), true, `${path}: 양성 대조`);
    const { pdf, scan } = await scanFor(before);
    const want = scrubCountsOf(pdf, scan, "attachments");
    assert.equal(want.attachments, 1, path);
    const out = await savedFound(doc, (s) => s, { attachments: true });
    assert.deepEqual(out.detail.scrubs?.attachments, want, path);
    assert.deepEqual([...(await appearsAnywhereMany(out.bytes, [pathContent(path), "/EmbeddedFile"]))], [], path);
  }
});

test("동작 구조는 그대로: GoToR 링크의 /F 명세 사전과 /F 이름은 남고 /EF 만 빠진다, 포트폴리오는 /Collection 도 빠진다(M-1)", async () => {
  const out = await savedFound(await attachPathDoc("gotoR"), (s) => s, { attachments: true });
  const after = await reopen(out.bytes);
  const c = after.context;
  const link = c.lookup(c.lookup(after.getPage(0).node.get(PDFName.of("Annots")), PDFArray).get(0), PDFDict);
  const spec = c.lookup(c.lookup(link.get(PDFName.of("A")), PDFDict).get(PDFName.of("F")), PDFDict);
  assert.deepEqual([spec.has(PDFName.of("F")), spec.has(PDFName.of("EF"))], [true, false]);
  const folio = await reopen((await savedFound(await attachPathDoc("collection"), (s) => s, { attachments: true })).bytes);
  assert.equal(hasCollection(folio), false);
});
