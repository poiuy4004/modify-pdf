import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32 as zlibCrc32 } from "node:zlib";
import { randomBytes } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  crc32,
  createZipWriter,
  ZIP_MAX_BYTES,
  ZIP_MAX_ENTRIES,
  ZipLimitError,
  zipStored,
} from "./zip-store.ts";

const enc = new TextEncoder();
const u8 = (s: string) => enc.encode(s);
/** 지역 시각 2026-12-07 13:45:10 */
const DATE = new Date(2026, 11, 7, 13, 45, 10);

function u16(b: Uint8Array, at: number): number {
  return new DataView(b.buffer, b.byteOffset, b.byteLength).getUint16(at, true);
}
function u32(b: Uint8Array, at: number): number {
  return new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(at, true);
}
function hex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(" ");
}
function assertLimit(fn: () => unknown, reason: ZipLimitError["reason"]): void {
  assert.throws(fn, (e: unknown) => {
    assert.ok(e instanceof ZipLimitError, "ZipLimitError 여야 한다");
    assert.ok(e instanceof RangeError, "RangeError 를 이어받는다");
    assert.equal(e.reason, reason);
    return true;
  });
}

test("상수", () => {
  assert.equal(ZIP_MAX_ENTRIES, 65_535);
  assert.equal(ZIP_MAX_BYTES, 0xffff_ffff);
});

test("crc32: 알려진 값", () => {
  assert.equal(crc32(new Uint8Array(0)), 0x00000000);
  assert.equal(crc32(u8("a")), 0xe8b7be43);
  assert.equal(crc32(u8("123456789")), 0xcbf43926);
  assert.equal(crc32(u8("The quick brown fox jumps over the lazy dog")), 0x414fa339);
  assert.equal(crc32(u8("hello")), 0x3610a686);
});

test("crc32: node:zlib 의 crc32 와 무작위 입력 100개가 같다(부호 없는 값)", () => {
  for (let i = 0; i < 100; i++) {
    const len = i === 0 ? 0 : Math.floor(Math.random() * 5000);
    const bytes = new Uint8Array(randomBytes(len));
    const got = crc32(bytes);
    assert.ok(got >= 0 && got <= 0xffff_ffff && Number.isInteger(got));
    assert.equal(got, zlibCrc32(bytes) >>> 0, `길이 ${len}`);
  }
});

test("crc32: 더 큰 버퍼의 일부를 가리키는 보기도 그 부분만 센다", () => {
  const whole = u8("xx123456789yy");
  assert.equal(crc32(whole.subarray(2, 11)), 0xcbf43926);
});

test("로컬 파일 머리: 바이트 단위", () => {
  const zip = zipStored([{ name: "a.txt", bytes: u8("hello") }], { date: DATE });
  assert.equal(hex(zip.subarray(0, 4)), "50 4b 03 04");
  assert.equal(hex(zip.subarray(4, 6)), "14 00");
  assert.equal(hex(zip.subarray(6, 8)), "00 08");
  assert.equal(hex(zip.subarray(8, 10)), "00 00");
  assert.equal(hex(zip.subarray(10, 12)), "a5 6d");
  assert.equal(hex(zip.subarray(12, 14)), "87 5d");
  assert.equal(hex(zip.subarray(14, 18)), "86 a6 10 36");
  assert.equal(hex(zip.subarray(18, 22)), "05 00 00 00");
  assert.equal(hex(zip.subarray(22, 26)), "05 00 00 00");
  assert.equal(hex(zip.subarray(26, 28)), "05 00");
  assert.equal(hex(zip.subarray(28, 30)), "00 00");
  assert.deepEqual(zip.subarray(30, 35), u8("a.txt"));
  assert.deepEqual(zip.subarray(35, 40), u8("hello"));
});

