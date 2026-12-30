// 처리 시간·메모리 상한(line-font-limits.ts) — 과제 3 검토 I3 의 재현(12.1초·10.7초)과 Minor 3(226MB)이 상한에 걸려 빨리 "모름"이 된다
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { MAX_CODESPACE_RANGES, MAX_W_SEGMENTS, MAX_W_VALUES } from "./line-font-limits.ts";
import { readLineFonts, simpleFont, type0Font } from "./test-support/line-docs.ts";

const u1 = (code: number) => ({ code, bytes: 1 });
const u2 = (code: number) => ({ code, bytes: 2 });
const bytesOf = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const hex4 = (n: number): string => n.toString(16).toUpperCase().padStart(4, "0");

/** 2바이트 codespace 범위 n 개와 cidrange 하나(<0000>~<FFFF> → CID 0~)인 내장 CMap 글 */
function cmapText(ranges: number): string {
  const rows: string[] = [];
  for (let i = 0; i < ranges; i++) rows.push(`<${hex4(i)}> <${hex4(i)}>`);
  return [
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def",
    `${ranges} begincodespacerange`, ...rows, "endcodespacerange",
    "1 begincidrange <0000> <FFFF> 0 endcidrange",
    "endcmap CMapName currentdict /CMap defineresource pop end end",
  ].join("\n");
}

/** /Encoding 을 내장 CMap 스트림으로 바꾼 합성 폰트 */
function withEmbeddedCMap(c: PDFContext, text: string): PDFRef {
  const ref = type0Font(c);
  c.lookup(ref, PDFDict).set(PDFName.of("Encoding"), c.register(c.stream(bytesOf(text))));
  return ref;
}

const timed = async <T>(run: () => Promise<T>): Promise<[T, number]> => {
  const t = performance.now();
  const out = await run();
  return [out, performance.now() - t];
};

test("/W 에 [0 65535 500] 을 3,000번 되풀이해도 펼치지 않아 빨리 읽고, 구간 수 상한을 넘으면 폭을 모른다", async (t) => {
  const repeat = (n: number) => Array.from({ length: n }, () => [0, 65535, 500]).flat();
  const [f, ms] = await timed(() => readLineFonts((c) => ({
    Many: type0Font(c, { w: repeat(3000) }),
    Over: type0Font(c, { w: repeat(MAX_W_SEGMENTS + 1) }),
  })));
  assert.equal(f.Many!.width(u2(40000)), 500);
  assert.equal(f.Over!.width(u2(40000)), null);
  assert.equal(f.Over!.text(u2(1)), null);
  t.diagnostic(`읽기 ${ms.toFixed(0)}ms`); // 고치기 전 3,000번 하나에 12.1초 — 시간은 단언하지 않는다(부하에 흔들린다)
});

test("/W 배열 꼴에 적힌 폭 수의 합이 상한을 넘으면 폭을 모른다", async () => {
  const half = new Array<number>(Math.ceil((MAX_W_VALUES + 1) / 2)).fill(400);
  const f = await readLineFonts((c) => ({ Over: type0Font(c, { w: [0, half, 0, half] }), Ok: type0Font(c, { w: [0, half] }) }));
  assert.equal(f.Ok!.width(u2(3)), 400);
  assert.equal(f.Over!.width(u2(3)), null);
});

test("codespace 범위가 상한을 넘는 내장 CMap 은 cmap-unavailable(400,000개 재현 포함)", async (t) => {
  const [f, ms] = await timed(() => readLineFonts((c) => ({
    Ok: withEmbeddedCMap(c, cmapText(MAX_CODESPACE_RANGES)),
    Over: withEmbeddedCMap(c, cmapText(MAX_CODESPACE_RANGES + 1)),
    Huge: withEmbeddedCMap(c, cmapText(400_000)), // 5.6MB — 스트림 상한(CMAP_STREAM_LIMIT)에서 먼저 걸린다
  })));
  assert.equal(f.Ok!.trouble, null);
  assert.deepEqual(f.Ok!.split(Uint8Array.of(0, 5)), [u2(5)]);
  assert.equal(f.Over!.trouble, "cmap-unavailable");
  assert.equal(f.Huge!.trouble, "cmap-unavailable");
  assert.equal(f.Huge!.split(Uint8Array.of(0, 5)), null);
  t.diagnostic(`읽기 ${ms.toFixed(0)}ms`); // 고치기 전 2,000 코드를 나누는 데 10.7초
});

test("항목 2^20 개짜리 bfrange 한 줄의 ToUnicode 는 표 상한에 걸려 읽지 못한 것(인코딩으로 대신 읽지 않는다)", async (t) => {
  const tu = (end: string) => [
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def",
    "1 begincodespacerange <00000000> <FFFFFFFF> endcodespacerange",
    `1 beginbfrange <00000000> <${end}> <0041> endbfrange`,
    "endcmap CMapName currentdict /CMap defineresource pop end end",
  ].join("\n");
  const [f, ms] = await timed(() => readLineFonts((c) => ({ F: simpleFont(c, { toUnicode: tu("000FFFFF") }), Small: simpleFont(c, { toUnicode: tu("000000FF") }) })));
  assert.equal(f.Small!.text(u1(0)), "A"); // 같은 꼴이 작으면 읽힌다
  assert.equal(f.F!.text(u1(0)), null);
  assert.equal(f.F!.text(u1(65)), null);
  assert.deepEqual(f.F!.codesFor("A"), []);
  t.diagnostic(`읽기 ${ms.toFixed(0)}ms`);
});

test("읽는 쪽 전체의 항목 예산을 넘은 ToUnicode 는 읽지 못한 것 — 표마다 상한 안이어도 폰트가 쌓이면 걸린다", async () => {
  const big = [
    "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def",
    "1 begincodespacerange <0000> <FFFF> endcodespacerange",
    "1 beginbfrange <0000> <EFFF> <4E00> endbfrange", // 61,440 항목
    "endcmap CMapName currentdict /CMap defineresource pop end end",
  ].join("\n");
  const keys = Array.from({ length: 9 }, (_, i) => `F${i + 1}`);
  const f = await readLineFonts((c) => Object.fromEntries(keys.map((k) => [k, type0Font(c, { toUnicode: big })])));
  const read = keys.map((k) => f[k]!.text(u2(1)));
  assert.deepEqual(read, [...new Array(8).fill("丁"), null]); // MAX_READER_ENTRIES(2^19 = 524,288) 안에 여덟까지
});
