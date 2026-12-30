// 인라인 그림(BI … ID … EI)의 헤더 읽기와 줄임말 펼침(5단계 B2 과제 3), 다시 쓴 인라인 바이트(과제 5 — 계획 D11).
// 줄임말은 ISO 32000-1 표 93(열쇠)·표 94(값)를 따른다. 헤더 바이트는 신뢰하지 않는 입력이다 — 읽다 깨지거나, 사전 하나로 끝까지 닫히지 않거나, 간접 참조가 있으면 null.
// 사전 읽기는 설치본 @cantoo/pdf-lib 2.11.1 의 PDFObjectParser.forBytes(bytes, context).parseObject()(es/core/parser/PDFObjectParser.js)를 쓴다.
import { PDFArray, PDFBool, PDFContext, PDFDict, PDFHexString, PDFName, PDFNull, PDFNumber, PDFObjectParser, PDFRef, PDFString } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
import { LEFT_BRACKET, LEFT_PAREN, LESS, RIGHT_BRACKET, SOLIDUS, readName, readWord, skipSpace, skipStringOrDict } from "./content-lexer.ts";
import type { Cursor } from "./content-lexer.ts";
import type { DecodedImage } from "./image-decode.ts";
import type { ScanItem } from "./redact-scan.ts";
import { REDACT_INLINE_HEX_MAX_BYTES } from "../core/redact-limits.ts";

/** 열쇠 줄임말 → 전체 이름 */
const KEYS: ReadonlyMap<string, string> = new Map([
  ["BPC", "BitsPerComponent"], ["CS", "ColorSpace"], ["D", "Decode"], ["DP", "DecodeParms"], ["F", "Filter"],
  ["H", "Height"], ["IM", "ImageMask"], ["I", "Interpolate"], ["W", "Width"], ["L", "Length"],
]);
/** 색 공간 이름 줄임말(I → Indexed 는 배열 첫 원소일 때만 — 따로 본다) */
const SPACES: ReadonlyMap<string, string> = new Map([["G", "DeviceGray"], ["RGB", "DeviceRGB"], ["CMYK", "DeviceCMYK"]]);
/** 필터 이름 줄임말 */
const FILTERS: ReadonlyMap<string, string> = new Map([
  ["AHx", "ASCIIHexDecode"], ["A85", "ASCII85Decode"], ["LZW", "LZWDecode"], ["Fl", "FlateDecode"],
  ["RL", "RunLengthDecode"], ["CCF", "CCITTFaxDecode"], ["DCT", "DCTDecode"],
]);

/** 이름이면 표에서 펼친 이름, 아니면 그대로 */
function expandName(ctx: PDFContext, v: PDFObject, table: ReadonlyMap<string, string>): PDFObject {
  if (!(v instanceof PDFName)) return v;
  const full = table.get(v.decodeText());
  return full === undefined ? v : ctx.obj(full);
}

/** 색 공간 값: 이름이면 장치 이름 펼침, 배열이면 첫 원소 I → Indexed 와 기본 색 공간(둘째 원소) 펼침 */
function expandSpace(ctx: PDFContext, v: PDFObject): PDFObject {
  if (!(v instanceof PDFArray)) return expandName(ctx, v, SPACES);
  const out = PDFArray.withContext(ctx);
  v.asArray().forEach((item, i) => {
    if (i === 0) out.push(item instanceof PDFName && item.decodeText() === "I" ? ctx.obj("Indexed") : expandName(ctx, item, SPACES));
    else out.push(i === 1 ? expandSpace(ctx, item) : item);
  });
  return out;
}

/** 필터 값: 이름 또는 이름 배열 */
function expandFilter(ctx: PDFContext, v: PDFObject): PDFObject {
  if (!(v instanceof PDFArray)) return expandName(ctx, v, FILTERS);
  const out = PDFArray.withContext(ctx);
  for (const item of v.asArray()) out.push(expandName(ctx, item, FILTERS));
  return out;
}

