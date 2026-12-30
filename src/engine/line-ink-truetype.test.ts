// 4단계 B 과제 12b 수정 1: 단순 TrueType 의 잉크 — PDF.js 6.5.438 과 같은 글리프 번호(코드 → 이름 → AGL → 처음 (3,1) 표)일 때만.
// 시험 문서는 나눔 펜을 부분 글꼴로 줄이고 cmap 을 손으로 붙인 것(test-support/truetype-docs.ts). 폭은 100(→ 20pt 에서 2pt)으로 좁게 두어
// 둘째 글자의 윤곽 오른쪽이 줄 상자 밖으로 나가게 한다: 둘째 원점 102, 나눔 펜 오른쪽 a 347 · b 308 · g 310(1/1000) → 108.94 · 108.16 · 108.2.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { groupLines, type Line } from "./line-group.ts";
import { readPage } from "./test-support/line-docs.ts";
import { boxPixels, inkPixels, pixelsInside } from "./test-support/ink-docs.ts";
import { penSubset, simpleTrueTypeDoc, type CmapRecord } from "./test-support/truetype-docs.ts";
import { rasterPage } from "./test-support/pdfjs-raster.ts";
import { readCmap31 } from "./line-font-cmap31.ts";
import { unicodeOfGlyphName } from "./line-font-truetype.ts";

const pen = penSubset("abg");
const G = (c: string): number => pen.gid.get(c)!;
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6;
/** 유니코드 → 글자의 글리프 번호 */
const map = (pairs: Record<number, string>): ReadonlyMap<number, number> => new Map(Object.entries(pairs).map(([u, c]) => [Number(u), G(c)]));
const R31 = (pairs: Record<number, string>): CmapRecord => ({ pid: 3, eid: 1, map: map(pairs) });
const BASIC = [R31({ 0x61: "a", 0x62: "b", 0x67: "g" })];
const WIN = "/WinAnsiEncoding";

async function lineOf(content: string, opts: Parameters<typeof simpleTrueTypeDoc>[2]): Promise<{ line: Line; bytes: Uint8Array }> {
  const bytes = await simpleTrueTypeDoc(pen.bytes, `BT /F1 20 Tf 100 700 Td ${content} Tj ET`, opts);
  const [line] = groupLines((await readPage(await PDFDocument.load(bytes, { updateMetadata: false })))!);
  return { line: line!, bytes };
}

/** PDF.js 가 그린 잉크 ⊆ ink, box 는 덮지 못한다 */
async function pdfjsInside(bytes: Uint8Array, line: Line): Promise<void> {
  const r = await rasterPage(bytes, 1, 4);
  const drawn = inkPixels(r)!;
  assert.ok(drawn !== null);
  assert.equal(pixelsInside(drawn, boxPixels(r, line.ink)), true, `PDF.js ${drawn} · ink ${boxPixels(r, line.ink)}`);
  assert.equal(pixelsInside(drawn, boxPixels(r, line.box)), false, "box 는 둘째 글자의 윤곽을 덮지 못한다");
}

test("WinAnsi: 코드 → 이름 → 유니코드 → (3,1) 번호의 윤곽(정확값, PDF.js 잉크 ⊆ ink)", async () => {
  const { line, bytes } = await lineOf("(ab)", { cmap: BASIC, encoding: WIN });
  assert.equal(line.inkKnown, true);
  assert.ok(near(line.box[2], 104), `box ${line.box[2]}`);
  assert.ok(near(line.ink[2], 108.16), `ink ${line.ink[2]}`);
  await pdfjsInside(bytes, line);
});

test("(3,1) 표는 처음 만난 것 — 앞의 (0,3)·뒤의 (3,1) 은 보지 않는다(PDF.js readCmapTable 의 canBreak)", async () => {
  const cmap = [{ pid: 0, eid: 3, map: map({ 0x61: "a", 0x62: "g" }) }, R31({ 0x61: "a", 0x62: "b" }), R31({ 0x61: "a", 0x62: "a" })];
  const { line, bytes } = await lineOf("(ab)", { cmap, encoding: WIN });
  assert.ok(near(line.ink[2], 108.16), `ink ${line.ink[2]} — 둘째 (3,1) 이면 108.94, (0,3) 이면 108.2`);
  await pdfjsInside(bytes, line);
});

