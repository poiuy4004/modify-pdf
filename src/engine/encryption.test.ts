import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { hasRestrictions, planReencryption, readEncryptionInfo } from "./encryption.ts";
import type { EncryptionInfo } from "./encryption.ts";
import { encryptFixture, readFixture } from "./test-support/fixtures.ts";

// 기대값의 근거(구현자가 한 번 확인): pdfinfo 는 두 fixture 모두 "algorithm:RC4" 만 보여 주고 키 길이는 보여 주지 않는다.
// 파일의 /Encrypt 사전은 둘 다 "/Filter/Standard/V 2/Length 128/R 3" 이고, /P 는 열기 암호 문서 -1028,
// 제한 문서 -1324 다. pdfinfo: 열기 암호 문서 "print:yes copy:yes change:yes addNotes:yes",
// 제한 문서 "print:yes copy:yes change:no addNotes:no".
const OPEN = "ko-nanumgothic-open.pdf";
const RESTRICTED = "ko-nanumgothic-restricted.pdf";

test("readEncryptionInfo: 암호 없는 문서는 null", async () => {
  assert.equal(await readEncryptionInfo(readFixture("ko-nanumgothic.pdf")), null);
});

test("readEncryptionInfo: 열기 암호 문서(LibreOffice RC4-128)", async () => {
  const info = await readEncryptionInfo(readFixture(OPEN));
  assert.deepEqual(info, {
    method: "rc4-128", keyBits: 128, v: 2, r: 3, permissionBits: -1028, canModify: true, hasOpenPassword: true,
  });
});

test("readEncryptionInfo: 편집 제한 문서(열기 암호 없음, 수정 금지)", async () => {
  const info = await readEncryptionInfo(readFixture(RESTRICTED));
  assert.deepEqual(info, {
    method: "rc4-128", keyBits: 128, v: 2, r: 3, permissionBits: -1324, canModify: false, hasOpenPassword: false,
  });
});

test("readEncryptionInfo: pdf-lib 로 건 AES-256·AES-128·RC4-40 (교차 참조 스트림 문서)", async () => {
  const aes256 = await readEncryptionInfo(await encryptFixture("ko-nanumgothic.pdf", { userPassword: "u", ownerPassword: "o" }));
  assert.ok(aes256);
  assert.equal(aes256.method, "aes-256");
  assert.equal(aes256.keyBits, 256);
  assert.equal(aes256.v, 5);
  assert.equal(aes256.r, 6);
  assert.equal(aes256.hasOpenPassword, true);
  assert.equal(aes256.canModify, false);

  const aes256Restricted = await readEncryptionInfo(await encryptFixture("ko-nanumgothic.pdf", {
    userPassword: "", ownerPassword: "o", permissions: { modifying: true },
  }));
  assert.ok(aes256Restricted);
  assert.equal(aes256Restricted.hasOpenPassword, false);
  assert.equal(aes256Restricted.canModify, true);

  const aes128 = await readEncryptionInfo(await encryptFixture("en-times.pdf", { userPassword: "u", ownerPassword: "o", algorithm: "AES-128" }));
  assert.ok(aes128);
  assert.deepEqual([aes128.method, aes128.keyBits, aes128.v, aes128.r, aes128.hasOpenPassword], ["aes-128", 128, 4, 4, true]);

  const rc440 = await readEncryptionInfo(await encryptFixture("en-times.pdf", {
    userPassword: "u", ownerPassword: "o", algorithm: "RC4-40", allowWeakCryptography: true,
  }));
  assert.ok(rc440);
  assert.deepEqual([rc440.method, rc440.keyBits, rc440.v, rc440.r, rc440.hasOpenPassword], ["rc4-40", 40, 1, 2, true]);
});

test("readEncryptionInfo: 새로 만든 평문 문서도 null", async () => {
  const d = await PDFDocument.create();
  d.addPage();
  assert.equal(await readEncryptionInfo(await d.save()), null);
});

