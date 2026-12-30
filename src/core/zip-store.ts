// 압축 없는(stored) ZIP 쓰기. ZIP 규격(PKWARE APPNOTE)의 방식 0 만 쓰고 ZIP64 는 쓰지 않는다.
// 나누기 결과(PDF 여러 개)를 한 파일로 내려받게 하려고 새 라이브러리 없이 직접 만든다.

/** 끝 기록의 항목 수 칸(16비트)에 들어가는 최댓값 */
export const ZIP_MAX_ENTRIES = 65_535;
/** 크기·위치 칸(32비트)에 들어가는 최댓값. 전체 길이도 이것을 넘기지 않는다 */
export const ZIP_MAX_BYTES = 0xffff_ffff;

const LOCAL_HEADER_SIZE = 30;
const CENTRAL_ENTRY_SIZE = 46;
const END_RECORD_SIZE = 22;
const MAX_NAME_BYTES = 0xffff;
/** 풀 때 필요한 판: 2.0(stored·폴더 없음이면 충분) */
const VERSION = 20;
/**
 * 만든 판: 윗바이트 3(Unix) + 아랫바이트 2.0.
 * 윗바이트가 0(MS-DOS)이면 macOS 의 `/usr/bin/unzip`(Info-ZIP 6.00, 유니코드 지원 없이 빌드돼 깃발 11번을 보지 않는다)이
 * 이름을 OEM 코드 페이지로 보고 바꿔 한글 이름이 깨진다(실측). Unix 로 적으면 이름 바이트를 그대로 쓴다.
 */
const VERSION_MADE_BY = (3 << 8) | VERSION;
/**
 * 바깥 속성: 윗 16비트 = Unix 파일 방식 일반 파일 0644. 만든 판이 Unix 인데 0 이면 Info-ZIP 이
 * 권한 000 으로 풀어 읽을 수 없는 파일이 된다(실측). 아래 16비트(DOS 속성)는 0.
 */
const EXTERNAL_ATTRS = (0o100644 << 16) >>> 0;
/** 깃발 11번 비트: 이름이 UTF-8 이다 */
const FLAG_UTF8 = 0x0800;
const METHOD_STORED = 0;

export type ZipLimitReason = "too-many" | "too-large" | "bad-name";

const LIMIT_MESSAGE: Record<ZipLimitReason, string> = {
  "too-many": `ZIP 항목은 ${ZIP_MAX_ENTRIES}개까지다`,
  "too-large": "ZIP 전체 크기가 4GB 한도(ZIP64 미지원)를 넘는다",
  "bad-name": "ZIP 항목 이름이 올바르지 않거나 이미 있다",
};

export class ZipLimitError extends RangeError {
  readonly reason: ZipLimitReason;

  constructor(reason: ZipLimitReason, message: string = LIMIT_MESSAGE[reason]) {
    super(message);
    this.name = "ZipLimitError";
    this.reason = reason;
  }
}

// CRC-32(반사 다항식 0xEDB88320) 표. 모듈에서 한 번만 만든다
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32. 결과는 부호 없는 32비트 정수 */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

interface DosStamp {
  readonly time: number;
  readonly date: number;
}

