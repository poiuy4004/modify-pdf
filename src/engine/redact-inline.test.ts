// 인라인 그림 헤더 읽기·줄임말 펼침(5단계 B2 과제 3)과 다시 쓴 인라인 바이트(과제 5) 시험.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFBool, PDFContext, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import { expandInline, inlineRewrite, parseInlineHeader } from "./redact-inline.ts";
import { iterateContentOps } from "./content-tokens.ts";
import { decodeImage } from "./image-decode.ts";
import type { DecodedImage } from "./image-decode.ts";
import { imageFactsOf } from "./image-facts.ts";
import { rewriteSamples } from "./redact-image-rewrite.ts";
import { scanPage } from "./redact-scan.ts";
import type { ScanItem } from "./redact-scan.ts";
import { REDACT_INLINE_HEX_MAX_BYTES } from "../core/redact-limits.ts";
import { NODE_DECODER_ENV } from "./test-support/decoder-env.ts";
import { near, rasterPage } from "./test-support/pdfjs-raster.ts";
import { redactDoc } from "./test-support/redact-docs.ts";

/** inlineRewrite 의 바이트만(과제 10 이 같은 일을 하던 inlineRewriteBytes 를 지웠다 — 시험만 쓰던 감싸기) */
const rewriteBytes = (...args: Parameters<typeof inlineRewrite>): Uint8Array | "too-large" => {
  const out = inlineRewrite(...args);
  return out === "too-large" ? out : out.bytes;
};

const enc = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0));

/** "BI " + 헤더 + " ID" 꼴 바이트에서 헤더 범위로 읽는다 */
async function header(text: string): Promise<PDFDict | null> {
  const doc = await PDFDocument.create();
  const content = enc(`BI ${text} ID x EI`);
  return parseInlineHeader(doc.context, content, 2, 3 + text.length + 1);
}
const name = (d: PDFDict, key: string): string | undefined => (d.get(PDFName.of(key)) as PDFName | undefined)?.decodeText();
const names = (a: PDFArray): string[] => a.asArray().map((o) => (o as PDFName).decodeText());

test("열쇠·필터 줄임말을 펼친다(값은 그대로 옮긴다)", async () => {
  const d = (await header("/W 4 /H 2 /BPC 1 /IM true /D [1 0] /F [/AHx /Fl] /DP << /Predictor 1 >> /I false /L 7"))!;
  assert.ok(d instanceof PDFDict);
  assert.equal((d.get(PDFName.of("Width")) as PDFNumber).asNumber(), 4);
  assert.equal((d.get(PDFName.of("Height")) as PDFNumber).asNumber(), 2);
  assert.equal((d.get(PDFName.of("BitsPerComponent")) as PDFNumber).asNumber(), 1);
  assert.equal(d.get(PDFName.of("ImageMask")), PDFBool.True);
  assert.equal(d.get(PDFName.of("Interpolate")), PDFBool.False);
  assert.equal((d.get(PDFName.of("Length")) as PDFNumber).asNumber(), 7);
  assert.deepEqual((d.get(PDFName.of("Decode")) as PDFArray).asArray().map((n) => (n as PDFNumber).asNumber()), [1, 0]);
  assert.deepEqual(names(d.get(PDFName.of("Filter")) as PDFArray), ["ASCIIHexDecode", "FlateDecode"]);
  const parms = d.get(PDFName.of("DecodeParms")) as PDFDict;
  assert.equal((parms.get(PDFName.of("Predictor")) as PDFNumber).asNumber(), 1);
  for (const short of ["W", "H", "BPC", "IM", "D", "F", "DP", "I", "L"]) assert.equal(d.get(PDFName.of(short)), undefined, short);
});

test("색 공간 줄임말: 장치 이름과 Indexed 배열(첫 원소일 때만 I → Indexed)", async () => {
  const d = (await header("/W 1 /H 1 /BPC 8 /CS [/I /RGB 1 <ff000000ff00>]"))!;
  const cs = d.get(PDFName.of("ColorSpace")) as PDFArray;
  assert.equal((cs.get(0) as PDFName).decodeText(), "Indexed");
  assert.equal((cs.get(1) as PDFName).decodeText(), "DeviceRGB");
  assert.equal((cs.get(2) as PDFNumber).asNumber(), 1);
  assert.equal((cs.get(3) as PDFHexString).asString(), "ff000000ff00");
  for (const [short, full] of [["G", "DeviceGray"], ["RGB", "DeviceRGB"], ["CMYK", "DeviceCMYK"]] as const) {
    assert.equal(name((await header(`/CS /${short}`))!, "ColorSpace"), full);
  }
  // 이름 하나의 /I 는 Indexed 가 아니다(배열 첫 원소일 때만)
  assert.equal(name((await header("/CS /I"))!, "ColorSpace"), "I");
});