/**
 * 인라인 사전의 줄임말을 펼친 새 사전(원래 사전은 고치지 않는다). 줄임말과 전체 열쇠가 함께 있으면 차례와 무관하게 줄임말이 이긴다
 * (PDF.js 는 dict.get("W", "Width") 처럼 줄임말을 먼저 본다 — pdf.worker.mjs 33234·33235·33259·33263·10506·10354행. 토크나이저의 /F 우선과 같은 규칙).
 * 같은 열쇠가 두 번이면 사전 읽기에서 이미 나중 것만 남는다(PDFObjectParser·PDF.js Dict.set 과 같다).
 */
export function expandInline(ctx: PDFContext, d: PDFDict): PDFDict {
  const out = PDFDict.withContext(ctx);
  const fromShort = new Set<string>();
  for (const [rawKey, value] of d.entries()) {
    const short = KEYS.get(rawKey.decodeText());
    const key = short ?? rawKey.decodeText();
    if (short === undefined && fromShort.has(key)) continue;
    if (short !== undefined) fromShort.add(key);
    const v = key === "ColorSpace" ? expandSpace(ctx, value) : key === "Filter" ? expandFilter(ctx, value) : value;
    out.set(PDFName.of(key), v);
  }
  return out;
}

/** 값 안(배열·사전 속까지)에 간접 참조가 있는가 */
function hasRef(v: PDFObject, depth = 0): boolean {
  if (v instanceof PDFRef) return true;
  if (depth > 32) return true; // 깊은 중첩은 참조가 있는 것처럼 거절한다
  if (v instanceof PDFArray) return v.asArray().some((o) => hasRef(o, depth + 1));
  if (v instanceof PDFDict) return v.values().some((o) => hasRef(o, depth + 1));
  return false;
}

/**
 * content 의 [headerStart, headerEnd)(BI 낱말 끝 ~ ID 낱말 시작)를 사전으로 읽어 줄임말을 펼친다. 읽지 못하면 null.
 * `<<` 헤더 `\n>>` 가 우리 렉서(content-lexer.ts — 토크나이저와 같은 사전 짝 맞추기)로 정확히 끝까지 한 사전인지 먼저 본다 — 헤더 안의 `>>` 로
 * 사전이 일찍 닫히면(뒤에 바이트가 남으면) 거절한다. 그다음 `[` `]` 로 감싸 PDFObjectParser 로 읽고 원소가 사전 하나인지 본다.
 * 줄바꿈은 헤더 끝의 주석(`%`)이 닫는 `>>` 를 먹지 않게 한다. 간접 참조가 든 헤더도 거절한다(과제 5 가 남의 객체를 풀지 않게 — PDF.js 는 푼다).
 */
export function parseInlineHeader(ctx: PDFContext, content: Uint8Array, headerStart: number, headerEnd: number): PDFDict | null {
  if (!(0 <= headerStart && headerStart <= headerEnd && headerEnd <= content.length)) return null;
  const header = content.subarray(headerStart, headerEnd);
  const bytes = new Uint8Array(header.length + 7);
  bytes.set([0x5b, 0x3c, 0x3c], 0);
  bytes.set(header, 3);
  bytes.set([0x0a, 0x3e, 0x3e, 0x5d], header.length + 3);
  let parsed: PDFObject;
  try {
    const cur = { bytes: bytes.subarray(0, bytes.length - 1), pos: 1 };
    skipStringOrDict(cur);
    if (cur.pos !== cur.bytes.length) return null;
    parsed = PDFObjectParser.forBytes(bytes, ctx).parseObject();
  } catch {
    return null;
  }
  if (!(parsed instanceof PDFArray) || parsed.size() !== 1) return null;
  const d = parsed.get(0);
  return d instanceof PDFDict && !hasRef(d) ? expandInline(ctx, d) : null;
}

// ── 다시 쓴 인라인 바이트(과제 5 — 계획 D11·개정 1 M6) ──

