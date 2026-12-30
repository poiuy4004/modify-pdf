// 과제 6 재검토 r3 Minor 3·5: 교차 참조를 풀 수 없는 길에서 무효 객체가 객체 스트림이었을 수 있는가(mayBeObjectStream)의 판정.
// 날바이트 앞부분만 보고(큰 무효 객체에서 메모리를 그 크기만큼 쓰지 않게), 사전을 읽지 못하면 객체 스트림으로 본다(보수적).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFInvalidObject } from "@cantoo/pdf-lib";
import { EngineError } from "./errors.ts";
import { mayBeObjectStream } from "./invalid-objects.ts";
import { INVALID_HEAD_LIMIT, invalidHead } from "./invalid-raw.ts";
import { openDocument } from "./open.ts";
import { textToBytes } from "./test-support/adversarial-encrypt.ts";
import { objectStreamUnreadableDictNoXrefDoc } from "./test-support/rewrite-gaps.ts";

const invalid = (text: string): PDFInvalidObject => PDFInvalidObject.of(textToBytes(text));
const BIG = " ".repeat(2 * 1024 * 1024);

test("교차 참조를 풀 수 없고 무효 객체의 사전을 읽지 못하면(/Type 이 없어도) 객체 스트림으로 보아 미정의 참조를 막는다", async () => {
  await assert.rejects(openDocument(objectStreamUnreadableDictNoXrefDoc()), (e: unknown) => e instanceof EngineError && e.code === "structure-mismatch" && /없는 객체/.test(e.message));
});

test("mayBeObjectStream: 큰 날바이트(2MB)도 앞부분의 사전으로 가린다", () => {
  assert.equal(mayBeObjectStream(invalid(`<< /Type /ObjStm /N 1 /First 4 /Length ${BIG.length} >>\nstream\n${BIG}\nendstream`)), true);
  assert.equal(mayBeObjectStream(invalid(`<< /Type /XObject /Subtype /Form /Length ${BIG.length} >>\nstream\n${BIG}\nendstream`)), false);
  assert.equal(mayBeObjectStream(invalid(`<< /Type /XObject /Subtype /Form /Length 3 /Foo bar >>\nstream\nq Q\nendstream`)), true, "사전을 읽지 못함");
  assert.equal(mayBeObjectStream(invalid(`<< /Type /XObject /Junk (${BIG}) >>`)), true, "앞부분에 사전이 다 들지 않음");
  assert.equal(mayBeObjectStream(invalid("<< /Type /XObject /Subtype /Form >>")), false, "작은 사전");
});

test("invalidHead: 앞부분만 꺼내고 전부인지 알린다", () => {
  const big = invalidHead(invalid(`x${BIG}`));
  assert.equal(big.bytes.length, INVALID_HEAD_LIMIT);
  assert.equal(big.whole, false);
  assert.equal(big.bytes[0], 0x78);
  const small = invalidHead(invalid("<< >>"));
  assert.deepEqual([small.bytes.length, small.whole], [5, true]);
});
