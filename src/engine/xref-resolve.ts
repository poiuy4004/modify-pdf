// 화면(PDF.js)이 교차 참조로 고르는 객체 자리를 파일 바이트에서 구한다. 암호를 풀지 않고 객체 본문도 읽지 않는다.
// PDF.js 6.5.438 의 방식(설치본 build/pdf.worker.mjs 의 XRef.readXRef·readXRefTable·readXRefStream, PDFDocument.startXRef,
// Linearization.create)을 그대로 따른다:
//  - 시작 위치: 선형화 문서(첫 객체가 /Linearized 사전이고 /L 이 파일 길이와 같음)면 첫 "endobj" 바로 뒤(첫 쪽 교차 참조),
//    아니면 파일의 마지막 "startxref" 뒤 숫자.
//  - 구역을 차례(대기열)로 읽는다: 표 → 그 트레일러의 /XRefStm → /Prev. 교차 참조 스트림 → /Prev. 이미 읽은 위치는 건너뛴다.
//  - 항목은 먼저 읽은 것이 이긴다(free 항목 포함). 표의 첫 부분 구역이 「1 n」이고 첫 항목이 free 면 0 번으로 본다.
//  - 트레일러는 처음 읽은 구역의 것(topDict).
//  - 교차 참조 스트림은 필터를 풀고 예측(/Predictor)을 되돌린다(predictor.ts — pdf-lib 의 풀기는 예측을 되돌리지 않는다).
// PDF.js 는 구역 하나가 깨져도 남은 구역으로 이어 가거나 파일 전체를 훑어 다시 만든다(복구 모드). 그 결과는 여기서 흉내 내지 않고
// null(풀 수 없음)로 돌려준다 — 쓰는 쪽은 막는 쪽으로 판단한다.
import { decodePDFRawStream, PDFArray, PDFContext, PDFDict, PDFName, PDFNumber, PDFObjectParser, PDFRawStream, PDFRef } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
import { undoPredictor } from "./predictor.ts";

export type XrefEntry =
  | { readonly kind: "free" }
  /** 파일에 그대로 놓인 객체: 교차 참조가 적은 위치와 세대 */
  | { readonly kind: "plain"; readonly at: number; readonly gen: number }
  /** 객체 스트림 안: 그 스트림 번호와 자리 */
  | { readonly kind: "packed"; readonly stream: number; readonly index: number };

export interface XrefView {
  readonly entries: ReadonlyMap<number, XrefEntry>;
  /** PDF.js 가 쓰는 트레일러(처음 읽은 구역의 사전) */
  readonly trailer: PDFDict;
}

/** 구역 수 상한(서로 가리키는 /Prev 고리는 이미 읽은 위치로 끊기지만, 서로 다른 위치를 끝없이 늘어놓는 파일을 막는다) */
const MAX_SECTIONS = 4096;

const isWhite = (c: number | undefined) => c === 0x00 || c === 0x09 || c === 0x0a || c === 0x0c || c === 0x0d || c === 0x20;
const isDelimiter = (c: number | undefined) =>
  c === 0x28 || c === 0x29 || c === 0x3c || c === 0x3e || c === 0x5b || c === 0x5d || c === 0x7b || c === 0x7d || c === 0x2f || c === 0x25;

class Malformed extends Error {}

/** 공백류와 주석(% ~ 줄 끝)을 건너뛴 위치 */
export function skipBlank(bytes: Uint8Array, at: number): number {
  let i = at;
  while (i < bytes.length) {
    const c = bytes[i];
    if (isWhite(c)) i++;
    else if (c === 0x25) {
      while (i < bytes.length && bytes[i] !== 0x0a && bytes[i] !== 0x0d) i++;
    } else break;
  }
  return i;
}

class Reader {
  readonly bytes: Uint8Array;
  pos: number;
  constructor(bytes: Uint8Array, pos: number) {
    this.bytes = bytes;
    this.pos = pos;
  }

  /** 다음 낱말(구분자 앞까지). 구분자에서 멈추면 빈 글 */
  token(): string {
    this.pos = skipBlank(this.bytes, this.pos);
    const start = this.pos;
    while (this.pos < this.bytes.length && !isWhite(this.bytes[this.pos]) && !isDelimiter(this.bytes[this.pos])) this.pos++;
    let s = "";
    for (let i = start; i < this.pos && i - start < 32; i++) s += String.fromCharCode(this.bytes[i] ?? 0);
    return s;
  }

  int(): number {
    const t = this.token();
    if (!/^[+-]?\d{1,15}$/.test(t)) throw new Malformed(`정수가 아님: ${t}`);
    return Number(t);
  }

