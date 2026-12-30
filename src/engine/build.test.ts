import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { createDocState } from "../core/doc-state.ts";
import { rotatePages } from "../core/page-ops.ts";
import type { DocState } from "../core/doc-state.ts";
import { buildDocument } from "./build.ts";
import { openDocument } from "./open.ts";
import type { OpenedDocument } from "./open.ts";
import { readEncryptionInfo } from "./encryption.ts";
import { EngineError } from "./errors.ts";
import { encryptFixture, pdftotext, readFixture } from "./test-support/fixtures.ts";

const PLAIN = ["en-times", "ko-nanumgothic", "ko-nanummyeongjo", "ko-pretendard", "ko-chrome-nanumgothic", "ko-chrome-pretendard"];

/** 세션이 든 원본 묶음: 바탕 하나(번호 s1) */
function only(doc: OpenedDocument): ReadonlyMap<string, OpenedDocument> {
  return new Map([["s1", doc]]);
}

function stateOf(doc: OpenedDocument): DocState {
  return createDocState({ id: "s1", name: "a.pdf", byteLength: doc.original.length, pageCount: doc.pages.length });
}

test("buildDocument: 변경이 없으면 원본 바이트를 그대로(복사본으로) 준다", async () => {
  const bytes = readFixture("ko-nanumgothic-open.pdf");
  const doc = await openDocument(bytes, "test1234");
  const result = await buildDocument(only(doc), stateOf(doc));
  assert.equal(result.identity, true);
  assert.deepEqual(result.notices, []);
  assert.equal(result.bytes.length, bytes.length);
  assert.deepEqual(result.bytes, readFixture("ko-nanumgothic-open.pdf"));
  result.bytes.fill(0);
  assert.deepEqual(doc.original, readFixture("ko-nanumgothic-open.pdf"));
});

test("buildDocument: 쪽을 돌린 상태는 원본 그대로가 아니다(다시 쓰기)", async () => {
  const doc = await openDocument(readFixture("ko-nanumgothic.pdf"));
  const changed: DocState = rotatePages(stateOf(doc), ["s1:0"], 90);
  const result = await buildDocument(only(doc), changed);
  assert.equal(result.identity, false);
});

test("buildDocument forceRewrite: 일반 문서 6종이 다시 열리고 글자가 같다", async () => {
  for (const name of PLAIN) {
    const bytes = readFixture(`${name}.pdf`);
    const doc = await openDocument(bytes);
    const result = await buildDocument(only(doc), stateOf(doc), { forceRewrite: true });
    assert.equal(result.identity, false, name);
    assert.deepEqual(result.notices, [], name);
    const reopened = await openDocument(result.bytes);
    assert.equal(reopened.pages.length, doc.pages.length, name);
    assert.equal(pdftotext(result.bytes), pdftotext(bytes), name);
  }
});

test("buildDocument: /Info 가 있으면 수정 날짜만 now 로 고치고 만든 프로그램·만든 날짜는 그대로다(스펙 5.2 문서 정보)", async () => {
  const bytes = readFixture("ko-nanumgothic.pdf");
  const doc = await openDocument(bytes);
  const now = new Date(Date.UTC(2026, 11, 7, 1, 2, 3));
  const result = await buildDocument(only(doc), stateOf(doc), { forceRewrite: true, now });
  const before = await PDFDocument.load(bytes, { updateMetadata: false });
  const after = await PDFDocument.load(result.bytes, { updateMetadata: false });
  assert.equal(after.getProducer(), before.getProducer());
  assert.equal(after.getCreator(), before.getCreator());
  assert.equal(after.getModificationDate()?.getTime(), now.getTime());
  assert.notEqual(before.getModificationDate()?.getTime(), now.getTime());
  assert.equal(after.getCreationDate()?.getTime(), before.getCreationDate()?.getTime());
  assert.match(before.getProducer() ?? "", /LibreOffice/);
});

test("암호가 조용히 사라지지 않는다: 열기 암호 문서를 다시 쓰면 같은 열기 암호가 걸려 있다", async () => {
  const bytes = readFixture("ko-nanumgothic-open.pdf");
  const doc = await openDocument(bytes, "test1234");
  const result = await buildDocument(only(doc), stateOf(doc), { forceRewrite: true });
  assert.equal(result.identity, false);

  const info = await readEncryptionInfo(result.bytes);
  assert.notEqual(info, null);
  assert.equal(info?.method, "rc4-128"); // 같은 방식으로 다시 걸었다
  assert.equal(info?.hasOpenPassword, true);
  // 원본 P(-1028)는 11번(조립)만 꺼져 있어 막는 것이 없다 → restrictions-removed 없음.
  // 다시 건 암호가 입력한 암호라는 알림은 늘 붙는다
  assert.deepEqual(result.notices, ["entered-password-applied"]);
  assert.equal(info?.canModify, true);

  await assert.rejects(openDocument(result.bytes), (e: unknown) => e instanceof EngineError && e.code === "password-required");
  const reopened = await openDocument(result.bytes, "test1234");
  assert.equal(reopened.pages.length, 1);
  assert.equal(pdftotext(result.bytes, "test1234"), pdftotext(bytes, "test1234"));
});

