// 합성 폰트(Type0)의 인코딩 CMap: 바이트 → (코드, 길이) → CID.
// - 내장 CMap(스트림): codespacerange·cidrange·cidchar·usecmap 을 읽는다(notdefrange 는 무시).
// - 미리 정의된 CMap(KSCms-UHC-H 등): pdfjs-dist 설치본의 cmaps/*.bcmap 을 읽는다.
//   이진 형식 해석은 pdfjs-dist 6.5.438 legacy/build/pdf.worker.mjs 의 BinaryCMapReader·BinaryCMapStream 을 옮긴 것이다.
// - 코드 길이 결정은 pdfjs CMap.readCharCode 와 같다: 1바이트부터 늘려 가며 그 길이의 codespace 범위(수치 비교)에 들면 확정.
//   어느 범위에도 안 들면 길이 1·cid null(→ 부르는 쪽이 unsupported 로 표시).
import { readFileSync } from 'node:fs';
import { predefinedCMapPath } from './pdfjs-data.mjs';

export function newCMap() {
  return { codespace: [[], [], [], []], single: new Map(), ranges: [], bf: new Map(), vertical: false, name: null };
}
const key = (len, code) => len * 0x100000000 + code;

// 다른 CMap(usecmap)의 내용을 먼저 넣는다.
function absorb(dst, src) {
  src.codespace.forEach((r, n) => dst.codespace[n].push(...r));
  for (const [k, v] of src.single) dst.single.set(k, v);
  dst.ranges.push(...src.ranges);
  for (const [k, v] of src.bf) dst.bf.set(k, v);
  dst.vertical = dst.vertical || src.vertical;
}

const hexNum = (h) => parseInt(h, 16) >>> 0;

// 내장 CMap 스트림(글자열). loadUse(name) 는 usecmap 이름을 CMap 으로 돌려준다.
export function parseEmbeddedCMap(text, loadUse = loadPredefinedCMap) {
  const cm = newCMap();
  const use = text.match(/\/([^\s/]+)\s+usecmap/);
  if (use) {
    const base = loadUse(use[1]);
    if (!base) throw new Error(`usecmap 대상 CMap 을 읽지 못함: ${use[1]}`);
    absorb(cm, base);
  }
  const wm = text.match(/\/WMode\s+(\d)/);
  if (wm) cm.vertical = wm[1] === '1';
  for (const m of text.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g)) {
    for (const p of m[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) {
      const len = p[1].length / 2;
      if (len >= 1 && len <= 4) cm.codespace[len - 1].push([hexNum(p[1]), hexNum(p[2])]);
    }
  }
  for (const m of text.matchAll(/begincidrange([\s\S]*?)endcidrange/g)) {
    for (const p of m[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(\d+)/g)) {
      cm.ranges.push({ len: p[1].length / 2, lo: hexNum(p[1]), hi: hexNum(p[2]), cid: Number(p[3]) });
    }
  }
  for (const m of text.matchAll(/begincidchar([\s\S]*?)endcidchar/g)) {
    for (const p of m[1].matchAll(/<([0-9A-Fa-f]+)>\s*(\d+)/g)) cm.single.set(key(p[1].length / 2, hexNum(p[1])), Number(p[2]));
  }
  return cm;
}

// ---- 이진 CMap(bcmap) — pdfjs BinaryCMapStream/BinaryCMapReader 를 옮김 ----
const MAX_NUM_SIZE = 16;
function hexToInt(a, size) { let n = 0; for (let i = 0; i <= size; i++) n = (n << 8) | a[i]; return n >>> 0; }
function hexToStr(a, size) { return String.fromCharCode(...a.subarray(0, size + 1)); }
function addHex(a, b, size) { let c = 0; for (let i = size; i >= 0; i--) { c += a[i] + b[i]; a[i] = c & 255; c >>= 8; } }
function incHex(a, size) { let c = 1; for (let i = size; i >= 0 && c > 0; i--) { c += a[i]; a[i] = c & 255; c >>= 8; } }

