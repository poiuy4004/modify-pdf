// 미리 정의된 CMap 의 이진 꼴(pdfjs-dist 의 cmaps/*.bcmap) 읽기.
// 꼴의 기준은 문서가 아니라 설치본 PDF.js 의 읽는 코드다: pdfjs-dist 6.5.438 build/pdf.worker.mjs 의 BinaryCMapStream·
// BinaryCMapReader.process(src/core/binary_cmap.js). 그 동작을 다시 짰다(Apache License 2.0, Copyright Mozilla Foundation).
// 꼴: 머리 1바이트(비트 0 = 세로쓰기) 뒤에 레코드들. 레코드 머리 바이트의 위 3비트가 종류(0 codespacerange, 1 notdefrange,
// 2 cidchar, 3 cidrange, 4 bfchar, 5 bfrange, 7 꼬리 — 아래 5비트 0 은 주석, 1 은 usecmap 이름), 비트 4 는 "이어진 차례",
// 아래 4비트 + 1 은 코드 바이트 수. 수는 7비트씩 이어 적고(윗비트 1 = 이어짐), 범위의 끝·다음 시작은 앞 값과의 차로 적는다.
// 다른 점: 코드 → 값 표를 (바이트 수, 코드)로 담는다(line-cmap-table.ts). 4바이트를 넘는 코드는 담지 않는다.
import { addBfRange, addCidRange, addCodespace, bytesToInt, newTable, setEntry, type Budget, type CodeTable } from "./line-cmap-table.ts";

const MAX_NUM_SIZE = 16;
const UCS2_SIZE = 1; // bfchar·bfrange 의 원본 쪽(CID)은 늘 2바이트

/** 같은 길이 바이트 수 a += b (큰 자리부터, 넘침 버림) */
function addHex(a: Uint8Array, b: Uint8Array, size: number): void {
  let c = 0;
  for (let i = size; i >= 0; i--) {
    c += a[i]! + b[i]!;
    a[i] = c & 255;
    c >>= 8;
  }
}
function incHex(a: Uint8Array, size: number): void {
  let c = 1;
  for (let i = size; i >= 0 && c > 0; i--) {
    c += a[i]!;
    a[i] = c & 255;
    c >>= 8;
  }
}
const toInt = (a: Uint8Array, size: number): number => bytesToInt(a, size + 1);
const toStr = (a: Uint8Array, size: number): string => String.fromCharCode(...a.subarray(0, size + 1));

class Reader {
  pos = 0;
  private readonly tmp = new Uint8Array(19);
  private readonly d: Uint8Array;
  constructor(d: Uint8Array) { this.d = d; }
  byte(): number { return this.pos < this.d.length ? this.d[this.pos++]! : -1; }
  number(): number {
    let n = 0;
    let last: boolean;
    do {
      const b = this.byte();
      if (b < 0) throw new RangeError("bcmap 이 중간에 끝남");
      last = (b & 0x80) === 0;
      n = (n << 7) | (b & 0x7f);
    } while (!last);
    return n;
  }
  signed(): number { const n = this.number(); return n & 1 ? ~(n >>> 1) : n >>> 1; }
  hex(num: Uint8Array, size: number): void {
    if (this.pos + size + 1 > this.d.length) throw new RangeError("bcmap 이 중간에 끝남");
    num.set(this.d.subarray(this.pos, this.pos + size + 1));
    this.pos += size + 1;
  }
  hexNumber(num: Uint8Array, size: number): void {
    let sp = 0;
    let last: boolean;
    do {
      const b = this.byte();
      if (b < 0 || sp >= this.tmp.length) throw new RangeError("bcmap 의 수가 깨짐");
      last = (b & 0x80) === 0;
      this.tmp[sp++] = b & 0x7f;
    } while (!last);
    // PDF.js 는 모은 7비트 조각을 다 쓴 뒤에도 0 을 채워 끝까지 돈다(stack.length 가 늘 참) — 같은 결과가 되게 0 을 쓴다
    let buffer = 0;
    let bits = 0;
    for (let i = size; i >= 0; i--) {
      while (bits < 8) { buffer |= (sp > 0 ? this.tmp[--sp]! : 0) << bits; bits += 7; }
      num[i] = buffer & 255;
      buffer >>= 8;
      bits -= 8;
    }
  }
}

/** 부호 있는 차(맨 아래 비트가 부호) */
function readHexSigned(r: Reader, num: Uint8Array, size: number): void {
  r.hexNumber(num, size);
  const sign = num[size]! & 1 ? 255 : 0;
  let c = 0;
  for (let i = 0; i <= size; i++) { c = ((c & 1) << 8) | num[i]!; num[i] = (c >> 1) ^ sign; }
}

/** 길이 + 글자 코드들로 적힌 이름(주석·usecmap) */
function readString(r: Reader): string {
  const len = r.number();
  if (len > 256) throw new RangeError("bcmap 이름이 너무 김");
  let s = "";
  for (let i = 0; i < len; i++) s += String.fromCharCode(r.number());
  return s;
}

