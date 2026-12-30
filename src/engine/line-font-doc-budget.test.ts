// 문서 단위 작업량(과제 3 재검토 Important 1, 재검토 2 Important 1·2) — 폰트를 여럿으로 나누거나 같은 객체를 공유하거나 실패하는 표를
// 되풀이해 일을 곱하는 재현이 예산에 묶인다. 단언은 벽시계가 아니라 읽는 쪽이 한 일(fontReaderWork: 표에 넣은 항목, 푼 바이트, 읽은 칸)과
// 로더 호출로 한다. 시간은 진단(t.diagnostic)으로만 남긴다.
// 고치기 전(재검토) 시간: 폰트 50개 × 2^17−1 bfrange 12.6초 / 같은 스트림 공유 9.4초 / 공유 /Widths 1M × 200 6.9초 / 공유 Differences 1M 4.2초 /
// 실패하는 ToUnicode 1,000개 9.4초 / 실패하는 내장 CMap 1,000개 5.2초 / 내장 CMap + /UseCMap 스트림 사슬 50개 563ms.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFArray, PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { createFontReader, fontReaderWork, type LineFont } from "./line-font.ts";
import { CMAP_STREAM_LIMIT, MAX_READER_DECODED_BYTES, MAX_READER_ENTRIES } from "./line-font-limits.ts";
import type { CMapLoader } from "./line-cmap.ts";
import { nodeCMaps, simpleFont, type0Font } from "./test-support/line-docs.ts";

const u1 = (code: number) => ({ code, bytes: 1 });
const bytesOf = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const cmapOf = (...body: string[]): string =>
  ["/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def", ...body, "endcmap CMapName currentdict /CMap defineresource pop end end"].join("\n");

/** 2^17−1 항목 bfrange 한 줄 + codespace 하나 = 예산 2^17. 넷이면 예산(2^19)이 꼭 바닥난다 */
const HUGE_TU = cmapOf("1 begincodespacerange <000000> <FFFFFF> endcodespacerange", "1 beginbfrange <000000> <01FFFE> <0041> endbfrange");
/** 같은 표 뒤에 한 줄 더 — 표 상한(2^17)을 넘어 늘 실패한다(재검토 2 의 C) */
const FAILING_TU = cmapOf("1 begincodespacerange <000000> <FFFFFF> endcodespacerange", "1 beginbfrange <000000> <01FFFE> <0041> endbfrange", "1 beginbfchar <FFFFFF> <0042> endbfchar", "1 beginbfchar <FFFFFE> <0042> endbfchar");
const BIG_CMAP = cmapOf("1 begincodespacerange <000000> <FFFFFF> endcodespacerange", "1 begincidrange <000000> <01FFFE> 1 endcidrange");

interface Run { fonts: LineFont[]; ms: number; work: { entries: number; bytes: number; cells: number }; asked: string[] }

/** 폰트 n 개를 만들고(쓰고 다시 읽지 않는다) 한 읽는 쪽으로 모두 읽는다 — 읽는 쪽이 한 일과 로더가 받은 이름 */
async function readMany(n: number, make: (c: PDFContext, i: number) => PDFRef): Promise<Run> {
  const doc = await PDFDocument.create();
  const refs = Array.from({ length: n }, (_, i) => make(doc.context, i));
  const asked: string[] = [];
  const load: CMapLoader = (name) => (asked.push(name), nodeCMaps(name));
  const reader = createFontReader(doc.context, load);
  const t = performance.now();
  const fonts: LineFont[] = [];
  for (const r of refs) fonts.push(await reader.read(r));
  return { fonts, ms: performance.now() - t, work: fontReaderWork(reader)!, asked };
}

const setKey = (c: PDFContext, ref: PDFRef, key: string, value: PDFRef | PDFName): PDFRef => {
  c.lookup(ref, PDFDict).set(PDFName.of(key), value);
  return ref;
};

test("폰트 200개가 저마다 큰 ToUnicode 를 가져도 예산을 넣는 대로 세어, 바닥난 뒤의 폰트는 첫 항목에서 읽지 못함이 된다", async (t) => {
  const r = await readMany(200, (c) => simpleFont(c, { toUnicode: HUGE_TU }));
  t.diagnostic(`읽기 ${r.ms.toFixed(0)}ms, 항목 ${r.work.entries}`);
  assert.equal(r.fonts.filter((f) => f.text(u1(0)) === "A").length, 4);
  assert.ok(r.fonts.slice(4).every((f) => f.text(u1(0)) === null && f.codesFor("A").length === 0));
  assert.equal(r.work.entries, MAX_READER_ENTRIES); // 넷이 꼭 다 쓰고, 나머지 196개는 하나도 넣지 못했다
});

