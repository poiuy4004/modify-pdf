// 찍힌 글자 집합의 스트림 풀기 기억(line-stream-memo.ts): 여러 겹 필터의 가운데 겹이 상한을 넘어 실패해도 실제로 푼 양을 청구하고,
// 실패를 기억해 다시 풀지 않는다(과제 6 재검토 Minor 1 — 과제 16). 한 겹 폭탄의 청구는 line-glyph-set.test.ts I3 가 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { createStreamMemo } from "./line-stream-memo.ts";
import { PRUNE_STREAM_BYTE_LIMIT } from "./build-walk-budget.ts";
import { DECODE_GUARD_SLACK } from "./scan-decode.ts";
import { oneBlockBomb } from "./test-support/decode-bombs.ts";

test("여러 겹 [Flate ASCIIHex] 의 가운데 겹이 상한을 넘으면 던지고, 멈춘 자리까지 청구하며, 같은 스트림은 다시 풀지 않는다", async () => {
  const doc = await PDFDocument.create();
  // 가운데 겹: 압축 블록 하나가 약 155MB 의 "A"(16진 숫자)로 풀린다 — 버퍼가 2의 거듭제곱으로 자라 128MiB 를 넘으려는 순간 멈춤 장치가
  // 블록 도중에 던지는 길(readLayer 의 catch). 69MB 블록이면 128MiB 버퍼 안에서 끝나 그 길을 타지 않는다
  const s = doc.context.stream(oneBlockBomb(600_000), { Filter: ["FlateDecode", "ASCIIHexDecode"] });
  const memo = createStreamMemo();
  assert.throws(() => memo.decode(s), RangeError);
  const charged = memo.decoded;
  // 가운데 겹을 상한(64MiB) 근처에서 멈추고 멈춘 자리(상한 + 1 + 여유)를 청구한다
  assert.equal(charged, PRUNE_STREAM_BYTE_LIMIT + 1 + DECODE_GUARD_SLACK);
  assert.throws(() => memo.decode(s), /앞서 풀지 못한/);
  assert.equal(memo.decoded, charged); // 기억에서 꺼낸 실패는 세지 않는다
});