  /** 지금 자리의 PDF 객체 하나(사전·스트림 등) */
  object(context: PDFContext): PDFObject {
    this.pos = skipBlank(this.bytes, this.pos);
    return PDFObjectParser.forBytes(this.bytes.subarray(this.pos), context).parseObject();
  }
}

const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const STARTXREF = ascii("startxref");
const ENDOBJ = ascii("endobj");

function lastIndexOf(bytes: Uint8Array, word: Uint8Array): number {
  for (let i = bytes.length - word.length; i >= 0; i--) {
    let k = 0;
    while (k < word.length && bytes[i + k] === word[k]) k++;
    if (k === word.length) return i;
  }
  return -1;
}

function indexOf(bytes: Uint8Array, word: Uint8Array): number {
  const first = word[0] ?? 0;
  for (let i = bytes.indexOf(first); i >= 0; i = bytes.indexOf(first, i + 1)) {
    let k = 0;
    while (k < word.length && bytes[i + k] === word[k]) k++;
    if (k === word.length) return i;
  }
  return -1;
}

const positiveInt = (o: PDFObject | undefined, allowZero = false) =>
  o instanceof PDFNumber && Number.isInteger(o.asNumber()) && (allowZero ? o.asNumber() >= 0 : o.asNumber() > 0);

/** PDF.js Linearization.create 가 받아들이는 선형화 문서인가 */
function isLinearized(bytes: Uint8Array, context: PDFContext): boolean {
  try {
    const r = new Reader(bytes, 0);
    r.int();
    r.int();
    if (r.token() !== "obj") return false;
    const dict = r.object(context);
    if (!(dict instanceof PDFDict)) return false;
    const lin = dict.get(PDFName.of("Linearized"));
    if (!(lin instanceof PDFNumber) || !(lin.asNumber() > 0)) return false;
    const L = dict.get(PDFName.of("L"));
    if (!positiveInt(L) || (L as PDFNumber).asNumber() !== bytes.length) return false;
    const H = dict.get(PDFName.of("H"));
    if (!(H instanceof PDFArray) || (H.size() !== 2 && H.size() !== 4) || !H.asArray().every((h) => positiveInt(h))) return false;
    if (!["O", "E", "N", "T"].every((k) => positiveInt(dict.get(PDFName.of(k))))) return false;
    const P = dict.get(PDFName.of("P"));
    return P === undefined || positiveInt(P, true);
  } catch {
    return false;
  }
}

/** PDF.js PDFDocument.startXRef 와 같은 시작 위치 */
function startXRef(bytes: Uint8Array, context: PDFContext): number {
  if (isLinearized(bytes, context)) {
    const e = indexOf(bytes, ENDOBJ);
    if (e < 0) return 0;
    let i = e + ENDOBJ.length;
    while (isWhite(bytes[i])) i++;
    return i;
  }
  const s = lastIndexOf(bytes, STARTXREF);
  if (s < 0) return 0;
  let i = s + STARTXREF.length;
  while (i < bytes.length && isWhite(bytes[i])) i++;
  let digits = "";
  // PDF.js 는 0x20~0x39 글자를 모아 parseInt 한다
  while (i < bytes.length && (bytes[i] ?? 0) >= 0x20 && (bytes[i] ?? 0) <= 0x39 && digits.length < 32) digits += String.fromCharCode(bytes[i++] ?? 0);
  const n = parseInt(digits, 10);
  return Number.isNaN(n) ? 0 : n;
}

/** 교차 참조 스트림의 예측 매개변수. 필터가 여럿이면 매개변수도 하나뿐일 때만 받는다(아니면 풀지 않는다) */
function decodeParms(dict: PDFDict): PDFObject | undefined {
  const p = dict.get(PDFName.of("DecodeParms"));
  if (!(p instanceof PDFArray)) return p;
  if (p.size() > 1) throw new Malformed("DecodeParms 가 여럿");
  return p.get(0);
}

class Sections {
  readonly entries = new Map<number, XrefEntry>();
  private readonly bytes: Uint8Array;
  private readonly context = PDFContext.create();
  private readonly xrefStms = new Set<number>();
  topDict: PDFDict | null = null;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  run(): boolean {
    const queue = [startXRef(this.bytes, this.context)];
    const seen = new Set<number>();
    for (let n = 0; queue.length > 0; n++) {
      if (n >= MAX_SECTIONS) return false;
      const at = queue.shift() ?? 0;
      if (seen.has(at)) continue;
      seen.add(at);
      if (at < 0 || at >= this.bytes.length) return false;
      const dict = this.section(at, queue);
      this.topDict ??= dict;
      const prev = dict.get(PDFName.of("Prev"));
      if (prev instanceof PDFNumber && Number.isInteger(prev.asNumber())) queue.push(prev.asNumber());
      else if (prev instanceof PDFRef) queue.push(prev.objectNumber); // PDF.js 도 참조의 번호를 위치로 쓴다
    }
    return this.topDict !== null;
  }