function binaryStream(data) {
  let pos = 0;
  const tmpBuf = new Uint8Array(19);
  const getByte = () => (pos < data.length ? data[pos++] : -1);
  const s = {
    getByte,
    readNumber() {
      let n = 0, last;
      do {
        const b = getByte();
        if (b < 0) throw new Error('bcmap 이 중간에 끝남');
        last = !(b & 0x80);
        n = (n << 7) | (b & 0x7f);
      } while (!last);
      return n;
    },
    readSigned() { const n = s.readNumber(); return n & 1 ? ~(n >>> 1) : n >>> 1; },
    readHex(num, size) { num.set(data.subarray(pos, pos + size + 1)); pos += size + 1; },
    readHexNumber(num, size) {
      let last, sp = 0;
      const stack = tmpBuf;
      do {
        const b = getByte();
        if (b < 0) throw new Error('bcmap 이 중간에 끝남');
        last = !(b & 0x80);
        stack[sp++] = b & 0x7f;
      } while (!last);
      let i = size, buffer = 0, bufferSize = 0;
      while (i >= 0) {
        while (bufferSize < 8 && stack.length > 0) { buffer |= stack[--sp] << bufferSize; bufferSize += 7; }
        num[i] = buffer & 255;
        i--;
        buffer >>= 8;
        bufferSize -= 8;
      }
    },
    readHexSigned(num, size) {
      s.readHexNumber(num, size);
      const sign = num[size] & 1 ? 255 : 0;
      let c = 0;
      for (let i = 0; i <= size; i++) { c = ((c & 1) << 8) | num[i]; num[i] = (c >> 1) ^ sign; }
    },
    readString() { const len = s.readNumber(); const buf = []; for (let i = 0; i < len; i++) buf.push(s.readNumber()); return String.fromCharCode(...buf); },
  };
  return s;
}

function mapBfRange(cm, low, high, dstLow) {
  const lastByte = dstLow.length - 1;
  while (low <= high) {
    cm.bf.set(low++, dstLow);
    const next = dstLow.charCodeAt(lastByte) + 1;
    if (next > 0xff) {
      dstLow = dstLow.substring(0, lastByte - 1) + String.fromCharCode(dstLow.charCodeAt(lastByte - 1) + 1) + '\x00';
      continue;
    }
    dstLow = dstLow.substring(0, lastByte) + String.fromCharCode(next);
  }
}

export function readBinaryCMap(data, loadUse = loadPredefinedCMap) {
  const cm = newCMap();
  const stream = binaryStream(data);
  cm.vertical = !!(stream.getByte() & 1);
  let useCMap = null;
  const start = new Uint8Array(MAX_NUM_SIZE), end = new Uint8Array(MAX_NUM_SIZE), char = new Uint8Array(MAX_NUM_SIZE);
  const charCode = new Uint8Array(MAX_NUM_SIZE), tmp = new Uint8Array(MAX_NUM_SIZE);
  let code, b;
  while ((b = stream.getByte()) >= 0) {
    const type = b >> 5;
    if (type === 7) {
      if ((b & 0x1f) === 0) stream.readString();
      else if ((b & 0x1f) === 1) useCMap = stream.readString();
      continue;
    }
    const sequence = !!(b & 0x10);
    const dataSize = b & 15;
    if (dataSize + 1 > MAX_NUM_SIZE) throw new Error('bcmap dataSize 가 너무 큼');
    const ucs2DataSize = 1;
    const subitemsCount = stream.readNumber();
    switch (type) {
      case 0: // codespacerange
        stream.readHex(start, dataSize); stream.readHexNumber(end, dataSize); addHex(end, start, dataSize);
        if (dataSize < 4) cm.codespace[dataSize].push([hexToInt(start, dataSize), hexToInt(end, dataSize)]);
        for (let i = 1; i < subitemsCount; i++) {
          incHex(end, dataSize); stream.readHexNumber(start, dataSize); addHex(start, end, dataSize);
          stream.readHexNumber(end, dataSize); addHex(end, start, dataSize);
          if (dataSize < 4) cm.codespace[dataSize].push([hexToInt(start, dataSize), hexToInt(end, dataSize)]);
        }
        break;
      case 1: // notdefrange (무시)
        stream.readHex(start, dataSize); stream.readHexNumber(end, dataSize); addHex(end, start, dataSize); stream.readNumber();
        for (let i = 1; i < subitemsCount; i++) {
          incHex(end, dataSize); stream.readHexNumber(start, dataSize); addHex(start, end, dataSize);
          stream.readHexNumber(end, dataSize); addHex(end, start, dataSize); stream.readNumber();
        }
        break;
      case 2: // cidchar
        stream.readHex(char, dataSize); code = stream.readNumber();
        cm.single.set(key(dataSize + 1, hexToInt(char, dataSize)), code);
        for (let i = 1; i < subitemsCount; i++) {
          incHex(char, dataSize);
          if (!sequence) { stream.readHexNumber(tmp, dataSize); addHex(char, tmp, dataSize); }
          code = stream.readSigned() + (code + 1);
          cm.single.set(key(dataSize + 1, hexToInt(char, dataSize)), code);
        }
        break;
      case 3: // cidrange
        stream.readHex(start, dataSize); stream.readHexNumber(end, dataSize); addHex(end, start, dataSize);
        code = stream.readNumber();
        cm.ranges.push({ len: dataSize + 1, lo: hexToInt(start, dataSize), hi: hexToInt(end, dataSize), cid: code });
        for (let i = 1; i < subitemsCount; i++) {
          incHex(end, dataSize);
          if (!sequence) { stream.readHexNumber(start, dataSize); addHex(start, end, dataSize); } else start.set(end);
          stream.readHexNumber(end, dataSize); addHex(end, start, dataSize);
          code = stream.readNumber();
          cm.ranges.push({ len: dataSize + 1, lo: hexToInt(start, dataSize), hi: hexToInt(end, dataSize), cid: code });
        }
        break;
      case 4: // bfchar (UCS2 CMap: CID → 유니코드 바이트)
        stream.readHex(char, ucs2DataSize); stream.readHex(charCode, dataSize);
        cm.bf.set(hexToInt(char, ucs2DataSize), hexToStr(charCode, dataSize));
        for (let i = 1; i < subitemsCount; i++) {
          incHex(char, ucs2DataSize);
          if (!sequence) { stream.readHexNumber(tmp, ucs2DataSize); addHex(char, tmp, ucs2DataSize); }
          incHex(charCode, dataSize); stream.readHexSigned(tmp, dataSize); addHex(charCode, tmp, dataSize);
          cm.bf.set(hexToInt(char, ucs2DataSize), hexToStr(charCode, dataSize));
        }
        break;
      case 5: // bfrange
        stream.readHex(start, ucs2DataSize); stream.readHexNumber(end, ucs2DataSize); addHex(end, start, ucs2DataSize);
        stream.readHex(charCode, dataSize);
        mapBfRange(cm, hexToInt(start, ucs2DataSize), hexToInt(end, ucs2DataSize), hexToStr(charCode, dataSize));
        for (let i = 1; i < subitemsCount; i++) {
          incHex(end, ucs2DataSize);
          if (!sequence) { stream.readHexNumber(start, ucs2DataSize); addHex(start, end, ucs2DataSize); } else start.set(end);
          stream.readHexNumber(end, ucs2DataSize); addHex(end, start, ucs2DataSize);
          stream.readHex(charCode, dataSize);
          mapBfRange(cm, hexToInt(start, ucs2DataSize), hexToInt(end, ucs2DataSize), hexToStr(charCode, dataSize));
        }
        break;
      default:
        throw new Error(`bcmap 의 알 수 없는 형식: ${type}`);
    }
  }
  if (useCMap) {
    const base = loadUse(useCMap);
    if (!base) throw new Error(`usecmap 대상 CMap 을 읽지 못함: ${useCMap}`);
    const merged = newCMap();
    absorb(merged, base);
    absorb(merged, cm);
    return merged;
  }
  return cm;
}

