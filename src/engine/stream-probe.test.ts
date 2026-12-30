import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDocument, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import { DECODE_PROBE_LIMIT, decodePrefix } from "./stream-probe.ts";
import { openDocument } from "./open.ts";

// 작은 압축 폭탄: 약 48KB 가 48MiB 로 풀린다(PC 메모리를 위협하지 않는 크기). 첫 쪽 내용 스트림으로 넣고 암호를 건다
const BOMB_BYTES = 48 * 1024 * 1024;

async function encryptedBombPdf(): Promise<Uint8Array> {
  const z = deflateSync(Buffer.alloc(BOMB_BYTES, 0x20), { level: 9 });
  const doc = await PDFDocument.create({ updateMetadata: false });
  const page = doc.addPage([200, 300]);
  page.node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(new Uint8Array(z), { Filter: "FlateDecode" })));
  doc.encrypt({ userPassword: "u", ownerPassword: "o" });
  return doc.save({ rewrite: true });
}

test("decodePrefix: 압축 폭탄도 상한까지만 푼다", async () => {
  const bytes = await encryptedBombPdf();
  assert.ok(bytes.length < 200 * 1024, `입력 ${bytes.length}바이트`);
  const pdf = await PDFDocument.load(bytes, { password: "u", updateMetadata: false });
  const stream = pdf.getPage(0).node.Contents();
  assert.ok(stream instanceof PDFRawStream);
  assert.equal(decodePrefix(stream).length, DECODE_PROBE_LIMIT);
  assert.equal(decodePrefix(stream, 10).length, 10);
});

test("openDocument: 암호 문서의 첫 쪽이 압축 폭탄이어도 끝까지 풀지 않고 연다", async () => {
  const bytes = await encryptedBombPdf();
  const t0 = performance.now();
  const doc = await openDocument(bytes, "u");
  const ms = performance.now() - t0;
  assert.equal(doc.pages.length, 1);
  assert.ok(ms < 2000, `${ms.toFixed(0)}ms`);
  // 주의: 48MiB 는 끝까지 풀어도 수십 ms 라 이 테스트만으로는 상한을 가려내지 못한다.
  // 상한 자체는 위 decodePrefix 테스트가 막고, open.ts 는 decodePrefix 만 쓴다.
});