/** 원문에서 옮기는 열쇠(줄임말·전체 이름 모두). 그 밖의 열쇠(필터·DecodeParms·Length·모르는 열쇠)는 옮기지 않는다 */
const KEPT_KEYS: ReadonlySet<string> = new Set(["W", "Width", "H", "Height", "CS", "ColorSpace", "D", "Decode", "IM", "ImageMask", "I", "Interpolate", "Intent"]);
const DEPTH_KEYS: ReadonlySet<string> = new Set(["BPC", "BitsPerComponent"]);
const MAX_VALUE_DEPTH = 32;

/** 지금 자리의 값 하나를 건너뛴다(이름·문자열·16진·사전·배열·낱말). 읽을 수 없으면 RangeError */
function skipValue(cur: Cursor, depth = 0): void {
  const c = cur.bytes[cur.pos];
  if (c === undefined || depth > MAX_VALUE_DEPTH) throw new RangeError("인라인 헤더 값을 읽지 못함");
  if (c === SOLIDUS) readName(cur);
  else if (c === LEFT_PAREN || c === LESS) skipStringOrDict(cur);
  else if (c === LEFT_BRACKET) {
    cur.pos++;
    for (skipSpace(cur); cur.bytes[cur.pos] !== RIGHT_BRACKET; skipSpace(cur)) skipValue(cur, depth + 1);
    cur.pos++;
  } else if (readWord(cur) === "") throw new RangeError("인라인 헤더 값을 읽지 못함");
}

/** 헤더 [start, end) 를 낱말로 읽어 (열쇠 이름, 값 원문 바이트 — reserialize 가 다시 쓴다) 목록으로. 열쇠가 이름이 아니거나 값이 깨졌으면 RangeError */
function headerEntries(content: Uint8Array, start: number, end: number): { key: string; value: Uint8Array }[] {
  const cur: Cursor = { bytes: content.subarray(start, end), pos: 0 };
  const out: { key: string; value: Uint8Array }[] = [];
  for (skipSpace(cur); cur.pos < cur.bytes.length; skipSpace(cur)) {
    if (cur.bytes[cur.pos] !== SOLIDUS) throw new RangeError("인라인 헤더 열쇠가 이름이 아님");
    const key = readName(cur);
    skipSpace(cur);
    const from = cur.pos;
    skipValue(cur);
    if (cur.pos > cur.bytes.length) throw new RangeError("인라인 헤더 값이 헤더 밖으로 넘침");
    out.push({ key, value: cur.bytes.subarray(from, cur.pos) });
  }
  return out;
}

const HEX = "0123456789ABCDEF";
const hexOf = (b: Uint8Array): string => Array.from(b, (x) => HEX[x >> 4]! + HEX[x & 15]!).join("");

/** 값 하나를 다시 쓴 글(palette = 이 자리의 문자열을 Indexed 팔레트로 허락 — 16진으로 옮긴다). 그 밖의 문자열·사전·참조는 RangeError */
function emitValue(v: PDFObject, palette: boolean): string {
  if (v instanceof PDFName || v instanceof PDFNumber || v instanceof PDFBool || v === PDFNull) return v.toString();
  if ((v instanceof PDFString || v instanceof PDFHexString) && palette) return `<${hexOf(v.asBytes())}>`;
  if (!(v instanceof PDFArray)) throw new RangeError("인라인 헤더 값에 옮기지 않는 객체(문자열·사전·참조)");
  const items = v.asArray();
  const indexed = items[0] instanceof PDFName && (items[0].decodeText() === "I" || items[0].decodeText() === "Indexed");
  return `[${items.map((x, i) => emitValue(x, palette && indexed && i === 3)).join(" ")}]`;
}

/**
 * 허용 열쇠의 값 원문을 읽어 다시 직렬화한다(고침 1 M1 — 주석·모르는 문자열을 옮기지 않는다). 문자열은 색 공간 Indexed 배열의 팔레트 자리에서만
 * 허락하고 16진으로 옮긴다. 읽기는 parseInlineHeader 와 같은 PDFObjectParser(값을 `[` `]` 로 감싸 원소 하나인지 본다)
 */
