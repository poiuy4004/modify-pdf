// 폰트 스트림의 필터·/DecodeParms 를 설치본 pdf-lib 가 PDF.js 와 다르게 풀면 그 스트림은 읽지 못함(과제 3 재검토 4 Important 1, 수정 5).
// 재현(재검토 4): ToUnicode 41→가 42→각 | 43→갂 44→갃 를 Flate + /Predictor 12 로 적으면 고치기 전에는 Columns 40 에서 "가,각,C,D",
// Columns 7·13 에서 "A,B,C,D" 로 조용히 틀리게 읽었다(PDF.js 는 가,각,갂,갃).
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { PDFDict, PDFDocument, PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import { createFontReader, fontReaderWork, type LineFont } from "./line-font.ts";
import { nodeCMaps, simpleFont, type0Font } from "./test-support/line-docs.ts";

const u1 = (code: number) => ({ code, bytes: 1 });
const bytesOf = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const TU = ["/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def",
  "1 begincodespacerange <00> <FF> endcodespacerange", "2 beginbfchar <41> <AC00> <42> <AC01> endbfchar",
  "2 beginbfchar <43> <AC02> <44> <AC03> endbfchar", "endcmap CMapName currentdict /CMap defineresource pop end end"].join("\n");
const READ = "가각갂갃";
const textOf = (f: LineFont): string => [0x41, 0x42, 0x43, 0x44].map((c) => f.text(u1(c)) ?? "?").join("");

/** PNG 예측자(행마다 앞에 필터 종류 0 = None)를 건 바이트 */
function pngNone(data: Uint8Array, columns: number): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < data.length; i += columns) out.push(0, ...data.subarray(i, i + columns), ...new Array<number>(Math.max(0, i + columns - data.length)).fill(0));
  return Uint8Array.from(out);
}

/** 글자 그대로의 부호만 쓰는 LZW(설치본 LZWStream 과 같은 규칙으로 부호 너비를 늘린다 — earlyChange 가 맞아야 바르게 풀린다) */
function lzwLiterals(data: Uint8Array, earlyChange: number): Uint8Array {
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  const put = (code: number, len: number): void => {
    acc = (acc << len) | code;
    bits += len;
    while (bits >= 8) { out.push((acc >> (bits - 8)) & 255); bits -= 8; acc &= (1 << bits) - 1; }
  };
  let next = 258;
  let len = 9;
  data.forEach((b, i) => {
    put(b, len);
    if (i > 0) {
      next++;
      if (((next + earlyChange) & (next + earlyChange - 1)) === 0) len = Math.min(Math.floor(Math.log2(next + earlyChange)) + 1, 12);
    }
  });
  put(257, len);
  if (bits > 0) put(0, 8 - bits);
  return Uint8Array.from(out);
}

type StreamDict = Record<string, unknown>;
async function readTu(dict: (c: PDFContext) => StreamDict, data: Uint8Array): Promise<{ f: LineFont; bytes: number }> {
  const doc = await PDFDocument.create();
  const c = doc.context;
  const ref = simpleFont(c);
  c.lookup(ref, PDFDict).set(PDFName.of("ToUnicode"), c.register(c.stream(data, dict(c) as never)));
  const reader = createFontReader(c, nodeCMaps);
  const f = await reader.read(ref);
  return { f, bytes: fontReaderWork(reader)!.bytes };
}

const flate = deflateSync(bytesOf(TU));

test("대조: 예측자 없는 Flate·/Predictor 1·매개변수 사전만 있는 Flate 는 그대로 읽힌다", async () => {
  assert.equal(textOf((await readTu(() => ({ Filter: "FlateDecode" }), flate)).f), READ);
  assert.equal(textOf((await readTu(() => ({ Filter: "FlateDecode", DecodeParms: { Predictor: 1 } }), flate)).f), READ);
  assert.equal(textOf((await readTu(() => ({ Filter: "FlateDecode", DecodeParms: { Columns: 4 } }), flate)).f), READ);
});

test("/Predictor 12(PNG) 가 걸린 ToUnicode 는 읽지 못함 — 재검토 4 의 Columns 40·7·13 재현", async () => {
  for (const columns of [40, 7, 13]) {
    const data = deflateSync(pngNone(bytesOf(TU), columns));
    const { f, bytes } = await readTu(() => ({ Filter: "FlateDecode", DecodeParms: { Predictor: 12, Columns: columns } }), data);
    assert.equal(textOf(f), "????", `Columns ${columns}`);
    assert.deepEqual(f.codesFor("가"), []);
    assert.equal(bytes, 0); // 풀지도 않는다
  }
});

test("/Predictor 2(TIFF)·수가 아닌 /Predictor 도 읽지 못함", async () => {
  assert.equal(textOf((await readTu(() => ({ Filter: "FlateDecode", DecodeParms: { Predictor: 2, Columns: 7 } }), flate)).f), "????");
  assert.equal(textOf((await readTu(() => ({ Filter: "FlateDecode", DecodeParms: { Predictor: "Twelve" } }), flate)).f), "????");
});