test("자원 이름 색 공간·모르는 필터 이름은 그대로", async () => {
  const d = (await header("/CS /CS0 /F /Weird"))!;
  assert.equal(name(d, "ColorSpace"), "CS0");
  assert.equal(name(d, "Filter"), "Weird");
  for (const [short, full] of [["A85", "ASCII85Decode"], ["LZW", "LZWDecode"], ["RL", "RunLengthDecode"], ["CCF", "CCITTFaxDecode"], ["DCT", "DCTDecode"], ["Fl", "FlateDecode"]] as const) {
    assert.equal(name((await header(`/F /${short}`))!, "Filter"), full);
  }
  // 이미 펼친 열쇠는 그대로 둔다
  assert.equal(name((await header("/ColorSpace /DeviceGray /Filter /FlateDecode"))!, "Filter"), "FlateDecode");
});

test("깨진 헤더 → null", async () => {
  for (const bad of ["/W [", "/W 1 >> /H 2", "/W 1 >> << /H 2", "/W (abc", "1 2", "/W 1 % 주석이 >> 를 먹지 않는다 확인용"]) {
    const got = await header(bad);
    if (bad.startsWith("/W 1 %")) assert.ok(got instanceof PDFDict, bad);
    else assert.equal(got, null, bad);
  }
});

test("expandInline 은 원래 사전을 고치지 않는다", async () => {
  const doc = await PDFDocument.create();
  const raw = doc.context.obj({ W: 1, F: "Fl" });
  const out = expandInline(doc.context, raw);
  assert.equal(name(raw, "F"), "Fl");
  assert.equal(name(out, "Filter"), "FlateDecode");
});

test("줄임말과 전체 열쇠가 함께 있으면 차례와 무관하게 줄임말이 이긴다(PDF.js dict.get(\"W\", \"Width\") 와 같게)", async () => {
  for (const text of ["/Width 20 /W 10", "/W 10 /Width 20"]) {
    assert.equal(((await header(text))!.get(PDFName.of("Width")) as PDFNumber).asNumber(), 10, text);
  }
  for (const text of ["/F /AHx /Filter /Fl", "/Filter /Fl /F /AHx"]) assert.equal(name((await header(text))!, "Filter"), "ASCIIHexDecode", text);
  // 같은 열쇠가 두 번이면 나중 것(PDFObjectParser·PDF.js Dict.set 과 같다)
  assert.equal(((await header("/W 1 /W 2"))!.get(PDFName.of("Width")) as PDFNumber).asNumber(), 2);
});

test("사전이 헤더 안에서 일찍 닫히면(뒤에 남은 바이트) null", async () => {
  for (const bad of ["/W 1 /H 2 >> ]", "/W 1 >> ] [ << /H 2"]) assert.equal(await header(bad), null, bad);
});

test("간접 참조가 든 헤더는 null(과제 5 가 남의 객체를 풀지 않게)", async () => {
  for (const bad of ["/CS 5 0 R", "/DP << /K 1 0 R >>", "/D [0 1 0 R]"]) assert.equal(await header(bad), null, bad);
});

// ── 다시 쓴 인라인 바이트(5단계 B2 과제 5 — 계획 D11) ──

/** 내용 바이트를 훑어 첫 인라인 항목을 내고, 헤더를 읽어 표본 사실로 풀린 그림(필터 없는 날표본)을 만든다 */
async function inlineOf(content: Uint8Array): Promise<{ item: Extract<ScanItem, { kind: "inline" }>; d: DecodedImage }> {
  const ctx = PDFContext.create();
  const items = scanPage(ctx, content, undefined);
  assert.ok(items !== "unreadable");
  const item = items.find((i): i is Extract<ScanItem, { kind: "inline" }> => i.kind === "inline")!;
  const dict = parseInlineHeader(ctx, content, item.header[0], item.header[1])!;
  const f = imageFactsOf(ctx, dict);
  assert.ok(f.ok);
  const out = await decodeImage(NODE_DECODER_ENV, f.facts, content.subarray(item.data[0], item.data[1]), null);
  assert.ok(out.ok, JSON.stringify(out));
  return { item, d: out.image };
}
const splice = (content: Uint8Array, item: { start: number; end: number }, piece: Uint8Array): Uint8Array =>
  Uint8Array.from([...content.subarray(0, item.start), ...piece, ...content.subarray(item.end)]);
const text = (b: Uint8Array): string => String.fromCharCode(...b);

test("2×1 RGB 인라인의 왼쪽 칸을 dark 로 다시 쓴다: 허용 헤더 + /F /AHx + 16진, 다시 읽으면 BI 하나와 뒤 연산자 그대로, PDF.js 로 왼쪽이 검정", async () => {
  const content = Uint8Array.from([...enc("q 100 0 0 100 100 100 cm BI /W 2 /H 1 /BPC 8 /CS /RGB ID "), 255, 0, 0, 255, 0, 0, ...enc(" EI Q 0 0 m")]);
  const { item, d } = await inlineOf(content);
  const piece = rewriteBytes(content, item, d, rewriteSamples(d, [{ c0: 0, r0: 0, c1: 0, r1: 0 }], "dark"));
  assert.ok(piece instanceof Uint8Array);
  assert.equal(text(piece), "BI /W 2 /H 1 /BPC 8 /CS /RGB /F /AHx ID 000000FF0000>\nEI");
  const out = splice(content, item, piece);
  assert.deepEqual([...iterateContentOps(out)].map((o) => o.op), ["q", "cm", "BI", "Q", "m"]);
  const r = await rasterPage(await redactDoc([text(out)]));
  assert.ok(near(r.at(125, 150), [0, 0, 0]), String(r.at(125, 150)));
  assert.ok(near(r.at(175, 150), [255, 0, 0]), String(r.at(175, 150)));
});