test("표 상한에서 늘 실패하는 ToUnicode 1,000개도 넣은 항목만큼 예산을 쓴다(재검토 2 의 C)", async (t) => {
  const r = await readMany(1000, (c) => simpleFont(c, { toUnicode: FAILING_TU }));
  t.diagnostic(`읽기 ${r.ms.toFixed(0)}ms, 항목 ${r.work.entries}, 바이트 ${r.work.bytes}`);
  assert.ok(r.fonts.every((f) => f.text(u1(0)) === null));
  // 넣은 항목 = 쓴 예산(넣기 전에 센다). 셋은 표 상한까지 넣고 실패(2^17 + codespace 1), 넷째는 큰 줄이 남은 예산을 넘어 펼치지 않고 실패,
  // 그 뒤 996개는 codespace 하나만 넣고 큰 줄에서 멈춘다 — 넘친 줄은 펼치지 않으므로 예산을 바닥내지 않아도 일은 묶인다(수정 4)
  assert.equal(r.work.entries, 3 * ((1 << 17) + 1) + 1 + 996);
  assert.ok(r.work.entries <= MAX_READER_ENTRIES);
});

test("넘친 표 하나만 버린다 — 예산 경계에서 넘친 표 뒤에도 남은 예산에 드는 작은 표는 읽힌다(재검토 3 Minor 3)", async () => {
  const rows = (n: number) => cmapOf("1 begincodespacerange <000000> <FFFFFF> endcodespacerange", `1 beginbfrange <000000> <${(n - 1).toString(16).padStart(6, "0")}> <0041> endbfrange`);
  // 131,000 항목 넷(+ codespace 넷) = 524,004 → 남은 예산 284. 1,000 항목 표는 넘치고, 2항목 표(codespace 포함 3)는 들어간다
  const r = await readMany(6, (c, i) => simpleFont(c, { toUnicode: i < 4 ? rows(131_000) : i === 4 ? rows(1000) : rows(2) }));
  assert.ok(r.fonts.slice(0, 4).every((f) => f.text(u1(0)) === "A"));
  assert.equal(r.fonts[4]!.text(u1(0)), null);
  assert.equal(r.fonts[5]!.text(u1(1)), "B");
  assert.equal(r.work.entries, 4 * 131_001 + 1 + 3);
});

test("받을 CMap 이 없어 실패하는 내장 CMap 1,000개도 예산을 쓴다(재검토 2 의 G) — 없는 이름은 로더가 한 번만 받는다", async (t) => {
  const r = await readMany(1000, (c) => {
    return setKey(c, type0Font(c), "Encoding", c.register(c.stream(bytesOf(BIG_CMAP), { UseCMap: "No-Such-CMap" })));
  });
  t.diagnostic(`읽기 ${r.ms.toFixed(0)}ms, 항목 ${r.work.entries}`);
  assert.ok(r.fonts.every((f) => f.trouble === "cmap-unavailable"));
  assert.equal(r.work.entries, MAX_READER_ENTRIES);
  assert.deepEqual(r.asked, ["No-Such-CMap"]);
});

test("내장 CMap + /UseCMap 스트림 사슬 50개도 두 표 모두 예산을 쓴다(재검토 2 의 H)", async (t) => {
  const r = await readMany(50, (c) => {
    const inner = c.register(c.stream(bytesOf(BIG_CMAP), { UseCMap: c.register(c.stream(bytesOf(BIG_CMAP))) })); // 2단 — 1단까지만 따라간다
    return setKey(c, type0Font(c), "Encoding", c.register(c.stream(bytesOf(BIG_CMAP), { UseCMap: inner })));
  });
  t.diagnostic(`읽기 ${r.ms.toFixed(0)}ms, 항목 ${r.work.entries}`);
  assert.ok(r.fonts.every((f) => f.trouble === "cmap-unavailable"));
  assert.equal(r.work.entries, MAX_READER_ENTRIES);
});

test("작게 압축되어 크게 풀리는 ToUnicode 를 폰트마다 두어도 푼 바이트가 바이트 예산에 묶인다", async (t) => {
  // 풀면 스트림 상한 바로 아래(공백으로 채운 2MiB − 1KB) — 압축하면 수 KB
  const big = cmapOf("1 begincodespacerange <00> <FF> endcodespacerange", "1 beginbfchar <41> <0058> endbfchar");
  const padded = big.replace("endcmap", " ".repeat(CMAP_STREAM_LIMIT - 1024 - big.length) + "endcmap");
  const packed = deflateSync(bytesOf(padded));
  const r = await readMany(100, (c) => setKey(c, simpleFont(c), "ToUnicode", c.register(c.stream(packed, { Filter: "FlateDecode" }))));
  t.diagnostic(`읽기 ${r.ms.toFixed(0)}ms, 바이트 ${r.work.bytes}, 압축 ${packed.length}`);
  const ok = r.fonts.filter((f) => f.text(u1(0x41)) === "X").length;
  assert.equal(ok, Math.floor(MAX_READER_DECODED_BYTES / padded.length)); // 예산(4MiB)에 드는 둘까지 — 그 뒤는 풀지도 않고 bad
  assert.ok(r.fonts.slice(ok).every((f) => f.text(u1(0x41)) === null));
  assert.ok(r.work.bytes <= MAX_READER_DECODED_BYTES);
});

