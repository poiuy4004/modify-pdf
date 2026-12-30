// 과제 3 수정 4 의 훑기 — 신뢰할 수 없는 입력이 크기를 정하는 일 가운데 앞 회차까지 묶이지 않던 것들. 단언은 작업량(호출 수·예산·같은 객체)으로 한다.
// 고치기 전(2026-12-21 일회용 스크립트로 잼): 공유된 90KB /BaseFont × 1,000 은 3.1초, 공유된 Differences 긴 이름 256개(4KB) × 1,000 은 2.3초,
// 공유된 90KB /Ordering × 1,000 은 1.2초, bfrange 끝 값 하나 꼴의 8KB 목적값 × 65,536 칸은 폰트 하나로 힙 4GB 를 넘겨 프로세스가 죽었다,
// 서로 다른 없는 이름 CMap 5,000개는 로더 5,000번, 큰 ToUnicode 에서 codesFor 1,000번은 약 300ms(부를 때마다 표 전체를 훑음).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { createFontReader, fontReaderWork, type LineFont } from "./line-font.ts";
import { MAX_BF_RANGE_DST_BYTES, MAX_CMAP_NAMES, MAX_NAME_LENGTH } from "./line-font-limits.ts";
import { isCMapName, type CMapLoader } from "./line-cmap.ts";
import { parseToUnicode } from "./line-tounicode.ts";
import { readBinaryCMap } from "./line-bcmap.ts";
import { nodeCMaps, simpleFont, type0Font } from "./test-support/line-docs.ts";

const u1 = (code: number) => ({ code, bytes: 1 });
const u2 = (code: number) => ({ code, bytes: 2 });
const bytesOf = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const cmapOf = (...body: string[]): string =>
  ["/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def", ...body, "endcmap CMapName currentdict /CMap defineresource pop end end"].join("\n");

async function readMany(n: number, make: (c: PDFContext, i: number) => PDFRef): Promise<{ fonts: LineFont[]; asked: string[]; entries: number }> {
  const doc = await PDFDocument.create();
  const refs = Array.from({ length: n }, (_, i) => make(doc.context, i));
  const asked: string[] = [];
  const load: CMapLoader = (name) => (asked.push(name), nodeCMaps(name));
  const reader = createFontReader(doc.context, load);
  const fonts: LineFont[] = [];
  for (const r of refs) fonts.push(await reader.read(r));
  return { fonts, asked, entries: fontReaderWork(reader)!.entries };
}

/** 객체의 글자 풀기(decodeText·asBytes)를 부른 횟수를 센다 — 긴 이름·문자열은 길이만 보고 풀지 않아야 한다 */
function countDecodes(o: PDFObject): { readonly calls: number } {
  const box = { calls: 0 };
  const target = o as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const m of ["decodeText", "asBytes"]) {
    const original = target[m]!;
    target[m] = function (this: unknown, ...a: unknown[]) { box.calls++; return original.apply(this, a); };
  }
  return box;
}

const set = (c: PDFContext, ref: PDFRef, key: string, v: PDFObject): PDFRef => { c.lookup(ref, PDFDict).set(PDFName.of(key), v); return ref; };

test("공유된 긴 /BaseFont 이름(간접 객체)을 1,000개 폰트가 가리켜도 길이만 보고 풀지 않는다 — 이름은 없는 것으로", async () => {
  const long = PDFName.of("A".repeat(90_000));
  const watch = countDecodes(long);
  let ref: PDFRef | undefined;
  const r = await readMany(1000, (c) => set(c, simpleFont(c), "BaseFont", (ref ??= c.register(long))));
  assert.equal(watch.calls, 0);
  assert.ok(r.fonts.every((f) => f.baseName === "" && f.trouble === null));
  // 상한 안의 이름은 그대로 읽는다
  const ok = await readMany(1, (c) => set(c, simpleFont(c), "BaseFont", PDFName.of("B".repeat(MAX_NAME_LENGTH - 1))));
  assert.equal(ok.fonts[0]!.baseName, "B".repeat(MAX_NAME_LENGTH - 1));
});

