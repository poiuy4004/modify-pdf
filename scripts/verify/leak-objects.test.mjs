// 객체 단위 누출 검사(leak-objects.mjs)와 링크·책갈피 대상 검사(edit-targets.mjs) 시험(최종 검토 I2·I3).
// 깨끗한 결과는 엔진 저장(buildDocument), 새는 결과는 pdf-lib removePage(쪽만 나무에서 떼고 딸린 것은 그대로) — 검사가 둘을 가르는지 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { loadPdf } from "../../src/engine/load.ts";
import { richDoc } from "../../src/engine/test-support/rich-pdf.ts";
import { keptContents, objectLeaks } from "./leak-objects.mjs";
import { leakedLines } from "./leak-check.mjs";
import { docLevelOf } from "./doc-level.mjs";
import { checkTargets } from "./edit-targets.mjs";
import { bothResults, leaksOf } from "./leak-test-support.mjs";

const SECRET_NOTE = "removed page only annotation text";

/** 두 쪽이 자원 사전 하나(Im1·Im2)를 나눠 쓰고, 1쪽은 Im1·2쪽은 Im2 만 그리는 문서. 2쪽에는 긴 메모 글이 있다 */
async function sharedResources() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const image = (fill) => c.register(c.stream(new Uint8Array(4 * 4 * 3).fill(fill), { Type: "XObject", Subtype: "Image", Width: 4, Height: 4, ColorSpace: "DeviceRGB", BitsPerComponent: 8 }));
  const resources = c.register(c.obj({ XObject: { Im1: image(0x11), Im2: image(0xee) } }));
  for (const name of ["Im1", "Im2"]) {
    const page = doc.addPage([200, 200]);
    page.node.set(PDFName.of("Resources"), resources);
    page.node.set(PDFName.of("Contents"), c.register(c.stream(`q 100 0 0 100 50 50 cm /${name} Do Q % ${name} 쪽 내용입니다`)));
  }
  const note = c.register(c.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 10, 10], Contents: PDFString.of(SECRET_NOTE) }));
  doc.getPage(1).node.set(PDFName.of("Annots"), c.obj([note]));
  return doc.save({ useObjectStreams: false });
}

test("objectLeaks: 나눠 쓰는 자원 사전에 매달린 지운 쪽 전용 그림·지운 쪽 메모 글을 잡고, 엔진 결과에서는 0", async () => {
  const bytes = await sharedResources();
  const { clean, leaky } = await bothResults(bytes, "a", [1]);
  const good = await leaksOf(bytes, new Set([0]), clean);
  assert.deepEqual([good.streams, good.strings, good.stray], [[], [], []]);
  assert.ok(good.removedStreams >= 2, "지운 쪽 전용 스트림(그림 Im2·내용)을 셌다");
  const bad = await leaksOf(bytes, new Set([0]), leaky);
  assert.ok(bad.streams.some((s) => s.includes("Image")), `그림 누출: ${bad.streams}`);
  assert.ok(bad.strings.some((s) => s.includes(SECRET_NOTE)), `메모 글 누출: ${bad.strings}`);
});

test("objectLeaks: 남는 쪽이 쓰는 그림(Im1)은 누출로 세지 않는다", async () => {
  const bytes = await sharedResources();
  const { clean } = await bothResults(bytes, "a", [0]);
  const r = await leaksOf(bytes, new Set([1]), clean);
  assert.deepEqual([r.streams, r.strings], [[], []]);
});

test("checkTargets: richDoc 3·8쪽 지움 — 엔진 결과는 PASS, 링크·책갈피를 정리하지 않은 결과는 FAIL", async () => {
  const { bytes } = await richDoc();
  const { state, clean, leaky } = await bothResults(bytes, "rich", [2, 7]);
  const args = { state, base: "rich", originals: new Map([["rich", await loadPdf(bytes)]]), fileOf: (id) => id };
  assert.equal(checkTargets({ ...args, resultPdf: await loadPdf(clean) }).status, "PASS");
  const bad = checkTargets({ ...args, resultPdf: await loadPdf(leaky) });
  assert.equal(bad.status, "FAIL");
  assert.match(bad.reason, /책갈피|링크|이름/);
});

const TITLE = "Quarterly Secret Board Minutes";

/** 두 쪽 문서: 문서 제목(/Info /Title)이 TITLE 이고, 2쪽에만 같은 글의 메모 주석(/Contents)이 있다 */
async function titledNote() {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  // 메모 글과 같은 바이트가 되게 문서 정보를 직접 둔다(setTitle 은 UTF-16 으로 적는다)
  c.trailerInfo.Info = c.register(c.obj({ Title: PDFString.of(TITLE) }));
  for (const text of ["first page body text", "second page body text"]) {
    const page = doc.addPage([200, 200]);
    page.node.set(PDFName.of("Contents"), c.register(c.stream(`BT /F1 12 Tf 10 10 Td (${text}) Tj ET`)));
  }
  const note = c.register(c.obj({ Type: "Annot", Subtype: "Text", Rect: [0, 0, 10, 10], Contents: PDFString.of(TITLE) }));
  doc.getPage(1).node.set(PDFName.of("Annots"), c.obj([note]));
  return doc.save({ useObjectStreams: false });
}

test("3단계 지적 2: 지운 쪽 메모 글이 문서 제목과 같고 그 메모가 결과에 남으면 객체 검사가 잡는다(제목만 남은 엔진 결과는 0)", async () => {
  const bytes = await titledNote();
  const { clean, leaky } = await bothResults(bytes, "a", [1]);
  const good = await leaksOf(bytes, new Set([0]), clean);
  assert.deepEqual([good.streams, good.strings, good.stray], [[], [], []]);
  const bad = await leaksOf(bytes, new Set([0]), leaky);
  assert.ok(bad.strings.some((s) => s.includes(TITLE)), `메모 글 누출: ${bad.strings}`);
});

test("3단계 지적 2: 남는 쪽 내용 말뭉치(keptContents)는 문서 제목을 담지 않는다 — 제목과 같은 지운 쪽 줄이 메모로 새면 줄 검사가 센다", async () => {
  const bytes = await titledNote();
  const { clean, leaky } = await bothResults(bytes, "a", [1]);
  const files = [{ file: "a", pdf: await loadPdf(bytes), kept: new Set([0]) }];
  const corpus = keptContents(files);
  assert.ok(!corpus.some((b) => b.includes(Buffer.from(TITLE))), "말뭉치에 제목이 없다");
  const args = { resultText: "", deletedLines: [TITLE], keptContents: () => keptContents(files) };
  assert.deepEqual(await leakedLines({ ...args, resultBytes: leaky, docLevel: await docLevelOf(leaky) }), [TITLE]);
  // 제목으로만 남은 엔진 결과는 세지 않는다(문서 수준 면제)
  assert.deepEqual(await leakedLines({ ...args, resultBytes: clean, docLevel: await docLevelOf(clean) }), []);
});