test("같은 ToUnicode 스트림을 50개 폰트가 가리키면 한 번만 읽고 예산도 한 번만 쓴다", async () => {
  let tu: PDFRef | undefined;
  const r = await readMany(50, (c) => setKey(c, simpleFont(c), "ToUnicode", (tu ??= c.register(c.stream(bytesOf(HUGE_TU))))));
  assert.ok(r.fonts.every((f) => f.text(u1(0)) === "A"));
  assert.equal(r.work.entries, 1 << 17);
  assert.equal(r.work.bytes, HUGE_TU.length);
});

test("공유된 /Widths 1,000,000개를 200개 폰트가 가리켜도 코드 자리(256칸)만 읽는다", async (t) => {
  let widths: PDFRef | undefined;
  let gets = 0; // 배열에서 실제로 꺼낸 칸(PDFArray.get 호출) — 다 읽은 뒤 자르는 구현을 잡는다(재검토 3 Minor 1)
  const r = await readMany(200, (c) =>
    setKey(c, simpleFont(c, { first: 0, last: 999_999, widths: [] }), "Widths", (widths ??= (() => {
      const arr = c.obj(new Array<number>(1_000_000).fill(600));
      const get = arr.get.bind(arr);
      arr.get = (i: number) => (gets++, get(i));
      return c.register(arr);
    })())));
  t.diagnostic(`읽기 ${r.ms.toFixed(0)}ms, 칸 ${r.work.cells}`);
  assert.ok(r.fonts.every((f) => f.width(u1(255)) === 600 && f.width(u1(65)) === 600));
  assert.equal(gets, 256 * 200);
  assert.equal(r.work.cells, 256 * 200);
});

test("공유된 Differences 이름 1,000,000개는 길이 상한에 걸려 이름표를 모른다(한 칸도 훑지 않는다)", async () => {
  let enc: PDFRef | undefined;
  const r = await readMany(200, (c) => setKey(c, simpleFont(c, { widths: null }), "Encoding", (enc ??= c.register(c.obj({
    Type: "Encoding", BaseEncoding: "WinAnsiEncoding", Differences: [0, ...new Array<string>(1_000_000).fill("A")],
  })))));
  assert.ok(r.fonts.every((f) => f.text(u1(66)) === null && f.codesFor("B").length === 0));
  assert.equal(r.work.cells, 0);
});

test("공유된 Differences 는 한 번만 읽는다", async () => {
  let enc: PDFRef | undefined;
  const r = await readMany(200, (c) => setKey(c, simpleFont(c, { widths: null }), "Encoding", (enc ??= c.register(c.obj({
    Type: "Encoding", BaseEncoding: "WinAnsiEncoding", Differences: [65, "B", "C"],
  })))));
  assert.ok(r.fonts.every((f) => f.text(u1(65)) === "B"));
  assert.equal(r.work.cells, 3);
});

test("내장 인코딩 CMap 도 예산을 넣는 대로 센다 — 폰트 500개 × cidrange 2^17−1", async (t) => {
  const r = await readMany(500, (c) => setKey(c, type0Font(c), "Encoding", c.register(c.stream(bytesOf(BIG_CMAP)))));
  t.diagnostic(`읽기 ${r.ms.toFixed(0)}ms`);
  assert.equal(r.fonts.filter((f) => f.trouble === null).length, 4);
  assert.ok(r.fonts.slice(4).every((f) => f.trouble === "cmap-unavailable"));
  assert.equal(r.work.entries, MAX_READER_ENTRIES);
});

test("같은 내장 인코딩 CMap 스트림을 200개 폰트가 가리키면 한 번만 읽는다(예산도 한 번)", async () => {
  let enc: PDFRef | undefined;
  const r = await readMany(200, (c) => setKey(c, type0Font(c), "Encoding", (enc ??= c.register(c.stream(bytesOf(BIG_CMAP))))));
  assert.ok(r.fonts.every((f) => f.trouble === null));
  assert.equal(r.work.entries, 1 << 17);
});

test("예산이 바닥난 뒤에는 이름으로 부르는 CMap 을 로더에서 읽지도 않는다", async () => {
  const r = await readMany(5, (c, i) => (i < 4 ? simpleFont(c, { toUnicode: HUGE_TU }) : type0Font(c, { encoding: "KSCms-UHC-H", ordering: ["Adobe", "Korea1", 1] })));
  assert.ok(r.fonts.slice(0, 4).every((f) => f.text(u1(0)) === "A"));
  assert.equal(r.fonts[4]!.trouble, "cmap-unavailable");
  assert.deepEqual(r.asked, []);
});

test("공유된 /W 를 500개 폰트가 가리켜도 한 번만 읽는다", async () => {
  let w: PDFRef | undefined;
  const r = await readMany(500, (c) => {
    const ref = type0Font(c);
    const kid = c.lookup(c.lookup(ref, PDFDict).get(PDFName.of("DescendantFonts")), PDFArray).get(0);
    c.lookup(kid, PDFDict).set(PDFName.of("W"), (w ??= c.register(c.obj([0, new Array<number>((1 << 17) - 1).fill(300)]))));
    return ref;
  });
  assert.ok(r.fonts.every((f) => f.width({ code: 77, bytes: 2 }) === 300));
  assert.equal(r.work.cells, 2); // /W 바깥 원소 2개를 한 번
});
