import { test } from "node:test";
import assert from "node:assert/strict";
import { checkFile, looksLikePdf } from "./file-check.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

test("맨 앞의 %PDF- 는 PDF 로 본다", () => {
  assert.equal(looksLikePdf(bytes("%PDF-1.7\n...")), true);
});

test("앞 1024바이트 안이면 앞에 쓰레기가 있어도 PDF 로 본다", () => {
  const head = new Uint8Array(1024);
  head.fill(0x20);
  head.set(bytes("%PDF-"), 1019); // 1019..1023: 1024바이트 안에 끝까지 들어간다
  assert.equal(looksLikePdf(head), true);
});

test("%PDF- 가 1024바이트 밖에서 시작하면 PDF 가 아니다", () => {
  const head = new Uint8Array(1100);
  head.fill(0x20);
  head.set(bytes("%PDF-"), 1020); // 1020..1024: 1024바이트 경계를 넘는다
  assert.equal(looksLikePdf(head), false);
});

test("일반 글자·빈 배열·%PDF 만 있는 경우는 PDF 가 아니다", () => {
  assert.equal(looksLikePdf(bytes("hello")), false);
  assert.equal(looksLikePdf(new Uint8Array(0)), false);
  assert.equal(looksLikePdf(bytes("%PDF")), false);
});

test("크기 0 은 empty 로 거절한다(내용보다 먼저)", () => {
  assert.deepEqual(checkFile({ size: 0, head: new Uint8Array(0) }), { ok: false, reason: "empty" });
});

test("PDF 머리가 없으면 not-pdf", () => {
  assert.deepEqual(checkFile({ size: 5, head: bytes("hello") }), { ok: false, reason: "not-pdf" });
});

test("PDF 머리가 있으면 ok", () => {
  assert.deepEqual(checkFile({ size: 9, head: bytes("%PDF-1.4\n") }), { ok: true });
});