test("공유된 Differences 의 긴 글리프 이름은 풀지 않고 모르는 글리프로 둔다(코드 세기는 그대로)", async () => {
  const longs = Array.from({ length: 256 }, (_, i) => PDFName.of(`uni${"0041".repeat(1000)}${i}`));
  const watches = longs.map(countDecodes);
  let enc: PDFRef | undefined;
  const r = await readMany(1000, (c) => set(c, simpleFont(c, { widths: null }), "Encoding", (enc ??= c.register(c.obj({
    Type: "Encoding", BaseEncoding: "WinAnsiEncoding", Differences: [0, ...longs.slice(0, 65), PDFName.of("B")],
  })))));
  assert.equal(watches.reduce((a, w) => a + w.calls, 0), 0);
  assert.ok(r.fonts.every((f) => f.text(u1(0)) === null && f.text(u1(65)) === "B" && f.text(u1(66)) === "B"));
});

test("공유된 긴 /Ordering 문자열을 1,000개 합성 폰트가 가리켜도 풀지 않는다 — UCS2 를 고르지 않는다", async () => {
  const long = PDFString.of("K".repeat(90_000));
  const watch = countDecodes(long);
  let ref: PDFRef | undefined;
  const r = await readMany(1000, (c) => {
    const font = type0Font(c, { ordering: ["Adobe", "Korea1", 1] });
    const kid = c.lookup(c.lookup(font, PDFDict).get(PDFName.of("DescendantFonts")), PDFArray).get(0);
    c.lookup(c.lookup(kid, PDFDict).get(PDFName.of("CIDSystemInfo")), PDFDict).set(PDFName.of("Ordering"), (ref ??= c.register(long)));
    return font;
  });
  assert.equal(watch.calls, 0);
  assert.deepEqual(r.asked, []);
  assert.ok(r.fonts.every((f) => f.text(u2(0x0021)) === null));
});

test("bfrange 끝 값 하나 꼴의 목적값이 상한보다 길면 그 표는 읽지 못한 것 — 칸마다 긴 글자열을 만들지 않는다", async () => {
  const tu = (dstBytes: number) => cmapOf("1 begincodespacerange <0000> <FFFF> endcodespacerange",
    `1 beginbfrange <0000> <FFFF> <${"00".repeat(dstBytes - 1)}41> endbfrange`);
  const over = await readMany(1, (c) => simpleFont(c, { toUnicode: tu(MAX_BF_RANGE_DST_BYTES + 1) }));
  assert.equal(over.fonts[0]!.text(u1(0)), null);
  assert.equal(over.entries, 1); // codespace 하나만 — 65,536 칸을 넣지 않았다
  const edge = parseToUnicode(bytesOf(tu(MAX_BF_RANGE_DST_BYTES)));
  assert.equal(edge.text(0, 2), `${"\u0000".repeat(MAX_BF_RANGE_DST_BYTES / 2 - 1)}A`);
});

test("서로 다른 없는 이름 CMap 5,000개 — 로더는 문서당 MAX_CMAP_NAMES 개 이름까지만, 같은 이름은 한 번만 받는다", async () => {
  const r = await readMany(5000, (c, i) => type0Font(c, { encoding: `NoSuch-${i % 2500}` }));
  assert.ok(r.fonts.every((f) => f.trouble === "cmap-unavailable"));
  assert.equal(r.asked.length, MAX_CMAP_NAMES);
  assert.equal(new Set(r.asked).size, r.asked.length);
});

test("usecmap 사슬의 바탕 CMap 도 로더에서 한 번만 받는다(V 셋이 같은 H 를 받음)", async () => {
  const r = await readMany(3, (c, i) => type0Font(c, { encoding: ["UniJIS-UCS2-V", "UniJIS-UCS2-HW-V", "UniJIS-UCS2-HW-H"][i]!, ordering: ["Adobe", "Japan1", 1] }));
  assert.ok(r.fonts.every((f) => f.trouble === null));
  assert.deepEqual([...r.asked].sort(), ["Adobe-Japan1-UCS2", "UniJIS-UCS2-H", "UniJIS-UCS2-HW-H", "UniJIS-UCS2-HW-V", "UniJIS-UCS2-V"]);
});

