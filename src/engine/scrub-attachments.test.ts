// 5단계 B3 과제 13: [첨부 파일 모두 빼기](계획 D20) — 이름 트리·FileAttachment 주석·닿는 모든 /AF(카탈로그·쪽 잎·그림·구조 요소·주석)를 뺀다.
// 셈은 파일 명세 사전 하나를 하나로 센다(조정자 판정 1 — 트리·/AF·주석 어디서 닿든). 문서 JavaScript 는 남는다. 비움의 근거는 저장 바이트 검사(D27).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { countAttachments } from "./remnant-attach.ts";
import { scrubCountsOf } from "./scrub-apply.ts";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { savedFound } from "./test-support/scrub-docs-found.ts";
import { scanFor } from "./test-support/scrub-docs.ts";
import { ATTACH, attachDoc } from "./test-support/scrub-docs-attach.ts";

const keptOf = (doc: PDFDocument) => doc.getPages().map((p) => p.ref);
const ALL = { tree: true, annot: true, annotAF: "other", catalogAF: true, pageAF: true, imageAF: true, structAF: true, js: true } as const;

/** 확인 창의 셈(scrubCountsOf — 지우기 전 문서)과 attachments 만 켠 저장 */
async function run(doc: PDFDocument) {
  const { pdf, scan } = await scanFor(await doc.save({ useObjectStreams: false }));
  const want = scrubCountsOf(pdf, scan, "attachments");
  const out = await savedFound(doc, (s) => s, { attachments: true });
  return { want, out, after: await reopen(out.bytes) };
}

test("트리·FileAttachment 주석·카탈로그·쪽 잎·그림·구조 요소·주석의 /AF 가 모두 사라지고 내용이 바이트 어디에도 없다 — 셈 7 = 저장 셈", async () => {
  const { want, out, after } = await run(await attachDoc(ALL));
  assert.equal(want.attachments, 7);
  assert.deepEqual(out.detail.scrubs?.attachments, want);
  const again = countAttachments(after, keptOf(after));
  assert.deepEqual([again.attachments.files, again.attachments.afHolders.length, again.attachments.annots.length, again.attachments.tree], [0, 0, 0, null]);
  assert.equal(again.scripts, 1, "문서 JavaScript 는 남는다(D20)");
  assert.equal(after.catalog.has(PDFName.of("AF")), false);
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, Object.values(ATTACH)))], []);
});

test("/AF 만 있는 문서도 첨부 1 → 빼면 그 내용이 없다", async () => {
  const { want, out } = await run(await attachDoc({ pageAF: true }));
  assert.equal(want.attachments, 1);
  assert.deepEqual(out.detail.scrubs?.attachments, want);
  assert.deepEqual([...(await appearsAnywhereMany(out.bytes, [ATTACH.page]))], []);
});

test("같은 파일 명세는 하나로 센다(판정 1): 주석 /FS 와 그 주석의 /AF 가 같으면 1, 다르면 2", async () => {
  const same = await attachDoc({ annot: true, annotAF: "same" });
  assert.equal(countAttachments(same, keptOf(same)).attachments.files, 1);
  const other = await attachDoc({ annot: true, annotAF: "other" });
  assert.equal(countAttachments(other, keptOf(other)).attachments.files, 2);
});

test("트리 항목의 파일 명세를 카탈로그 /AF 도 가리키면 1, 미리보기 길(annotsOnly)은 주석의 /FS 만 센다", async () => {
  const doc = await attachDoc({ tree: true, annot: true });
  const c = doc.context;
  const tree = c.lookup(c.lookup(doc.catalog.get(PDFName.of("Names")), PDFDict).get(PDFName.of("EmbeddedFiles")), PDFDict);
  const spec = tree.lookup(PDFName.of("Names"), PDFArray).get(1);
  doc.catalog.set(PDFName.of("AF"), c.obj([spec]));
  assert.equal(countAttachments(doc, keptOf(doc)).attachments.files, 2, "트리 1(= 카탈로그 /AF) + 주석 1");
  assert.equal(countAttachments(doc, keptOf(doc), true).attachments.files, 1);
});

test("고침 1 M-3: 첨부 트리를 다 읽지 못하면(Kids 고리) 저장 알림의 한도 셈에 든다 — scrubsLimited 1", async () => {
  const doc = await attachDoc({ pageAF: true });
  const c = doc.context;
  const node = c.register(c.obj({}));
  c.lookup(node, PDFDict).set(PDFName.of("Kids"), c.obj([node]));
  doc.catalog.set(PDFName.of("Names"), c.obj({ EmbeddedFiles: node }));
  const { want, out } = await run(doc);
  assert.deepEqual(out.detail.scrubs?.attachments, want);
  assert.equal(out.detail.scrubsLimited, 1);
});