test("암호 문서를 두 번 만들어도 둘 다 같은 암호로 열린다(저장이 원본 문서를 바꾸지 않는다)", async () => {
  const bytes = readFixture("ko-nanumgothic-open.pdf");
  const doc = await openDocument(bytes, "test1234");
  const first = await buildDocument(only(doc), stateOf(doc), { forceRewrite: true });
  const second = await buildDocument(only(doc), stateOf(doc), { forceRewrite: true });
  const expected = pdftotext(bytes, "test1234");
  assert.equal(pdftotext(first.bytes, "test1234"), expected);
  assert.equal(pdftotext(second.bytes, "test1234"), expected);
});

test("AES-128 열기 암호 문서는 AES-128 그대로 다시 건다", async () => {
  const src = await encryptFixture("ko-nanumgothic.pdf", { userPassword: "pw", ownerPassword: "owner", algorithm: "AES-128" });
  const doc = await openDocument(src, "pw");
  const result = await buildDocument(only(doc), stateOf(doc), { forceRewrite: true });
  const info = await readEncryptionInfo(result.bytes);
  assert.equal(info?.method, "aes-128");
  assert.equal(info?.hasOpenPassword, true);
  // 원본은 권한을 주지 않은 pdf-lib 기본값(전부 금지)이라 제한이 풀렸다고 알린다
  assert.deepEqual(result.notices, ["restrictions-removed", "entered-password-applied"]);
  await assert.rejects(openDocument(result.bytes), (e: unknown) => e instanceof EngineError && e.code === "password-required");
  assert.equal(pdftotext(result.bytes, "pw"), pdftotext(src, "pw"));
});

test("한계: 열기 암호 자리에 권한 암호를 넣어 열면 결과의 열기 암호가 그 권한 암호가 된다(알림으로만 알린다)", async () => {
  const src = await encryptFixture("en-times.pdf", { userPassword: "user1", ownerPassword: "owner1" });
  const doc = await openDocument(src, "owner1");
  assert.equal(doc.openPassword, "owner1"); // pdf-lib 가 권한 암호를 받아들인다
  const result = await buildDocument(only(doc), stateOf(doc), { forceRewrite: true });
  // (a) 결과는 입력한 권한 암호로 열린다
  const reopened = await openDocument(result.bytes, "owner1");
  assert.equal(reopened.openPassword, "owner1");
  assert.equal(pdftotext(result.bytes, "owner1"), pdftotext(src, "user1"));
  // 원래 열기 암호로는 열리지 않는다 — 지금 동작의 한계
  await assert.rejects(openDocument(result.bytes, "user1"), (e: unknown) => e instanceof EngineError && e.code === "password-incorrect");
  // (b) 화면이 "결과 파일은 방금 입력한 암호로 열립니다" 를 알릴 수 있게 알림이 붙는다
  assert.ok(result.notices.includes("entered-password-applied"));
});

test("AES-256 열기 암호 문서는 AES-256 그대로, RC4-40 은 AES-256 으로 올리고 알린다", async () => {
  const aes = await encryptFixture("en-times.pdf", { userPassword: "pw", ownerPassword: "owner" });
  const aesDoc = await openDocument(aes, "pw");
  const aesResult = await buildDocument(only(aesDoc), stateOf(aesDoc), { forceRewrite: true });
  assert.equal((await readEncryptionInfo(aesResult.bytes))?.method, "aes-256");
  assert.ok(!aesResult.notices.includes("encryption-upgraded"));
  assert.equal(pdftotext(aesResult.bytes, "pw"), pdftotext(aes, "pw"));

  const rc4 = await encryptFixture("en-times.pdf", {
    userPassword: "pw", ownerPassword: "owner", algorithm: "RC4-40", allowWeakCryptography: true,
    permissions: { printing: "highResolution", modifying: true, copying: true, annotating: true, fillingForms: true, contentAccessibility: true, documentAssembly: true },
  });
  const rc4Doc = await openDocument(rc4, "pw");
  const rc4Result = await buildDocument(only(rc4Doc), stateOf(rc4Doc), { forceRewrite: true });
  const info = await readEncryptionInfo(rc4Result.bytes);
  assert.equal(info?.method, "aes-256");
  assert.equal(info?.hasOpenPassword, true);
  assert.deepEqual(rc4Result.notices, ["encryption-upgraded", "entered-password-applied"]);
  assert.equal(pdftotext(rc4Result.bytes, "pw"), pdftotext(rc4, "pw"));
});

test("편집 제한 문서를 다시 쓰면 암호가 없고 제한이 풀렸다고 알린다", async () => {
  const bytes = readFixture("ko-nanumgothic-restricted.pdf");
  const doc = await openDocument(bytes);
  const result = await buildDocument(only(doc), stateOf(doc), { forceRewrite: true });
  assert.equal(await readEncryptionInfo(result.bytes), null);
  assert.deepEqual(result.notices, ["restrictions-removed"]);
  const reopened = await openDocument(result.bytes);
  assert.equal(reopened.encryption, null);
  assert.equal(pdftotext(result.bytes), pdftotext(bytes));
});
