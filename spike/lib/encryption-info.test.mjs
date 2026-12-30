// encryption-info 단위 테스트. 실행: node --test spike/lib/encryption-info.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument } from '@cantoo/pdf-lib';
import { algorithmName, permissionsFromP, permissionFlags, readEncryptInfo } from './encryption-info.mjs';

test('algorithmName: V/R/길이/CFM 으로 pdf-lib 알고리즘 이름을 고른다', () => {
  assert.equal(algorithmName({ V: 1, R: 2, length: null, cfm: null }), 'RC4-40');
  assert.equal(algorithmName({ V: 2, R: 3, length: 128, cfm: null }), 'RC4-128');
  assert.equal(algorithmName({ V: 4, R: 4, length: 128, cfm: 'AESV2' }), 'AES-128');
  assert.equal(algorithmName({ V: 5, R: 6, length: 256, cfm: 'AESV3' }), 'AES-256');
  assert.equal(algorithmName({ V: 2, R: 3, length: 56, cfm: null }), null); // pdf-lib 에 없는 길이
  assert.equal(algorithmName({ V: 4, R: 4, length: 128, cfm: 'V2' }), null); // V4 의 RC4 는 pdf-lib 에 없음
});

test('permissionsFromP: pdf-lib 가 만드는 P 는 그대로 되돌아온다(R3 이상)', () => {
  // pdf-lib getPermissionsR3 의 바탕값 0xfffff0c0 에 비트를 더한 값들
  const base = 0xfffff0c0 >> 0;
  assert.deepEqual(permissionsFromP(base, 3), { permissions: { printing: false, modifying: false, copying: false, annotating: false, fillingForms: false, contentAccessibility: false, documentAssembly: false }, unrepresentable: [] });
  const r = permissionsFromP(-1324, 3); // LibreOffice 편집 제한 fixture 의 P(인쇄 고해상도·복사·접근성)
  assert.deepEqual(r.permissions, { printing: 'highResolution', modifying: false, copying: true, annotating: false, fillingForms: false, contentAccessibility: true, documentAssembly: false });
  assert.deepEqual(r.unrepresentable, []);
  assert.equal(permissionsFromP(-3372, 4).permissions.printing, 'lowResolution');
});

test('permissionsFromP: 고해상도 인쇄만 있고 인쇄 비트가 없거나, 예약 비트가 다르면 표현 불가로 알린다', () => {
  const base = 0xfffff0c0 >> 0;
  assert.deepEqual(permissionsFromP(base | 0x800, 3).unrepresentable, ['bit12-without-bit3']);
  assert.deepEqual(permissionsFromP(base & ~0x10000, 3).unrepresentable, ['reserved-bits']);
  assert.deepEqual(permissionsFromP(base | 0x1, 3).unrepresentable, ['reserved-bits']);
});

test('permissionsFromP: R2 는 9~12 비트가 1 이어야 pdf-lib 로 표현된다', () => {
  const r2base = 0xffffffc0 >> 0;
  assert.deepEqual(permissionsFromP(r2base | 0x4, 2).unrepresentable, []);
  assert.equal(permissionsFromP(r2base | 0x4, 2).permissions.printing, true);
  assert.deepEqual(permissionsFromP(0xfffff0c0 >> 0, 2).unrepresentable, ['reserved-bits']);
});

test('permissionFlags: pdfjs readPermissions 와 같은 규칙(P + 2^32 에 각 플래그 AND)', () => {
  assert.deepEqual(permissionFlags(-1324), [0x04, 0x10, 0x200, 0x800]);
  assert.deepEqual(permissionFlags(0xfffff0c0 >> 0), []);
});

test('readEncryptInfo: 암호화 안 된 문서는 null, pdf-lib 로 건 문서는 V/R/P 를 읽는다', async () => {
  const plain = await PDFDocument.create();
  plain.addPage();
  const plainBytes = await plain.save();
  assert.equal(readEncryptInfo(await PDFDocument.load(plainBytes, { ignoreEncryption: true })), null);
  const d = await PDFDocument.create();
  d.addPage();
  d.encrypt({ userPassword: 'u', ownerPassword: 'o', permissions: { copying: true }, algorithm: 'AES-128' });
  const info = readEncryptInfo(await PDFDocument.load(await d.save(), { ignoreEncryption: true }));
  assert.equal(info.V, 4);
  assert.equal(info.R, 4);
  assert.equal(info.cfm, 'AESV2');
  assert.equal(info.algorithm, 'AES-128');
  assert.equal(info.P, (0xfffff0c0 | 0x10) >> 0);
});