test("겹별 /DecodeParms 배열: 예측자가 Flate 겹에 걸리면 읽지 못함, 매개변수를 보지 않는 겹에 걸린 것은 상관없다", async () => {
  const hex = bytesOf(`${Array.from(flate, (b) => b.toString(16).padStart(2, "0")).join("")}>`);
  const on = await readTu(() => ({ Filter: ["ASCIIHexDecode", "FlateDecode"], DecodeParms: [null, { Predictor: 12, Columns: 7 }] }), hex);
  assert.equal(textOf(on.f), "????");
  const off = await readTu(() => ({ Filter: ["ASCIIHexDecode", "FlateDecode"], DecodeParms: [{ Predictor: 12, Columns: 7 }, null] }), hex);
  assert.equal(textOf(off.f), READ);
});

test("간접 참조인 /DecodeParms·/Predictor 도 따라가 본다", async () => {
  const viaRef = await readTu((c) => ({ Filter: "FlateDecode", DecodeParms: c.register(c.obj({ Predictor: 12, Columns: 7 })) }), flate);
  assert.equal(textOf(viaRef.f), "????");
  const valueRef = await readTu((c) => ({ Filter: "FlateDecode", DecodeParms: { Predictor: c.register(c.obj(12)), Columns: 7 } }), flate);
  assert.equal(textOf(valueRef.f), "????");
});

test("PDF.js 만 보는 키 /DP·/F 가 있으면 읽지 못함", async () => {
  assert.equal(textOf((await readTu(() => ({ Filter: "FlateDecode", DP: { Predictor: 12, Columns: 7 } }), flate)).f), "????");
  assert.equal(textOf((await readTu(() => ({ Filter: "FlateDecode", F: "FlateDecode" }), flate)).f), "????");
});

test("LZW: /EarlyChange 0 은 설치본이 따르므로 바르게 읽히고, 0·1 이 아니면 읽지 못함", async () => {
  const padded = bytesOf(TU.replace("2 beginbfchar <41>", `${" ".repeat(700)}2 beginbfchar <41>`)); // 부호 너비가 바뀐 뒤에 대응이 오게
  const early0 = lzwLiterals(padded, 0);
  assert.equal(textOf((await readTu(() => ({ Filter: "LZWDecode", DecodeParms: { EarlyChange: 0 } }), early0)).f), READ);
  assert.notEqual(textOf((await readTu(() => ({ Filter: "LZWDecode" }), early0)).f), READ); // 기본값 1 로 풀면 틀린다 — 위 대조가 뜻이 있다
  assert.equal(textOf((await readTu(() => ({ Filter: "LZWDecode" }), lzwLiterals(padded, 1))).f), READ);
  assert.equal(textOf((await readTu(() => ({ Filter: "LZWDecode", DecodeParms: { EarlyChange: 2 } }), early0)).f), "????");
  assert.equal(textOf((await readTu(() => ({ Filter: "LZWDecode", DecodeParms: { Predictor: 12 } }), lzwLiterals(padded, 1))).f), "????");
});

test("모르는 필터·줄임 이름·그림 필터는 읽지 못함", async () => {
  for (const filter of ["DCTDecode", "JPXDecode", "CCITTFaxDecode", "JBIG2Decode", "Crypt", "Fl", "AHx", "NoSuchDecode"]) {
    assert.equal(textOf((await readTu(() => ({ Filter: filter }), flate)).f), "????", filter);
  }
});

test("합성 폰트의 내장 인코딩 CMap 에 예측자가 걸리면 cmap-unavailable", async () => {
  const cmap = ["/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def",
    "1 begincodespacerange <0000> <FFFF> endcodespacerange", "1 begincidrange <0000> <FFFF> 0 endcidrange", "endcmap"].join("\n");
  const doc = await PDFDocument.create();
  const c = doc.context;
  const make = (parms: Record<string, unknown> | null): PDFRef => {
    const ref = type0Font(c);
    c.lookup(ref, PDFDict).set(PDFName.of("Encoding"), c.register(c.stream(deflateSync(bytesOf(cmap)), (parms === null ? { Filter: "FlateDecode" } : { Filter: "FlateDecode", DecodeParms: parms }) as never)));
    return ref;
  };
  const ok = make(null);
  const bad = make({ Predictor: 12, Columns: 7 });
  const reader = createFontReader(c, nodeCMaps);
  assert.equal((await reader.read(ok)).trouble, null);
  assert.equal((await reader.read(bad)).trouble, "cmap-unavailable");
});

test("사전이 아닌 /DecodeParms(배열 등)는 읽지 못함 — 재검토 5 M1: 그 검사를 지우면 LZW 를 EarlyChange 1 로 풀어 가각(PDF.js 는 빈 것)", async () => {
  const lzw = lzwLiterals(bytesOf(TU), 1);
  assert.equal(textOf((await readTu(() => ({ Filter: "LZWDecode" }), lzw)).f), READ); // 대조
  assert.equal(textOf((await readTu(() => ({ Filter: "LZWDecode", DecodeParms: [{}] }), lzw)).f), "????");
  assert.equal(textOf((await readTu(() => ({ Filter: "FlateDecode", DecodeParms: 12 }), flate)).f), "????");
});