test("중앙 목록 항목과 끝 기록: 바이트 단위", () => {
  const zip = zipStored([{ name: "a.txt", bytes: u8("hello") }], { date: DATE });
  assert.equal(zip.length, 40 + 51 + 22);
  const c = zip.subarray(40, 91);
  assert.equal(hex(c.subarray(0, 4)), "50 4b 01 02");
  // 만든 판: 윗바이트 3(Unix) + 2.0 — macOS unzip 이 한글 이름을 OEM 으로 바꾸지 않게(brief 의 20 에서 바뀜)
  assert.equal(hex(c.subarray(4, 6)), "14 03");
  assert.equal(u16(c, 6), 20); // 필요한 판
  assert.equal(u16(c, 8), 0x0800);
  assert.equal(u16(c, 10), 0);
  assert.equal(u16(c, 12), 0x6da5);
  assert.equal(u16(c, 14), 0x5d87);
  assert.equal(u32(c, 16), 0x3610a686);
  assert.equal(u32(c, 20), 5);
  assert.equal(u32(c, 24), 5);
  assert.equal(u16(c, 28), 5); // 이름 길이
  assert.equal(u16(c, 30), 0); // 덧붙임
  assert.equal(u16(c, 32), 0); // 설명
  assert.equal(u16(c, 34), 0); // 디스크 번호
  assert.equal(u16(c, 36), 0); // 안쪽 속성
  assert.equal(u32(c, 38), 0x81a4_0000); // 바깥 속성: Unix 일반 파일 0644(0 이면 권한 000 으로 풀린다)
  assert.equal(u32(c, 42), 0); // 로컬 머리 위치
  assert.deepEqual(c.subarray(46), u8("a.txt"));
  const e = zip.subarray(91);
  assert.equal(hex(e.subarray(0, 4)), "50 4b 05 06");
  assert.equal(u16(e, 4), 0);
  assert.equal(u16(e, 6), 0);
  assert.equal(u16(e, 8), 1);
  assert.equal(u16(e, 10), 1);
  assert.equal(u32(e, 12), 46 + 5);
  assert.equal(u32(e, 16), 30 + 5 + 5);
  assert.equal(u16(e, 20), 0);
});

test("항목 둘: 둘째 로컬 머리 위치 = 첫 항목의 30 + 이름 + 내용", () => {
  const zip = zipStored(
    [
      { name: "one.pdf", bytes: u8("1234") },
      { name: "two.pdf", bytes: u8("abc") },
    ],
    { date: DATE },
  );
  const first = 30 + 7 + 4;
  assert.equal(hex(zip.subarray(first, first + 4)), "50 4b 03 04");
  const cdStart = first + 30 + 7 + 3;
  assert.equal(u32(zip, cdStart + 42), 0);
  const second = cdStart + 46 + 7;
  assert.equal(u32(zip, second + 42), first);
  const end = second + 46 + 7;
  assert.equal(u16(zip, end + 8), 2);
  assert.equal(u16(zip, end + 10), 2);
  assert.equal(u32(zip, end + 12), (46 + 7) * 2);
  assert.equal(u32(zip, end + 16), cdStart);
  assert.equal(zip.length, end + 22);
});

test("쓰개: add 는 머리만 돌려주고 내용을 복사하지 않는다, 이어 붙이면 zipStored 와 같다", () => {
  const content = u8("hello");
  const w = createZipWriter({ date: DATE });
  const head = w.add("a.txt", content);
  assert.equal(head.length, 35);
  const tail = w.finish();
  const joined = new Uint8Array(head.length + content.length + tail.length);
  joined.set(head, 0);
  joined.set(content, head.length);
  joined.set(tail, head.length + content.length);
  assert.deepEqual(joined, zipStored([{ name: "a.txt", bytes: content }], { date: DATE }));
});

test("쓰개: { byteLength, crc } 로 넘기면 그 값으로 머리를 만든다", () => {
  const w = createZipWriter({ date: DATE });
  const head = w.add("a.txt", { byteLength: 5, crc: 0x3610a686 });
  const w2 = createZipWriter({ date: DATE });
  assert.deepEqual(head, w2.add("a.txt", u8("hello")));
  assert.deepEqual(w.finish(), w2.finish());
});