function reserialize(key: string, value: Uint8Array): string {
  const wrapped = new Uint8Array(value.length + 3);
  wrapped.set([0x5b], 0);
  wrapped.set(value, 1);
  wrapped.set([0x0a, 0x5d], value.length + 1);
  const parsed = PDFObjectParser.forBytes(wrapped, PDFContext.create()).parseObject();
  if (!(parsed instanceof PDFArray) || parsed.size() !== 1) throw new RangeError("인라인 헤더 값을 다시 읽지 못함");
  return emitValue(parsed.get(0), key === "CS" || key === "ColorSpace");
}

/** 바이트 → 대문자 16진(64자마다 줄바꿈) */
function hexLines(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    if (i > 0 && i % 32 === 0) out += "\n";
    out += HEX[bytes[i]! >> 4]! + HEX[bytes[i]! & 15]!;
  }
  return out;
}

/**
 * 인라인 그림 item 의 [start, end)(BI ~ EI)를 바꿀 새 바이트(D11). 헤더는 허용 목록으로 새로 쓴다 — KEPT_KEYS 열쇠와 그 값만 다시 직렬화해 옮기고,
 * 깊이 열쇠 자리(없으면 끝)에 /BPC <출력 깊이>, 끝에 /F /AHx 를 붙인다. 데이터는 filled(출력 깊이의 날표본)의 16진 + `>` + `\nEI` —
 * 16진 글자·줄바꿈·`>` 만 쓰므로 데이터 안에 가짜 끝 표지(EI)가 생길 수 없다. 16진 글자가 REDACT_INLINE_HEX_MAX_BYTES 를 넘으면 "too-large".
 * 부르는 쪽은 parseInlineHeader 가 null 이 아닌 헤더에만 부른다. 헤더를 낱말로 읽지 못하거나 filled 길이가 맞지 않으면 RangeError(통째로 지움으로 한다).
 * 바꿀 바이트와 함께 데이터 자리의 길이(dataLength — ID 뒤 공백 하나 다음부터 EI 앞까지: 16진 + `>` + `\n`)를 준다. 쪽 내용 훑기가 원래
 * 인라인의 데이터 자리를 같은 규칙으로 재므로(EI 앞 공백 포함) 다시 쓰기 사실의 bytesBefore·bytesAfter 가 같은 자리를 잰다(과제 9 — 6c 걱정 3)
 */
export function inlineRewrite(
  content: Uint8Array, item: Pick<Extract<ScanItem, { kind: "inline" }>, "header">, d: DecodedImage, filled: Uint8Array,
): { readonly bytes: Uint8Array; readonly dataLength: number } | "too-large" {
  const want = Math.ceil((d.facts.width * d.comps * d.outBpc) / 8) * d.facts.height;
  if (filled.length !== want) throw new RangeError(`채운 표본 길이 ${filled.length} 가 기대 ${want} 와 다름`);
  if (filled.length * 2 > REDACT_INLINE_HEX_MAX_BYTES) return "too-large";
  const parts: string[] = ["BI"];
  let depthWritten = false;
  for (const { key, value } of headerEntries(content, item.header[0], item.header[1])) {
    if (KEPT_KEYS.has(key)) parts.push(`/${key}`, reserialize(key, value));
    else if (DEPTH_KEYS.has(key) && !depthWritten) {
      parts.push(`/BPC ${d.outBpc}`);
      depthWritten = true;
    }
  }
  if (!depthWritten) parts.push(`/BPC ${d.outBpc}`);
  const data = `${hexLines(filled)}>\n`;
  parts.push("/F /AHx ID", `${data}EI`);
  return { bytes: bytesOfLatin1(parts.join(" ")), dataLength: data.length };
}

const bytesOfLatin1 = (s: string): Uint8Array => Uint8Array.from(s, (ch) => ch.charCodeAt(0));