  private section(at: number, queue: number[]): PDFDict {
    const r = new Reader(this.bytes, at);
    const first = r.token();
    if (first === "xref") {
      const dict = this.table(r);
      const stm = dict.get(PDFName.of("XRefStm"));
      if (stm instanceof PDFNumber && Number.isInteger(stm.asNumber()) && !this.xrefStms.has(stm.asNumber())) {
        this.xrefStms.add(stm.asNumber());
        queue.push(stm.asNumber());
      }
      return dict;
    }
    if (/^[+-]?\d+$/.test(first)) {
      r.int();
      if (r.token() !== "obj") throw new Malformed("교차 참조 스트림 머리가 아님");
      const stream = r.object(this.context);
      if (!(stream instanceof PDFRawStream)) throw new Malformed("교차 참조 스트림이 아님");
      this.stream(stream);
      return stream.dict;
    }
    throw new Malformed("교차 참조 구역이 아님");
  }

  private set(num: number, entry: XrefEntry): void {
    if (!this.entries.has(num)) this.entries.set(num, entry);
  }

  private table(r: Reader): PDFDict {
    for (;;) {
      const save = r.pos;
      const t = r.token();
      if (t === "trailer") break;
      r.pos = save;
      let first = r.int();
      const count = r.int();
      for (let i = 0; i < count; i++) {
        const offset = r.int();
        const gen = r.int();
        const type = r.token();
        if (type !== "f" && type !== "n") throw new Malformed("표 항목의 종류가 아님");
        if (i === 0 && type === "f" && first === 1) first = 0;
        this.set(first + i, type === "f" ? { kind: "free" } : { kind: "plain", at: offset, gen });
      }
    }
    const zero = this.entries.get(0);
    if (zero !== undefined && zero.kind !== "free") throw new Malformed("0 번 항목이 free 가 아님");
    const dict = r.object(this.context);
    if (dict instanceof PDFDict) return dict;
    if (dict instanceof PDFRawStream) return dict.dict;
    throw new Malformed("트레일러 사전이 아님");
  }

  private stream(s: PDFRawStream): void {
    const W = s.dict.get(PDFName.of("W"));
    const widths = W instanceof PDFArray ? W.asArray().map((w) => (positiveInt(w, true) ? (w as PDFNumber).asNumber() : -1)) : [];
    const [tw = -1, ow = -1, gw = -1] = widths;
    if (widths.length < 3 || tw < 0 || ow < 0 || gw < 0 || tw + ow + gw === 0) throw new Malformed("W 가 틀림");
    const index = s.dict.get(PDFName.of("Index"));
    const size = s.dict.get(PDFName.of("Size"));
    const ranges = index instanceof PDFArray ? index.asArray() : [PDFNumber.of(0), size];
    const data = undoPredictor(decodePDFRawStream(s).decode(), decodeParms(s.dict));
    let p = 0;
    const read = (width: number) => {
      let v = 0;
      for (let j = 0; j < width; j++) {
        const b = data[p++];
        if (b === undefined) throw new Malformed("교차 참조 스트림이 짧음");
        v = v * 256 + b;
      }
      return v;
    };
    if (ranges.length % 2 !== 0) throw new Malformed("Index 가 짝이 맞지 않음");
    for (let k = 0; k < ranges.length; k += 2) {
      const first = ranges[k];
      const n = ranges[k + 1];
      if (!positiveInt(first, true) || !positiveInt(n, true)) throw new Malformed("Index 가 틀림");
      const start = (first as PDFNumber).asNumber();
      for (let i = 0; i < (n as PDFNumber).asNumber(); i++) {
        const type = tw === 0 ? 1 : read(tw);
        const f2 = read(ow);
        const f3 = read(gw);
        if (type === 0) this.set(start + i, { kind: "free" });
        else if (type === 1) this.set(start + i, { kind: "plain", at: f2, gen: f3 });
        else if (type === 2) this.set(start + i, { kind: "packed", stream: f2, index: f3 });
        else throw new Malformed("항목 종류가 틀림");
      }
    }
  }
}

/** 교차 참조를 끝까지 풀어 PDF.js 가 볼 항목과 트레일러를 돌려준다. 어느 구역이든 풀지 못하면 null */
export function resolveXref(bytes: Uint8Array): XrefView | null {
  const s = new Sections(bytes);
  try {
    if (!s.run() || s.topDict === null) return null;
  } catch {
    return null;
  }
  return { entries: s.entries, trailer: s.topDict };
}