test("한글 이름: UTF-8 바이트 수와 깃발 0x0800, NFD 로 넘겨도 NFC 바이트로 적힌다", () => {
  const nfc = "보고서-1.pdf".normalize("NFC");
  const nfd = nfc.normalize("NFD");
  assert.notEqual(nfc, nfd);
  const nameBytes = u8(nfc);
  assert.equal(nameBytes.length, 3 * 3 + 6);
  for (const name of [nfc, nfd]) {
    const zip = zipStored([{ name, bytes: u8("x") }], { date: DATE });
    assert.equal(u16(zip, 6), 0x0800);
    assert.equal(u16(zip, 26), nameBytes.length);
    assert.deepEqual(zip.subarray(30, 30 + nameBytes.length), nameBytes);
    const cd = 30 + nameBytes.length + 1;
    assert.equal(u16(zip, cd + 8), 0x0800);
    assert.deepEqual(zip.subarray(cd + 46, cd + 46 + nameBytes.length), nameBytes);
  }
});

test("NFD 와 NFC 로 같은 이름 두 번은 중복이다", () => {
  const w = createZipWriter({ date: DATE });
  w.add("보고서.pdf".normalize("NFC"), u8(""));
  assertLimit(() => w.add("보고서.pdf".normalize("NFD"), u8("")), "bad-name");
});

test("시각: 1975년은 1980-01-01 00:00:00, 초 59 는 29, 2108년은 2107-12-31 23:59:58", () => {
  const at = (d: Date) => {
    const z = zipStored([{ name: "a", bytes: u8("") }], { date: d });
    return { time: u16(z, 10), date: u16(z, 12) };
  };
  assert.deepEqual(at(new Date(1975, 5, 15, 12, 30, 40)), { time: 0, date: 0x0021 });
  assert.equal(at(new Date(2026, 11, 7, 13, 45, 59)).time & 0x1f, 29);
  assert.deepEqual(at(new Date(2108, 0, 1, 0, 0, 0)), {
    time: (23 << 11) | (59 << 5) | 29,
    date: (127 << 9) | (12 << 5) | 31,
  });
  assert.deepEqual(at(new Date(1980, 0, 1, 0, 0, 0)), { time: 0, date: 0x0021 });
  // 경계 바로 안쪽·바깥쪽: 1979 는 자르고(던지지 않는다), 2107 은 그대로 적는다
  assert.deepEqual(at(new Date(1979, 11, 31, 23, 59, 59)), { time: 0, date: 0x0021 });
  assert.deepEqual(at(new Date(2107, 5, 15, 12, 0, 0)), {
    time: 12 << 11,
    date: (127 << 9) | (6 << 5) | 15,
  });
  assert.deepEqual(at(new Date(2107, 11, 31, 23, 59, 59)), {
    time: (23 << 11) | (59 << 5) | 29,
    date: (127 << 9) | (12 << 5) | 31,
  });
});

test("시각: 모든 항목이 쓰개를 만들 때 정한 같은 시각을 쓴다(date 없으면 지금)", () => {
  const w = createZipWriter();
  const a = w.add("a", u8(""));
  const b = w.add("b", u8(""));
  assert.equal(u16(a, 10), u16(b, 10));
  assert.equal(u16(a, 12), u16(b, 12));
  // 해가 바뀌는 순간에 흔들리지 않게 쓰개를 만들기 전·후의 연도 둘 다 허용한다
  const before = new Date().getFullYear();
  const w2 = createZipWriter();
  const after = new Date().getFullYear();
  const year = (u16(w2.add("c", u8("")), 12) >> 9) + 1980;
  assert.ok(year >= before && year <= after, `연도 ${year} 가 ${before}~${after} 밖이다`);
});

test("이름 오류는 모두 bad-name", () => {
  for (const name of ["", "a/b.pdf", "a\\b.pdf", "/abs.pdf", "\\abs.pdf", "a\u0000b", ".", "..", "../up.pdf"]) {
    assertLimit(() => createZipWriter({ date: DATE }).add(name, u8("")), "bad-name");
  }
  const w = createZipWriter({ date: DATE });
  w.add("x.pdf", u8(""));
  assertLimit(() => w.add("x.pdf", u8("")), "bad-name");
  const w2 = createZipWriter({ date: DATE });
  w2.add("A.pdf", u8(""));
  assertLimit(() => w2.add("a.pdf", u8("")), "bad-name");
  // 점이 든 보통 이름은 된다
  createZipWriter({ date: DATE }).add("..a.pdf", u8(""));
});

