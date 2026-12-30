// 암호 문서의 Encrypt 사전을 읽고, 권한 값 P 를 pdf-lib 의 permissions 객체·pdfjs 권한 플래그로 바꾼다(Task 7).
// 권한 비트 뜻(ISO 32000 표 22: 3 인쇄, 4 내용 변경, 5 복사, 6 주석, 9 양식, 10 접근성, 11 조립, 12 고품질 인쇄)과
// pdf-lib 가 쓰는 바탕값은 설치본 @cantoo/pdf-lib 2.11.1 의 cjs/core/security/PDFSecurity.js
// (getPermissionsR2: 0xffffffc0, getPermissionsR3: 0xfffff0c0)에서 확인했다.
// pdfjs 쪽 규칙은 pdfjs-dist 6.5.438 legacy/build/pdf.worker.mjs 의 #readPermissions(P + 2^32 에 PermissionFlag 마다 AND).
import { PDFDict, PDFName, PDFNumber, PDFBool } from '@cantoo/pdf-lib';

const BIT = { print: 0x4, modify: 0x8, copy: 0x10, annotate: 0x20, forms: 0x100, access: 0x200, assemble: 0x400, printHigh: 0x800 };
// pdfjs PermissionFlag 값(pdf.mjs 의 PermissionFlag 와 같은 값)
const PDFJS_FLAGS = [0x04, 0x08, 0x10, 0x20, 0x100, 0x200, 0x400, 0x800];

// pdf-lib 로 ignoreEncryption: true 로 읽은 문서에서 Encrypt 사전을 읽는다. 없으면 null.
export function readEncryptInfo(doc) {
  const ctx = doc.context;
  const enc = ctx.lookup(ctx.trailerInfo.Encrypt);
  if (!(enc instanceof PDFDict)) return null;
  const num = (d, k) => { const v = d && ctx.lookup(d.get(PDFName.of(k))); return v instanceof PDFNumber ? v.asNumber() : null; };
  const name = (d, k) => { const v = d && ctx.lookup(d.get(PDFName.of(k))); return v instanceof PDFName ? v.decodeText() : null; };
  const stmF = name(enc, 'StmF');
  const cf = ctx.lookup(enc.get(PDFName.of('CF')));
  const handler = cf instanceof PDFDict && stmF ? ctx.lookup(cf.get(PDFName.of(stmF))) : null;
  const em = ctx.lookup(enc.get(PDFName.of('EncryptMetadata')));
  const info = {
    pdfVersion: ctx.header.getVersionString(),
    filter: name(enc, 'Filter'), V: num(enc, 'V'), R: num(enc, 'R'), length: num(enc, 'Length'), P: num(enc, 'P'),
    stmF, strF: name(enc, 'StrF'),
    cfm: handler instanceof PDFDict ? name(handler, 'CFM') : null,
    cfLength: handler instanceof PDFDict ? num(handler, 'Length') : null,
    encryptMetadata: em instanceof PDFBool ? em.asBoolean() : null,
  };
  info.algorithm = algorithmName(info);
  return info;
}

// pdf-lib encrypt({ algorithm }) 이름. pdf-lib 프로필(V1R2 RC4-40, V2R3 RC4-128, V4R4 AESV2, V5R6 AESV3)에 없으면 null.
export function algorithmName({ V, R, length, cfm }) {
  if (V === 1 && R === 2) return 'RC4-40';
  if (V === 2 && R === 3 && length === 128) return 'RC4-128';
  if (V === 4 && R === 4 && cfm === 'AESV2') return 'AES-128';
  if (V === 5 && R === 6 && cfm === 'AESV3') return 'AES-256';
  return null;
}

// P → pdf-lib permissions. unrepresentable: pdf-lib 로 같은 P 를 만들 수 없는 이유 목록.
export function permissionsFromP(P, R) {
  const p = P >>> 0;
  const has = (b) => (p & b) !== 0;
  const permissions = {
    printing: R >= 3 ? (has(BIT.printHigh) && has(BIT.print) ? 'highResolution' : has(BIT.print) ? 'lowResolution' : false) : has(BIT.print),
    modifying: has(BIT.modify), copying: has(BIT.copy), annotating: has(BIT.annotate),
    fillingForms: has(BIT.forms), contentAccessibility: has(BIT.access), documentAssembly: has(BIT.assemble),
  };
  const unrepresentable = [];
  if (R >= 3 && has(BIT.printHigh) && !has(BIT.print)) unrepresentable.push('bit12-without-bit3');
  // pdf-lib 가 늘 켜는 비트(바탕값)와 늘 끄는 비트(1·2)가 원본과 같은지
  const fixedOn = R >= 3 ? 0xfffff0c0 : 0xffffffc0;
  const meaning = R >= 3 ? 0xf3c : 0x3c; // pdf-lib 가 permissions 로 정하는 비트
  if (((p & ~meaning) >>> 0) !== (fixedOn >>> 0)) unrepresentable.push('reserved-bits');
  return { permissions, unrepresentable };
}

// pdfjs getPermissions() 가 돌려줄 플래그 목록(오름차순).
export function permissionFlags(P) {
  const flags = P + 2 ** 32;
  return PDFJS_FLAGS.filter((v) => flags & v);
}