test("hasRestrictions: 실제로 무언가를 막는 비트(3·4·5·6, R3 이상은 12)만 본다", () => {
  const base: EncryptionInfo = { method: "aes-256", keyBits: 256, v: 5, r: 6, permissionBits: -4, canModify: true, hasOpenPassword: true };
  // 손 검산: -4 = 0xFFFFFFFC, 3~12번 모두 켜짐
  assert.equal(hasRestrictions(base), false);
  // -1028 = 0xFFFFFBFC: 11번(0x400 조립)만 꺼짐. 0x3C·0x800 은 켜짐 → 제한 없음(LibreOffice 열기 암호 기본값)
  assert.equal(hasRestrictions({ ...base, permissionBits: -1028 }), false);
  // 9번(0x100)·10번(0x200)만 꺼져도 제한 없음: 0xFFFFFCFC
  assert.equal(hasRestrictions({ ...base, permissionBits: 0xfffffcfc | 0 }), false);
  // -1324 = 0xFFFFFAD4: 낮은 바이트 0xD4 에서 4번(0x8)·6번(0x20) 꺼짐 → 제한
  assert.equal(hasRestrictions({ ...base, permissionBits: -1324 }), true);
  // 인쇄(0x4)만 꺼짐: 0xFFFFFFF8
  assert.equal(hasRestrictions({ ...base, permissionBits: 0xfffffff8 | 0 }), true);
  // 복사(0x10)만 꺼짐: 0xFFFFFFEC
  assert.equal(hasRestrictions({ ...base, permissionBits: 0xffffffec | 0 }), true);
  // R3 이상: 인쇄는 허용인데 고품질 인쇄(0x800)가 꺼짐: 0xFFFFF7FC → 제한
  assert.equal(hasRestrictions({ ...base, permissionBits: 0xfffff7fc | 0 }), true);
  // R2 에는 12번 비트가 없다: 같은 값이 제한 아님
  assert.equal(hasRestrictions({ ...base, r: 2, permissionBits: 0xfffff7fc | 0 }), false);
  assert.equal(hasRestrictions({ ...base, r: 2, permissionBits: (0xffffffc0 | 0x3c) | 0 }), false);
  assert.equal(hasRestrictions({ ...base, r: 2, permissionBits: (0xffffffc0 | 0x34) | 0 }), true);
});

test("planReencryption: 같은 방식이 있으면 그 방식, 없으면 AES-256 으로 올린다. 권한은 전부 허용", () => {
  const info = (method: EncryptionInfo["method"]): EncryptionInfo => ({
    method, keyBits: 0, v: 0, r: 0, permissionBits: -1324, canModify: false, hasOpenPassword: true,
  });
  const allowed = {
    printing: "highResolution", modifying: true, copying: true, annotating: true,
    fillingForms: true, contentAccessibility: true, documentAssembly: true,
  };

  const a256 = planReencryption(info("aes-256"), "pw");
  assert.equal(a256.method, "aes-256");
  assert.equal(a256.upgraded, false);
  assert.deepEqual(a256.options, { userPassword: "pw", ownerPassword: "pw", permissions: allowed, algorithm: "AES-256" });

  const a128 = planReencryption(info("aes-128"), "pw");
  assert.deepEqual([a128.method, a128.upgraded], ["aes-128", false]);

  const rc4 = planReencryption(info("rc4-128"), "pw");
  assert.equal(rc4.method, "rc4-128");
  assert.equal(rc4.upgraded, false);
  assert.deepEqual(rc4.options, {
    userPassword: "pw", ownerPassword: "pw", permissions: allowed, algorithm: "RC4-128", allowWeakCryptography: true,
  });

  for (const m of ["rc4-40", "rc4-other", "unknown"] as const) {
    const p = planReencryption(info(m), "pw");
    assert.equal(p.method, "aes-256", m);
    assert.equal(p.upgraded, true, m);
    assert.deepEqual(p.options, { userPassword: "pw", ownerPassword: "pw", permissions: allowed, algorithm: "AES-256" }, m);
  }
});
