// 폰트 읽기의 스트림 풀기 예산(과제 3 재검토 3 Important 1, 수정 4 훑기) — 예산이 바닥나면 풀지 않고, 여러 겹 필터의 가운데 겹도
// 남은 예산까지만 풀며, 압축 블록 하나가 상한과 무관하게 끝까지 풀리지 않는다. 단언은 벽시계가 아니라 **실제로 푼 양**으로 한다:
// 설치본 pdf-lib 의 풀개(DecodeStream)가 결과 버퍼를 늘리는 ensureBuffer 를 시험 동안만 감싸, 풀개마다 잡은 버퍼 크기와 풀개 수를 센다
// (설치본 2.11.1 es/core/streams/DecodeStream.js — 풀어낸 바이트는 모두 이 버퍼에 쓰이고, 버퍼는 요청의 2의 거듭제곱으로 자란다).
// 고치기 전(재검토 3): 두 겹 [Flate ASCIIHex] 가운데 4MiB × 1,000 은 3.55초·실제 약 4GB, 한 겹 Flate × 1,000 은 1.44초.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { createFontReader, fontReaderWork, type LineFont } from "./line-font.ts";
import { CMAP_STREAM_LIMIT, MAX_READER_DECODED_BYTES } from "./line-font-limits.ts";
import { DECODE_GUARD_SLACK } from "./scan-decode.ts";
import { nodeCMaps, simpleFont } from "./test-support/line-docs.ts";
import { oneBlockBomb, watchDecoders, type Decoded } from "./test-support/decode-bombs.ts";

const u1 = (code: number) => ({ code, bytes: 1 });
const bytesOf = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const cmapOf = (...body: string[]): string =>
  ["/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def", ...body, "endcmap CMapName currentdict /CMap defineresource pop end end"].join("\n");

async function readWatched(n: number, make: (c: PDFContext, i: number) => PDFRef): Promise<{ fonts: LineFont[]; decoded: Decoded; bytes: number }> {
  const doc = await PDFDocument.create();
  const refs = Array.from({ length: n }, (_, i) => make(doc.context, i));
  const reader = createFontReader(doc.context, nodeCMaps);
  const stop = watchDecoders(doc.context);
  const fonts: LineFont[] = [];
  let decoded: Decoded;
  try {
    for (const r of refs) fonts.push(await reader.read(r));
  } finally {
    decoded = stop();
  }
  return { fonts, decoded, bytes: fontReaderWork(reader)!.bytes };
}

const withToUnicode = (c: PDFContext, data: Uint8Array, filter: string | string[]): PDFRef => {
  const ref = simpleFont(c);
  c.lookup(ref, PDFDict).set(PDFName.of("ToUnicode"), c.register(c.stream(data, { Filter: filter })));
  return ref;
};

/** 풀개 하나가 상한까지 풀 때 잡을 수 있는 버퍼(요청의 2의 거듭제곱 — 많아야 두 배) */
const heldFor = (bytes: number): number => 2 * (bytes + 1 + DECODE_GUARD_SLACK);

test("두 겹 [Flate ASCIIHex] 의 가운데 겹 4MiB × 1,000 — 바이트 예산이 바닥나면 더 풀지 않는다(실제로 푼 양이 예산 + 스트림 하나에 묶인다)", async (t) => {
  const middle = deflateSync(bytesOf(`${"0".repeat(4 * 1024 * 1024 - 8)}>`)); // 가운데 겹 4MiB(수 KB 로 압축), 마지막 겹 2MiB 의 0
  const r = await readWatched(1000, (c) => withToUnicode(c, middle, ["FlateDecode", "ASCIIHexDecode"]));
  t.diagnostic(`풀개 ${r.decoded.decoders}개, 버퍼 합 ${r.decoded.held}, 예산 사용 ${r.bytes}`);
  // 첫 폰트는 다 풀려 항목 없는 CMap(없는 것으로 — 인코딩으로 읽힌다), 그 뒤는 예산이 바닥나 풀지 않고 bad
  assert.equal(r.fonts[0]!.text(u1(0x41)), "A");
  assert.ok(r.fonts.slice(1).every((f) => f.text(u1(0x41)) === null));
  assert.equal(r.bytes, MAX_READER_DECODED_BYTES);
  // 고치기 전: 풀개 2,000개·버퍼 합 수 GB(폰트마다 가운데 겹 4MiB)
  assert.ok(r.decoded.decoders <= 4, `풀개 ${r.decoded.decoders}`);
  assert.ok(r.decoded.held <= heldFor(MAX_READER_DECODED_BYTES) + heldFor(CMAP_STREAM_LIMIT), `버퍼 합 ${r.decoded.held}`);
});