test("Differences 가 이름을 덮고, uniXXXX·uXXXX 이름은 글리프 목록의 값으로 되찾는다", async () => {
  for (const enc of ["<< /BaseEncoding /WinAnsiEncoding /Differences [98 /a] >>", "<< /Differences [98 /uni0061] >>", "<< /Differences [98 /u0061] >>"]) {
    const { line, bytes } = await lineOf("(ab)", { cmap: BASIC, encoding: enc });
    assert.equal(line.inkKnown, true, enc);
    assert.ok(near(line.ink[2], 108.94), `${enc}: ink ${line.ink[2]}`);
    await pdfjsInside(bytes, line);
  }
});

test("이름 인코딩 없이 Differences 만이면 나머지 코드는 StandardEncoding 이름(기본 인코딩 WinAnsi 가 아니다)", async () => {
  // 코드 0xA4: Standard "fraction"(U+2044) → b, WinAnsi 였다면 "currency"(U+00A4) → a
  const cmap = [R31({ 0x61: "a", 0x2044: "b", 0xa4: "a" })];
  const { line, bytes } = await lineOf("(a\\244)", { cmap, encoding: "<< /Differences [65 /A] >>" });
  assert.equal(line.inkKnown, true);
  assert.ok(near(line.ink[2], 108.16), `ink ${line.ink[2]}`);
  await pdfjsInside(bytes, line);
});

test("모름: 목록에 없는 이름·(3,1) 에 없는 글자·Symbolic·인코딩 없음·Standard 이름뿐·(3,1) 표 없음", async () => {
  const cases: [string, string, Parameters<typeof simpleTrueTypeDoc>[2]][] = [
    ["이름 foo", "(ab)", { cmap: BASIC, encoding: "<< /BaseEncoding /WinAnsiEncoding /Differences [98 /foo] >>" }],
    ["c 대응 없음", "(ac)", { cmap: BASIC, encoding: WIN }],
    ["Symbolic", "(ab)", { cmap: BASIC, encoding: WIN, flags: 4 }],
    ["인코딩 없음", "(ab)", { cmap: BASIC }],
    ["Standard 이름", "(ab)", { cmap: BASIC, encoding: "/StandardEncoding" }],
    ["(3,0) 만", "(ab)", { cmap: [{ pid: 3, eid: 0, map: map({ 0x61: "a", 0x62: "b" }) }], encoding: WIN }],
  ];
  for (const [what, content, opts] of cases) {
    const { line } = await lineOf(content, opts);
    assert.equal(line.inkKnown, false, what);
  }
});

test("unicodeOfGlyphName: 목록 → uni(7자)·u(5~7자) 대문자 16진이 목록의 값일 때만", () => {
  assert.equal(unicodeOfGlyphName("a"), 0x61);
  assert.equal(unicodeOfGlyphName("uni0061"), 0x61);
  assert.equal(unicodeOfGlyphName("u0061"), 0x61);
  assert.equal(unicodeOfGlyphName("uni00e9"), null); // 소문자
  assert.equal(unicodeOfGlyphName("uniE000"), null); // 목록에 없는 값
  assert.equal(unicodeOfGlyphName("union"), 0x222a); // 목록의 이름이 먼저
  assert.equal(unicodeOfGlyphName("unicorn"), null);
  assert.equal(unicodeOfGlyphName("u0041X"), 0x41); // PDF.js 처럼 parseInt 가 읽을 수 있는 데까지(0x41 — 목록의 A)
  assert.equal(unicodeOfGlyphName("u0041x"), null); // 소문자
  assert.equal(unicodeOfGlyphName("foo"), null);
});