interface Ctx { readonly r: Reader; readonly t: CodeTable; readonly size: number; readonly seq: boolean; readonly count: number }
const B = () => ({ start: new Uint8Array(MAX_NUM_SIZE), end: new Uint8Array(MAX_NUM_SIZE), tmp: new Uint8Array(MAX_NUM_SIZE) });

/** 범위 레코드(codespace 0 · notdef 1 · cidrange 3)를 차례로 읽어 넘긴다 */
function ranges({ r, size, seq, count }: Ctx, withValue: boolean, take: (lo: number, hi: number, value: number) => void, allowSeq: boolean): void {
  const { start, end } = B();
  r.hex(start, size);
  r.hexNumber(end, size);
  addHex(end, start, size);
  take(toInt(start, size), toInt(end, size), withValue ? r.number() : 0);
  for (let i = 1; i < count; i++) {
    incHex(end, size);
    if (allowSeq && seq) start.set(end);
    else { r.hexNumber(start, size); addHex(start, end, size); }
    r.hexNumber(end, size);
    addHex(end, start, size);
    take(toInt(start, size), toInt(end, size), withValue ? r.number() : 0);
  }
}

function cidChars({ r, t, size, seq, count }: Ctx): void {
  const { start: char, tmp } = B();
  r.hex(char, size);
  let code = r.number();
  if (size < 4) setEntry(t, size + 1, toInt(char, size), code);
  for (let i = 1; i < count; i++) {
    incHex(char, size);
    if (!seq) { r.hexNumber(tmp, size); addHex(char, tmp, size); }
    code = r.signed() + (code + 1);
    if (size < 4) setEntry(t, size + 1, toInt(char, size), code);
  }
}

function bfChars({ r, t, size, seq, count }: Ctx): void {
  const { start: char, end: charCode, tmp } = B();
  r.hex(char, UCS2_SIZE);
  r.hex(charCode, size);
  setEntry(t, UCS2_SIZE + 1, toInt(char, UCS2_SIZE), toStr(charCode, size));
  for (let i = 1; i < count; i++) {
    incHex(char, UCS2_SIZE);
    if (!seq) { r.hexNumber(tmp, UCS2_SIZE); addHex(char, tmp, UCS2_SIZE); }
    incHex(charCode, size);
    readHexSigned(r, tmp, size);
    addHex(charCode, tmp, size);
    setEntry(t, UCS2_SIZE + 1, toInt(char, UCS2_SIZE), toStr(charCode, size));
  }
}

function bfRanges({ r, t, size, seq, count }: Ctx): void {
  const { start, end, tmp: charCode } = B();
  r.hex(start, UCS2_SIZE);
  r.hexNumber(end, UCS2_SIZE);
  addHex(end, start, UCS2_SIZE);
  r.hex(charCode, size);
  addBfRange(t, UCS2_SIZE + 1, toInt(start, UCS2_SIZE), toInt(end, UCS2_SIZE), toStr(charCode, size));
  for (let i = 1; i < count; i++) {
    incHex(end, UCS2_SIZE);
    if (!seq) { r.hexNumber(start, UCS2_SIZE); addHex(start, end, UCS2_SIZE); } else start.set(end);
    r.hexNumber(end, UCS2_SIZE);
    addHex(end, start, UCS2_SIZE);
    r.hex(charCode, size);
    addBfRange(t, UCS2_SIZE + 1, toInt(start, UCS2_SIZE), toInt(end, UCS2_SIZE), toStr(charCode, size));
  }
}

function record(c: Ctx, type: number): void {
  const { t, size } = c;
  if (type === 0) ranges(c, false, (lo, hi) => addCodespace(t, size + 1, lo, hi), false);
  else if (type === 1) ranges(c, true, () => {}, false);
  else if (type === 2) cidChars(c);
  else if (type === 3) ranges(c, true, (lo, hi, cid) => { if (size < 4) addCidRange(t, size + 1, lo, hi, cid); }, true);
  else if (type === 4) bfChars(c);
  else if (type === 5) bfRanges(c);
  else throw new RangeError(`bcmap 의 모르는 레코드 종류: ${type}`);
}

/**
 * bcmap 을 표로 읽는다. 깨졌거나 budget(읽는 쪽의 항목 예산 — 넣는 대로 센다)을 넘으면 RangeError. usecmap 이름은 표의 useName 에 둔다
 * (따라가지 않는다)
 */
export function readBinaryCMap(data: Uint8Array, budget?: Budget): CodeTable {
  const t = newTable(budget);
  const r = new Reader(data);
  const head = r.byte();
  if (head < 0) throw new RangeError("빈 bcmap");
  t.vertical = (head & 1) !== 0;
  for (let b = r.byte(); b >= 0; b = r.byte()) {
    const type = b >> 5;
    if (type === 7) {
      const sub = b & 0x1f;
      if (sub === 0) readString(r);
      else if (sub === 1) t.useName = readString(r);
      continue;
    }
    const size = b & 15;
    record({ r, t, size, seq: (b & 0x10) !== 0, count: r.number() }, type);
  }
  return t;
}