test("CMap 이름으로 타당하지 않은 꼴(경로 조각·URL 글자·긴 이름)은 로더로 흘러가지 않는다", async () => {
  const bad = ["../Adobe-Japan1-UCS2", "a/b", "a\\b", "a..b", "a%2Fb", "a?b", "a#b", "a b", `A${"x".repeat(64)}`, ".hidden", ""];
  for (const name of bad) assert.equal(isCMapName(name), false, name);
  const r = await readMany(bad.length, (c, i) => type0Font(c, { encoding: bad[i]! }));
  assert.deepEqual(r.asked, []);
  assert.ok(r.fonts.every((f) => f.trouble === "cmap-unavailable"));
  assert.ok(["KSCms-UHC-H", "Adobe-Korea1-UCS2", "78-EUC-H", "WP-Symbol", "UniJIS-UCS2-HW-V"].every(isCMapName));
});

test("codesFor 는 폰트마다 글자별로 한 번만 계산하고, ToUnicode 의 역방향 표는 표마다 한 번만 만든다", async () => {
  const big = cmapOf("1 begincodespacerange <0000> <FFFF> endcodespacerange", "1 beginbfrange <0000> <FFFF> <0041> endbfrange");
  const r = await readMany(2, (c, i) => (i === 0 ? simpleFont(c, { toUnicode: big }) : type0Font(c, { toUnicode: big })));
  const [simple, comp] = r.fonts as [LineFont, LineFont];
  const a = simple.codesFor("A");
  assert.deepEqual(a, [u1(0)]);
  assert.equal(simple.codesFor("A"), a); // 같은 배열 — 다시 훑지 않는다
  assert.equal(comp.codesFor("Ł"), comp.codesFor("Ł"));
  assert.deepEqual(comp.codesFor("Ł"), [u2(0x100)]);
  const tu = parseToUnicode(bytesOf(big));
  assert.equal(tu.codesOf("B"), tu.codesOf("B"));
  assert.deepEqual(tu.codesOf("B"), [u2(1)]);
});

test("이름으로 읽는 CMap 은 usecmap 으로 받는 바탕까지 넣는 대로 예산에 센다", async () => {
  // 예산은 넣은 항목과 codespace 범위를 센다
  const count = async (name: string) => { const t = readBinaryCMap((await nodeCMaps(name))!); return t.count + t.ranges; };
  const r = await readMany(1, (c) => type0Font(c, { encoding: "UniJIS-UCS2-V" }));
  assert.equal(r.fonts[0]!.trouble, null);
  assert.equal(r.entries, (await count("UniJIS-UCS2-V")) + (await count("UniJIS-UCS2-H")));
});

test("예산 경계에서 넘친 이름 CMap 도 그 이름만 읽지 못하고, 남은 예산에 드는 작은 표는 읽힌다", async () => {
  const rows = (n: number) => cmapOf("1 begincodespacerange <000000> <FFFFFF> endcodespacerange", `1 beginbfrange <000000> <${(n - 1).toString(16).padStart(6, "0")}> <0041> endbfrange`);
  // 131,000 × 4(+ codespace 4) = 524,004 → 남은 284. KSCms-UHC-H(수천 항목)는 넘치고, 2항목 ToUnicode 는 들어간다
  const r = await readMany(6, (c, i) => (i < 4 ? simpleFont(c, { toUnicode: rows(131_000) }) : i === 4 ? type0Font(c, { encoding: "KSCms-UHC-H" }) : simpleFont(c, { toUnicode: rows(2) })));
  assert.equal(r.fonts[4]!.trouble, "cmap-unavailable");
  assert.equal(r.fonts[5]!.text(u1(1)), "B");
  assert.deepEqual(r.asked, ["KSCms-UHC-H"]);
});