test("이름 길이: 65,535바이트는 되고 65,536바이트는 bad-name", () => {
  createZipWriter({ date: DATE }).add("a".repeat(65_535), u8(""));
  assertLimit(() => createZipWriter({ date: DATE }).add("a".repeat(65_536), u8("")), "bad-name");
  // 글자 수가 아니라 UTF-8 바이트 수로 잰다(한글 한 글자 = 3바이트)
  assertLimit(() => createZipWriter({ date: DATE }).add("가".repeat(21_846), u8("")), "bad-name");
});

test("한도: 4GB 를 넘는 항목은 too-large", () => {
  assertLimit(() => createZipWriter({ date: DATE }).add("big", { byteLength: 0x1_0000_0000, crc: 0 }), "too-large");
  assertLimit(
    () => createZipWriter({ date: DATE }).add("big", { byteLength: 0xffff_ffff - 10, crc: 0 }),
    "too-large",
  );
});

test("한도: 전체 길이가 정확히 ZIP_MAX_BYTES 면 되고 1 넘으면 too-large", () => {
  const name = "big";
  const overhead = 30 + 3 + 46 + 3 + 22;
  createZipWriter({ date: DATE }).add(name, { byteLength: ZIP_MAX_BYTES - overhead, crc: 0 });
  assertLimit(
    () => createZipWriter({ date: DATE }).add(name, { byteLength: ZIP_MAX_BYTES - overhead + 1, crc: 0 }),
    "too-large",
  );
});

test("한도: 2GB 둘 → 첫째 성공, 둘째 too-large, 그 뒤 작은 항목은 더해진다(상태 그대로)", () => {
  const w = createZipWriter({ date: DATE });
  w.add("one", { byteLength: 0x8000_0000, crc: 0 });
  assertLimit(() => w.add("two", { byteLength: 0x8000_0000, crc: 0 }), "too-large");
  // 실패한 이름은 등록되지 않았다
  const head = w.add("two", { byteLength: 10, crc: 0 });
  assert.equal(head.length, 33);
  const tail = w.finish();
  // 중앙 목록 2항목 + 끝 기록, 둘째 로컬 머리 위치 = 30 + 3 + 2GB
  assert.equal(tail.length, (46 + 3) * 2 + 22);
  assert.equal(u32(tail, 46 + 3 + 42), 30 + 3 + 0x8000_0000);
  const e = tail.subarray(tail.length - 22);
  assert.equal(u16(e, 8), 2);
  assert.equal(u32(e, 16), 30 + 3 + 0x8000_0000 + 33 + 10);
});

test("한도: 빈 항목 65,535개는 되고 65,536번째는 too-many", () => {
  const w = createZipWriter({ date: DATE });
  for (let i = 0; i < ZIP_MAX_ENTRIES; i++) w.add(`f${i}`, { byteLength: 0, crc: 0 });
  assertLimit(() => w.add("one-more", { byteLength: 0, crc: 0 }), "too-many");
  const tail = w.finish();
  const e = tail.subarray(tail.length - 22);
  assert.equal(hex(e.subarray(0, 4)), "50 4b 05 06");
  assert.equal(u16(e, 8), 65_535);
  assert.equal(u16(e, 10), 65_535);
});

test("잘못된 크기·CRC 값은 RangeError(ZipLimitError 아님)", () => {
  for (const content of [
    { byteLength: -1, crc: 0 },
    { byteLength: 1.5, crc: 0 },
    { byteLength: Number.NaN, crc: 0 },
    { byteLength: 1, crc: -1 },
    { byteLength: 1, crc: 0x1_0000_0000 },
  ]) {
    assert.throws(
      () => createZipWriter({ date: DATE }).add("a", content),
      (e: unknown) => e instanceof RangeError && !(e instanceof ZipLimitError),
    );
  }
});

test("잘못된 날짜는 RangeError", () => {
  assert.throws(() => createZipWriter({ date: new Date(Number.NaN) }), RangeError);
});

test("finish 는 한 번만, finish 뒤 add 는 Error", () => {
  const w = createZipWriter({ date: DATE });
  w.finish();
  assert.throws(() => w.finish(), Error);
  assert.throws(() => w.add("a", u8("")), Error);
});