test("한 겹 Flate(풀면 스트림 상한 가까이) × 1,000 — 예산이 0 이 되면 풀개를 만들지도 않는다", async (t) => {
  const big = cmapOf("1 begincodespacerange <00> <FF> endcodespacerange", "1 beginbfchar <41> <0058> endbfchar");
  const packed = deflateSync(bytesOf(big.replace("endcmap", `${" ".repeat(CMAP_STREAM_LIMIT - 1024 - big.length)}endcmap`)));
  const r = await readWatched(1000, (c) => withToUnicode(c, packed, "FlateDecode"));
  t.diagnostic(`풀개 ${r.decoded.decoders}개, 버퍼 합 ${r.decoded.held}`);
  const ok = r.fonts.filter((f) => f.text(u1(0x41)) === "X").length;
  assert.equal(ok, Math.floor(MAX_READER_DECODED_BYTES / (CMAP_STREAM_LIMIT - 1024)));
  assert.equal(r.bytes, MAX_READER_DECODED_BYTES);
  // 읽힌 것 + 남은 예산 조각을 풀다 멈춘 것 하나까지만 — 고치기 전에는 1,000개
  assert.ok(r.decoded.decoders <= ok + 1, `풀개 ${r.decoded.decoders}`);
  assert.ok(r.decoded.held <= heldFor(MAX_READER_DECODED_BYTES) + heldFor(CMAP_STREAM_LIMIT), `버퍼 합 ${r.decoded.held}`);
});

test("압축 블록 하나가 스트림 상한보다 크게 풀려도 상한 근처에서 멈춘다(65KB → 10MB 블록)", async (t) => {
  const bomb = oneBlockBomb(40_000); // 65,005바이트 → 10,320,001바이트, 블록 하나
  const r = await readWatched(3, (c) => withToUnicode(c, bomb, "FlateDecode"));
  t.diagnostic(`풀개 ${r.decoded.decoders}개, 버퍼 합 ${r.decoded.held}, 예산 사용 ${r.bytes}`);
  assert.ok(r.fonts.every((f) => f.text(u1(0x41)) === null)); // 너무 크다 — 읽지 못함
  // 고치기 전: 풀개마다 블록 전체(16MiB 버퍼)
  assert.ok(r.decoded.held <= 2 * heldFor(CMAP_STREAM_LIMIT), `버퍼 합 ${r.decoded.held}`);
  assert.equal(r.bytes, MAX_READER_DECODED_BYTES); // 멈춘 자리까지 쓴 것으로 센다 — 둘째에서 바닥, 셋째는 풀지 않는다
});

test("가운데 겹은 남은 예산까지만 푼다 — 앞 스트림이 예산 절반을 쓴 뒤의 두 겹 스트림(가운데 6MiB)", async (t) => {
  const big = cmapOf("1 begincodespacerange <00> <FF> endcodespacerange", "1 beginbfchar <41> <0058> endbfchar");
  const half = deflateSync(bytesOf(big.replace("endcmap", `${" ".repeat(CMAP_STREAM_LIMIT - 1024 - big.length)}endcmap`)));
  const middle = deflateSync(bytesOf(`${"0".repeat(6 * 1024 * 1024)}>`));
  const r = await readWatched(2, (c, i) => (i === 0 ? withToUnicode(c, half, "FlateDecode") : withToUnicode(c, middle, ["FlateDecode", "ASCIIHexDecode"])));
  t.diagnostic(`풀개 ${r.decoded.decoders}개, 버퍼 합 ${r.decoded.held}, 예산 사용 ${r.bytes}`);
  assert.equal(r.fonts[0]!.text(u1(0x41)), "X");
  assert.equal(r.fonts[1]!.text(u1(0x41)), null);
  // 앞 스트림(2MiB 남짓) + 가운데 겹은 남은 약 2MiB 에서 멈춤. 가운데 겹을 원본 상한(4MiB)까지 풀면 버퍼가 두 배가 된다
  assert.ok(r.decoded.held <= 2 * (MAX_READER_DECODED_BYTES + 2 * (1 + DECODE_GUARD_SLACK)), `버퍼 합 ${r.decoded.held}`);
  assert.equal(r.bytes, MAX_READER_DECODED_BYTES);
});
