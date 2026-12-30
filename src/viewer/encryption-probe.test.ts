// pdfjsSeesEncryption: Node 에서는 pdfjs-dist 의 legacy 빌드로 연 실제 문서로 시험한다(브라우저 빌드 확인은 과제 2 보고서).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { pdfjsSeesEncryption } from "./encryption-probe.ts";
import { seenByPdfjs } from "./test-support/pdfjs-encryption-node.ts";
import { readFixture } from "../engine/test-support/fixtures.ts";
import { OPEN_PASSWORD } from "../engine/test-support/adversarial-encrypt.ts";
import { XS_NAMES, xrefStreamEncryptDoc } from "../engine/test-support/xref-stream-encrypt.ts";

const ENCRYPTED_FIXTURES = new Set(["ko-nanumgothic-open.pdf", "ko-nanumgothic-restricted.pdf"]);
const PLAIN_FIXTURES = readdirSync(join(import.meta.dirname, "../../spike/fixtures/pdf"))
  .filter((f) => f.endsWith(".pdf") && !ENCRYPTED_FIXTURES.has(f))
  .sort();

test("재현 입력: XS0·U-XSA·U-XSV·Upw-XSA 는 모두 PDF.js 가 암호 문서로 본다", async () => {
  for (const n of XS_NAMES) {
    const bytes = await xrefStreamEncryptDoc(n);
    assert.equal(await seenByPdfjs(bytes, n === "Upw-XSA" ? OPEN_PASSWORD : undefined), true, n);
  }
});

test("암호 없는 fixture 는 거짓, 열기 암호·편집 제한 fixture 는 참", async () => {
  assert.ok(PLAIN_FIXTURES.length >= 2);
  for (const f of PLAIN_FIXTURES) assert.equal(await seenByPdfjs(readFixture(f)), false, f);
  assert.equal(await seenByPdfjs(readFixture("ko-nanumgothic-open.pdf"), OPEN_PASSWORD), true);
  assert.equal(await seenByPdfjs(readFixture("ko-nanumgothic-restricted.pdf")), true);
});

function fakePdf(meta: () => Promise<unknown>, perms: () => Promise<Set<number> | null>): PDFDocumentProxy {
  return { getMetadata: meta, getPermissions: perms } as unknown as PDFDocumentProxy;
}

test("판정하지 못하면 참(막는 쪽): getMetadata 거절, getPermissions 만 거절", async () => {
  const plainInfo = async () => ({ info: { EncryptFilterName: null }, metadata: null });
  assert.equal(await pdfjsSeesEncryption(fakePdf(() => Promise.reject(new Error("x")), async () => null)), true);
  assert.equal(await pdfjsSeesEncryption(fakePdf(plainInfo, () => Promise.reject(new Error("x")))), true);
  assert.equal(await pdfjsSeesEncryption(fakePdf(plainInfo, async () => null)), false);
});

test("빈 권한 Set 도 암호 문서다(.size 로 보지 않는다 — 결정 P6), 필터 이름만 있어도 암호", async () => {
  const plainInfo = async () => ({ info: {}, metadata: null });
  assert.equal(await pdfjsSeesEncryption(fakePdf(plainInfo, async () => new Set<number>())), true);
  assert.equal(await pdfjsSeesEncryption(fakePdf(async () => ({ info: { EncryptFilterName: "Standard" } }), async () => null)), true);
  assert.equal(await pdfjsSeesEncryption(fakePdf(plainInfo, async () => null)), false, "EncryptFilterName 이 없으면(undefined) 암호 아님");
});