test("가짜 끝 표지 없음: 표본에 \"EI \" 가 여럿 있어도 다시 쓴 데이터는 16진뿐이고 64자마다 줄을 바꾼다", async () => {
  const raw = Array.from({ length: 60 }, (_, i) => [0x45, 0x49, 0x20][i % 3]!);
  const content = Uint8Array.from([...enc("BI /W 20 /H 1 /BPC 8 /CS /RGB ID "), ...raw, ...enc(" EI")]);
  const { item, d } = await inlineOf(content);
  const piece = rewriteBytes(content, item, d, rewriteSamples(d, [{ c0: 19, r0: 0, c1: 19, r1: 0 }], "dark"));
  assert.ok(piece instanceof Uint8Array);
  const s = text(piece);
  const data = s.slice(s.indexOf(" ID ") + 4, s.lastIndexOf(">"));
  assert.match(data, /^[0-9A-F\n]+$/);
  assert.equal(data.includes("EI"), false);
  assert.deepEqual(data.split("\n").map((l) => l.length), [64, 56]);
  assert.ok(s.endsWith(">\nEI"));
  const ops = [...iterateContentOps(piece, { spans: true })];
  assert.deepEqual(ops.map((o) => o.op), ["BI"]);
});

test("16진 데이터가 상한을 넘으면 \"too-large\"", async () => {
  const w = REDACT_INLINE_HEX_MAX_BYTES / 2 + 1;
  const content = Uint8Array.from([...enc(`BI /W ${w} /H 1 /BPC 8 /CS /G ID `), ...new Uint8Array(w).fill(7), ...enc(" EI")]);
  const { item, d } = await inlineOf(content);
  assert.equal(rewriteBytes(content, item, d, d.samples), "too-large");
});

test("허용 목록 밖 열쇠(/Foo (비밀)·/DP·/L·/F)는 옮기지 않고, 허용 열쇠는 원문 값 토큰 그대로 옮긴다", async () => {
  const head = "/Width 2 /Height 1 /Foo (비밀) /BitsPerComponent 8 /ColorSpace [/I /G 1 <00ff>] /Decode [1 0] /Interpolate false /Intent /Perceptual /L 2";
  const content = Uint8Array.from([...enc(`BI ${head} ID `), 0, 1, ...enc(" EI")]);
  const { item, d } = await inlineOf(content);
  const piece = rewriteBytes(content, item, d, d.samples);
  assert.ok(piece instanceof Uint8Array);
  const s = text(piece);
  assert.equal(s, "BI /Width 2 /Height 1 /BPC 8 /ColorSpace [/I /G 1 <00FF>] /Decode [1 0] /Interpolate false /Intent /Perceptual /F /AHx ID 0001>\nEI");
  assert.equal(s.includes("Foo"), false);
  assert.equal(s.includes(text(enc("비밀"))), false);
});

test("깊이 열쇠가 없는 스텐실(/IM true)에는 /BPC 를 붙인다", async () => {
  const content = Uint8Array.from([...enc("BI /W 8 /H 1 /IM true ID "), 0xf0, ...enc(" EI")]);
  const { item, d } = await inlineOf(content);
  const piece = rewriteBytes(content, item, d, rewriteSamples(d, [{ c0: 0, r0: 0, c1: 7, r1: 0 }], "unpainted"));
  assert.ok(piece instanceof Uint8Array);
  assert.equal(text(piece), "BI /W 8 /H 1 /IM true /BPC 1 /F /AHx ID FF>\nEI");
});

test("고침 1 M1: 값은 다시 직렬화한다 — 주석은 옮기지 않고, 팔레트 문자열은 16진으로, 팔레트 밖 문자열은 RangeError(통째로 지움)", async () => {
  const content = Uint8Array.from([...enc("BI /W 2 /H 1 /BPC 8 /CS [/I /RGB 1 % SECRET-COMMENT\n(\\377\\000\\000\\000\\377\\000)] ID "), 0, 1, ...enc(" EI")]);
  const { item, d } = await inlineOf(content);
  const piece = rewriteBytes(content, item, d, d.samples);
  assert.ok(piece instanceof Uint8Array);
  assert.equal(text(piece), "BI /W 2 /H 1 /BPC 8 /CS [/I /RGB 1 <FF000000FF00>] /F /AHx ID 0001>\nEI");
  const bad = Uint8Array.from([...enc("BI /W 1 /H 1 /BPC 8 /CS /G /Intent (SECRET-STR) ID "), 0, ...enc(" EI")]);
  const b = await inlineOf(bad);
  assert.throws(() => rewriteBytes(bad, b.item, b.d, b.d.samples), RangeError);
});