// 0개 ZIP 은 규격상 유효하지만 일부 도구가 거부한다(unzip -t 종료 1, ditto 실패). 쓰는 쪽은 0개로 부르지 않는다.
test("항목 없이 finish → 22바이트 빈 ZIP", () => {
  const tail = createZipWriter({ date: DATE }).finish();
  assert.equal(hex(tail), "50 4b 05 06 " + Array(18).fill("00").join(" "));
  assert.deepEqual(zipStored([], { date: DATE }), tail);
});

test("빈 내용 항목: 크기 0, CRC 0", () => {
  const zip = zipStored([{ name: "empty.pdf", bytes: new Uint8Array(0) }], { date: DATE });
  assert.equal(u32(zip, 14), 0);
  assert.equal(u32(zip, 18), 0);
  assert.equal(u32(zip, 22), 0);
});

test("ZipLimitError 의 이름과 reason", () => {
  const e = new ZipLimitError("too-many");
  assert.equal(e.name, "ZipLimitError");
  assert.equal(e.reason, "too-many");
  assert.ok(e.message.length > 0);
});

// ---- 실제 도구로 풀기 ----

const hasUnzip = existsSync("/usr/bin/unzip") && existsSync("/usr/bin/zipinfo");

function sampleEntries() {
  return [
    { name: "report.pdf", bytes: u8("%PDF-1.7 english name") },
    { name: "보고서-1.pdf".normalize("NFD"), bytes: u8("%PDF-1.7 한글 이름") },
    { name: "empty.pdf", bytes: new Uint8Array(0) },
    { name: "random.bin", bytes: new Uint8Array(randomBytes(70_000)) },
  ];
}

function withTemp(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "zip-store-test-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function assertExtracted(outDir: string, entries: ReturnType<typeof sampleEntries>): void {
  const names = readdirSync(outDir).map((n) => n.normalize("NFC")).sort();
  assert.deepEqual(names, entries.map((e) => e.name.normalize("NFC")).sort());
  for (const name of readdirSync(outDir)) {
    const want = entries.find((e) => e.name.normalize("NFC") === name.normalize("NFC"));
    assert.ok(want, name);
    assert.deepEqual(new Uint8Array(readFileSync(join(outDir, name))), want.bytes, name);
  }
}

test(
  hasUnzip
    ? "실제 도구: unzip -t, unzip 으로 풀기, zipinfo -v 가 stored"
    : "실제 도구: unzip -t, unzip 으로 풀기, zipinfo -v 가 stored(unzip 이 없어 건너뜀)",
  { skip: hasUnzip ? false : "unzip 이 없어 건너뜀" },
  () => {
  const entries = sampleEntries();
  withTemp((dir) => {
    const zipPath = join(dir, "t.zip");
    writeFileSync(zipPath, zipStored(entries, { date: DATE }));
    const t = spawnSync("/usr/bin/unzip", ["-t", zipPath], { encoding: "utf8" });
    assert.equal(t.status, 0, `unzip -t 실패: ${t.stdout}${t.stderr}`);
    const out = join(dir, "out");
    execFileSync("/usr/bin/unzip", ["-q", "-d", out, zipPath]);
    assertExtracted(out, entries);
    const info = execFileSync("/usr/bin/zipinfo", ["-v", zipPath], { encoding: "utf8" });
    const methods = info.match(/compression method:\s+(.+)/g) ?? [];
    assert.equal(methods.length, 4, info);
    for (const m of methods) assert.match(m, /stored/i);
  });
  },
);

const isMac = process.platform === "darwin" && existsSync("/usr/bin/ditto");
test(
  isMac ? "실제 도구: macOS ditto -x -k 로 풀기" : "실제 도구: macOS ditto -x -k 로 풀기(macOS 가 아니라 건너뜀)",
  { skip: !isMac },
  () => {
    const entries = sampleEntries();
    withTemp((dir) => {
      const zipPath = join(dir, "t.zip");
      writeFileSync(zipPath, zipStored(entries, { date: DATE }));
      const out = join(dir, "out");
      execFileSync("/usr/bin/ditto", ["-x", "-k", zipPath, out]);
      assertExtracted(out, entries);
    });
  },
);