const predefinedCache = new Map();
// 미리 정의된 CMap 을 이름으로 읽는다. 설치본에 없으면 null.
export function loadPredefinedCMap(name) {
  if (predefinedCache.has(name)) return predefinedCache.get(name);
  const path = predefinedCMapPath(name);
  const cm = path ? readBinaryCMap(new Uint8Array(readFileSync(path))) : null;
  if (cm) cm.name = name;
  predefinedCache.set(name, cm);
  return cm;
}

export function lookupCid(cm, code, len) {
  const s = cm.single.get(key(len, code));
  if (s !== undefined) return s;
  for (const r of cm.ranges) if (r.len === len && code >= r.lo && code <= r.hi) return r.cid + (code - r.lo);
  return null;
}

// 바이트열을 코드로 자른다. 결과: [{ code, len, cid, inCodespace }]. cid 는 CMap 에 대응이 없으면 null.
export function decodeWithCMap(cm, bytes) {
  const out = [];
  let i = 0;
  while (i < bytes.length) {
    let c = 0, hit = 0;
    for (let n = 0; n < 4 && i + n < bytes.length; n++) {
      c = ((c << 8) | bytes[i + n]) >>> 0;
      if (cm.codespace[n].some(([lo, hi]) => c >= lo && c <= hi)) { hit = n + 1; break; }
    }
    if (!hit) { out.push({ code: bytes[i], len: 1, cid: null, inCodespace: false }); i += 1; continue; }
    out.push({ code: c, len: hit, cid: lookupCid(cm, c, hit), inCodespace: true });
    i += hit;
  }
  return out;
}

// UCS2 CMap(Adobe-Korea1-UCS2 등) 으로 CID → 유니코드. pdfjs buildToUnicode 와 같이 2바이트씩 묶는다.
export function ucs2Text(ucs2, cid) {
  const s = ucs2?.bf.get(cid);
  if (!s) return null;
  const buf = [];
  for (let k = 0; k + 1 < s.length; k += 2) buf.push((s.charCodeAt(k) << 8) + s.charCodeAt(k + 1));
  return String.fromCharCode(...buf);
}