/** 손으로 짠 sfnt: 'cmap' 표 하나(자리 28) */
function sfntWithCmap(cmap: number[]): Uint8Array {
  const head = [0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, ..."cmap".split("").map((c) => c.charCodeAt(0)), 0, 0, 0, 0, 0, 0, 0, 28, 0, 0, (cmap.length >> 8) & 255, cmap.length & 255];
  return Uint8Array.from([...head, ...cmap]);
}
const w = (v: number): number[] => [(v >> 8) & 255, v & 255];

test("readCmap31: 형식 0·6·4(idRangeOffset 표 포함), 파일 밖이면 모름", () => {
  const rec = (sub: number[]): number[] => [...w(0), ...w(1), ...w(3), ...w(1), 0, 0, 0, 12, ...sub];
  // 형식 0: 코드 0x41 → 7, 번호 0 은 대응 없음
  const f0 = new Array(256).fill(0);
  f0[0x41] = 7;
  const c0 = readCmap31(sfntWithCmap(rec([...w(0), ...w(262), ...w(0), ...f0])))!;
  assert.deepEqual([c0(0x41), c0(0x42)], [7, null]);
  // 형식 6: firstCode 0x30, 3개
  const c6 = readCmap31(sfntWithCmap(rec([...w(6), ...w(16), ...w(0), ...w(0x30), ...w(3), ...w(5), ...w(6), ...w(0)])))!;
  assert.deepEqual([c6(0x2f), c6(0x30), c6(0x32), c6(0x33)], [null, 5, 0, null]);
  // 형식 4: 구간 [0x41,0x42] idRangeOffset → offsets [9, 0], idDelta 1 · 구간 [0x41,0x41](겹침 — 앞 구간이 이긴다) · 0xFFFF
  const seg = { end: [0x42, 0x41, 0xffff], start: [0x41, 0x41, 0xffff], delta: [1, 50, 1], range: [6, 0, 0] };
  const f4 = [...w(4), ...w(0), ...w(0), ...w(6), 0, 0, 0, 0, 0, 0, ...seg.end.flatMap(w), 0, 0, ...seg.start.flatMap(w), ...seg.delta.flatMap(w), ...seg.range.flatMap(w), ...w(9), ...w(0)];
  const c4 = readCmap31(sfntWithCmap(rec(f4)))!;
  // 0x41 → offsets[0] = 9 → +1 = 10, 0x42 → offsets[1] = 0 → +1 = 1(PDF.js 는 0 에도 idDelta 를 더한다), 0xFFFF 는 건너뜀
  assert.deepEqual([c4(0x41), c4(0x42), c4(0xffff), c4(0x43)], [10, 1, null, null]);
  // offsets 가 파일 밖으로 나가면 표 전체를 모름
  assert.equal(readCmap31(sfntWithCmap(rec(f4.slice(0, -2)))), null);
  // (3,1) 기록이 없으면 null
  assert.equal(readCmap31(sfntWithCmap([...w(0), ...w(1), ...w(3), ...w(10), 0, 0, 0, 12, ...f4])), null);
});

test("Differences: 이름으로 시작하면 코드 0 부터(PDF.js extractDataStructures 의 index = 0), 같은 코드가 두 번이면 마지막 이름", async () => {
  // 코드 0 → b(PDF.js 와 같은 글리프): 둘째 글자 오른쪽 108.16
  const lead = await lineOf("(a\\000)", { cmap: BASIC, encoding: "<< /BaseEncoding /WinAnsiEncoding /Differences [/b] >>" });
  assert.equal(lead.line.inkKnown, true);
  assert.ok(near(lead.line.ink[2], 108.16), `코드 0: ink ${lead.line.ink[2]}`);
  await pdfjsInside(lead.bytes, lead.line);
  // 98 → g 다음 98 → a: 마지막(a, 108.94). 처음 것이 이기면 g(108.2)
  const twice = await lineOf("(ab)", { cmap: BASIC, encoding: "<< /BaseEncoding /WinAnsiEncoding /Differences [98 /g 98 /a] >>" });
  assert.ok(near(twice.line.ink[2], 108.94), `겹친 코드: ink ${twice.line.ink[2]}`);
  await pdfjsInside(twice.bytes, twice.line);
});