/** 지역 시각을 DOS 시각·날짜로. 1980년 앞·2107년 뒤는 표현 가능한 끝으로 자른다 */
function toDosStamp(d: Date): DosStamp {
  if (Number.isNaN(d.getTime())) throw new RangeError("ZIP 시각이 올바른 날짜가 아니다");
  const year = d.getFullYear();
  if (year < 1980) return { time: 0, date: (1 << 5) | 1 };
  if (year > 2107) return { time: (23 << 11) | (59 << 5) | 29, date: (127 << 9) | (12 << 5) | 31 };
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

const encoder = new TextEncoder();

/** 이름을 NFC 로 정규화해 UTF-8 로. 경로·특수 이름·너무 긴 이름은 bad-name */
function encodeName(name: string): { readonly nfc: string; readonly bytes: Uint8Array } {
  const nfc = name.normalize("NFC");
  if (nfc === "" || nfc === "." || nfc === ".." || /[/\\\u0000]/.test(nfc)) {
    throw new ZipLimitError("bad-name");
  }
  const bytes = encoder.encode(nfc);
  if (bytes.length > MAX_NAME_BYTES) throw new ZipLimitError("bad-name");
  return { nfc, bytes };
}

interface EntryInfo {
  readonly name: Uint8Array;
  readonly crc: number;
  readonly size: number;
  readonly offset: number;
}

/** 로컬 머리와 중앙 목록 항목이 같은 순서로 갖는 칸(필요한 판부터 이름 길이까지)을 적는다 */
function writeCommon(view: DataView, at: number, e: EntryInfo, stamp: DosStamp): void {
  view.setUint16(at, VERSION, true);
  view.setUint16(at + 2, FLAG_UTF8, true);
  view.setUint16(at + 4, METHOD_STORED, true);
  view.setUint16(at + 6, stamp.time, true);
  view.setUint16(at + 8, stamp.date, true);
  view.setUint32(at + 10, e.crc, true);
  view.setUint32(at + 14, e.size, true); // 압축 크기 = 원래 크기
  view.setUint32(at + 18, e.size, true);
  view.setUint16(at + 22, e.name.length, true);
}

function localHeader(e: EntryInfo, stamp: DosStamp): Uint8Array {
  const out = new Uint8Array(LOCAL_HEADER_SIZE + e.name.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x04034b50, true);
  writeCommon(view, 4, e, stamp);
  // 28: 덧붙임 길이 0
  out.set(e.name, LOCAL_HEADER_SIZE);
  return out;
}

function writeCentralEntry(view: DataView, out: Uint8Array, at: number, e: EntryInfo, stamp: DosStamp): void {
  view.setUint32(at, 0x02014b50, true);
  view.setUint16(at + 4, VERSION_MADE_BY, true);
  writeCommon(view, at + 6, e, stamp);
  // 30·32·34·36: 덧붙임·설명 길이, 디스크 번호, 안쪽 속성 모두 0
  view.setUint32(at + 38, EXTERNAL_ATTRS, true);
  view.setUint32(at + 42, e.offset, true);
  out.set(e.name, at + CENTRAL_ENTRY_SIZE);
}

function writeEndRecord(view: DataView, at: number, count: number, cdSize: number, cdStart: number): void {
  view.setUint32(at, 0x06054b50, true);
  // 4·6: 디스크 번호 0
  view.setUint16(at + 8, count, true);
  view.setUint16(at + 10, count, true);
  view.setUint32(at + 12, cdSize, true);
  view.setUint32(at + 16, cdStart, true);
  // 20: 설명 길이 0
}

export type ZipContent = Uint8Array | { readonly byteLength: number; readonly crc: number };

export interface ZipWriter {
  /** 항목 하나를 더하고 그 항목의 로컬 머리 바이트를 돌려준다. 호출한 쪽은 머리 뒤에 내용 바이트를 그대로 잇는다 */
  add(name: string, content: ZipContent): Uint8Array;
  /** 중앙 목록과 끝 기록 */
  finish(): Uint8Array;
}

/** 내용의 크기와 CRC. 미리 잰 값이면 내용을 읽지 않는다 */
function measure(content: ZipContent): { readonly size: number; readonly crc: number } {
  if (content instanceof Uint8Array) return { size: content.byteLength, crc: crc32(content) };
  const { byteLength: size, crc } = content;
  if (!Number.isSafeInteger(size) || size < 0) throw new RangeError("ZIP 항목 크기가 올바르지 않다");
  if (!Number.isInteger(crc) || crc < 0 || crc > 0xffff_ffff) throw new RangeError("ZIP 항목 CRC 가 올바르지 않다");
  return { size, crc };
}

/**
 * 항목이 0개인 finish 는 규격상 유효한 22바이트 ZIP 이지만 일부 도구가 거부한다
 * (`unzip -t` 는 종료 1, macOS `ditto -x -k` 는 실패). 사용자에게 줄 묶음은 0개로 부르지 않는다.
 */
export function createZipWriter(opts?: { date?: Date }): ZipWriter {
  const stamp = toDosStamp(opts?.date ?? new Date());
  const entries: EntryInfo[] = [];
  const seen = new Set<string>();
  let offset = 0; // 지금까지 쓴 로컬 머리 + 내용의 길이 = 다음 로컬 머리 위치
  let cdSize = 0;
  let finished = false;

  return {
    add(name, content) {
      if (finished) throw new Error("ZIP 쓰개는 이미 finish 됐다");
      const { nfc, bytes } = encodeName(name);
      const key = nfc.toLowerCase();
      if (seen.has(key)) throw new ZipLimitError("bad-name");
      if (entries.length >= ZIP_MAX_ENTRIES) throw new ZipLimitError("too-many");
      const { size, crc } = measure(content);
      const entryCd = CENTRAL_ENTRY_SIZE + bytes.length;
      const total = offset + LOCAL_HEADER_SIZE + bytes.length + size + cdSize + entryCd + END_RECORD_SIZE;
      // 전체 길이가 한도 안이면 항목 크기·머리 위치·중앙 목록 크기·시작 위치도 모두 한도 안이다
      if (size > ZIP_MAX_BYTES || total > ZIP_MAX_BYTES) throw new ZipLimitError("too-large");
      const entry: EntryInfo = { name: bytes, crc, size, offset };
      const head = localHeader(entry, stamp);
      // 검사를 모두 통과한 뒤에만 상태를 바꾼다
      entries.push(entry);
      seen.add(key);
      offset += head.length + size;
      cdSize += entryCd;
      return head;
    },
    finish() {
      if (finished) throw new Error("ZIP 쓰개의 finish 는 한 번만 부를 수 있다");
      finished = true;
      const out = new Uint8Array(cdSize + END_RECORD_SIZE);
      const view = new DataView(out.buffer);
      let at = 0;
      for (const e of entries) {
        writeCentralEntry(view, out, at, e, stamp);
        at += CENTRAL_ENTRY_SIZE + e.name.length;
      }
      writeEndRecord(view, at, entries.length, cdSize, offset);
      return out;
    },
  };
}

/** 작은 묶음·시험용: 전부 이어 붙인 바이트. 항목 0개면 일부 도구가 거부하는 빈 ZIP 이다(createZipWriter 주석 참고) */
export function zipStored(entries: readonly { name: string; bytes: Uint8Array }[], opts?: { date?: Date }): Uint8Array {
  const writer = createZipWriter(opts);
  const parts: Uint8Array[] = [];
  for (const e of entries) parts.push(writer.add(e.name, e.bytes), e.bytes);
  parts.push(writer.finish());
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
