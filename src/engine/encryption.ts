// 암호 문서의 방식·권한을 읽고(사전만 읽는다), 저장할 때 다시 걸 암호를 정한다(스펙 2.2).
// 권한 비트 뜻은 ISO 32000-1 표 22(1부터 센 번호: 3 인쇄, 4 내용 수정, 5 복사, 6 주석, 9 양식, 10 접근성,
// 11 조립, 12 고품질 인쇄). pdf-lib 의 암호 프로필(V1R2 RC4-40, V2R3 RC4-128, V4R4 AESV2, V5R6 AESV3)은
// 설치본 @cantoo/pdf-lib 2.11.1 의 core/security/PDFSecurity 에서 확인했다.
import { PDFDict, PDFName, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFContext, SecurityOptions } from "@cantoo/pdf-lib";
import { findEncryptDict } from "./encrypt-dict.ts";
import { acceptsEmptyPassword } from "./empty-password-probe.ts";

export type EncryptionMethod = "rc4-40" | "rc4-128" | "aes-128" | "aes-256" | "rc4-other" | "unknown";

export interface EncryptionInfo {
  method: EncryptionMethod;
  keyBits: number;
  v: number;
  r: number;
  /** /P (부호 있는 32비트) */
  permissionBits: number;
  /** 내용 수정 권한 비트(0부터 세면 3번, 1부터 세면 4번 비트 = 0x8) */
  canModify: boolean;
  /** 빈 암호로 열리지 않음 */
  hasOpenPassword: boolean;
}

export interface ReencryptPlan {
  method: "rc4-128" | "aes-128" | "aes-256";
  upgraded: boolean;
  /** pdf-lib encrypt() 에 그대로 넘길 값(SecurityOptions) */
  options: unknown;
}

// 권한 비트 값은 pdfjs-dist 6.5.438 의 PermissionFlag 와 같다(ISO 32000-1 표 22, 1부터 센 번호)
const PRINT_BIT = 0x4; // 3번 인쇄
const MODIFY_BIT = 0x8; // 4번 내용 수정
const COPY_BIT = 0x10; // 5번 복사
const ANNOTATE_BIT = 0x20; // 6번 주석
const PRINT_HIGH_BIT = 0x800; // 12번 고품질 인쇄(R3 이상)
/** 꺼져 있으면 실제로 무언가를 막는 기본 비트(3~6번) */
const BLOCKING_BITS = PRINT_BIT | MODIFY_BIT | COPY_BIT | ANNOTATE_BIT;

type Method = Pick<EncryptionInfo, "method" | "keyBits">;

function num(ctx: PDFContext, dict: PDFDict, key: string): number | null {
  const v = ctx.lookup(dict.get(PDFName.of(key)));
  return v instanceof PDFNumber ? v.asNumber() : null;
}

function name(ctx: PDFContext, dict: PDFDict, key: string): string | null {
  const v = ctx.lookup(dict.get(PDFName.of(key)));
  return v instanceof PDFName ? v.decodeText() : null;
}

/** V4·V5 의 기본 암호 필터(/StmF 가 가리키는 /CF 항목) */
function streamFilter(ctx: PDFContext, dict: PDFDict): { cfm: string | null; length: number | null } {
  const stmF = name(ctx, dict, "StmF");
  const cf = ctx.lookup(dict.get(PDFName.of("CF")));
  const handler = cf instanceof PDFDict && stmF !== null ? ctx.lookup(cf.get(PDFName.of(stmF))) : undefined;
  if (!(handler instanceof PDFDict)) return { cfm: null, length: null };
  const length = num(ctx, handler, "Length");
  // /CF 의 /Length 는 바이트 수로 쓰는 프로그램이 많다(pdf-lib·PDF.js 도 40 미만이면 바이트로 본다)
  return { cfm: name(ctx, handler, "CFM"), length: length === null ? null : length < 40 ? length * 8 : length };
}

function classify(ctx: PDFContext, dict: PDFDict, v: number, r: number): Method {
  const length = num(ctx, dict, "Length");
  if (name(ctx, dict, "Filter") !== "Standard") return { method: "unknown", keyBits: length ?? 0 };
  if (v === 1) return { method: "rc4-40", keyBits: 40 };
  if (v === 2) {
    const bits = length ?? 40;
    if (bits === 40) return { method: "rc4-40", keyBits: 40 };
    if (bits === 128 && r === 3) return { method: "rc4-128", keyBits: 128 };
    return { method: "rc4-other", keyBits: bits };
  }
  if (v === 4) {
    const f = streamFilter(ctx, dict);
    if (f.cfm === "AESV2") return { method: "aes-128", keyBits: 128 };
    // V4 안의 RC4 는 pdf-lib 에 같은 프로필이 없다
    if (f.cfm === "V2") return { method: "rc4-other", keyBits: f.length ?? 128 };
    return { method: "unknown", keyBits: f.length ?? length ?? 0 };
  }
  if (v === 5) {
    const f = streamFilter(ctx, dict);
    if (f.cfm === "AESV3") return { method: "aes-256", keyBits: 256 };
    return { method: "unknown", keyBits: f.length ?? 256 };
  }
  return { method: "unknown", keyBits: length ?? 0 };
}

/**
 * 암호 문서면 방식·권한·열기 암호 여부를, 아니면 null 을 준다. 문서 내용은 풀지 않는다:
 * /Encrypt 사전과 파일 ID 만 읽고, 빈 암호 검사는 그 둘만 담은 작은 PDF 로 한다(empty-password-probe.ts).
 * 계획의 동기 시그니처와 달리 Promise 를 돌려준다 — 빈 암호 검사에 쓰는 pdf-lib 의 열기가 비동기다.
 */
export async function readEncryptionInfo(bytes: Uint8Array): Promise<EncryptionInfo | null> {
  const found = findEncryptDict(bytes);
  if (found === null) return null;
  const { context: ctx, dict } = found;
  const v = num(ctx, dict, "V") ?? 0;
  const r = num(ctx, dict, "R") ?? 0;
  // 부호 없는 수로 적는 프로그램도 있어 부호 있는 32비트로 맞춘다
  const permissionBits = (num(ctx, dict, "P") ?? 0) | 0;
  return {
    ...classify(ctx, dict, v, r),
    v,
    r,
    permissionBits,
    canModify: (permissionBits & MODIFY_BIT) !== 0,
    hasOpenPassword: !(await acceptsEmptyPassword(found)),
  };
}

/**
 * 실제로 무언가를 막는 제한이 있으면 참(다시 저장하면 그 제한이 사라진다).
 * 3(인쇄)·4(수정)·5(복사)·6(주석) 중 하나라도 꺼져 있거나, R3 이상에서 인쇄는 허용인데 12(고품질 인쇄)가
 * 꺼져 있으면 제한이다. 9(양식)·10(접근성)·11(조립)은 4·6 이 꺼졌을 때 일부를 다시 허용하는 추가 허가라
 * 기본 비트가 켜져 있으면 꺼져 있어도 아무것도 막지 않는다(4·6 이 꺼진 경우는 이미 제한으로 잡힌다).
 * 예: LibreOffice 기본 P=-1028(0xFFFFFBFC, 11번만 꺼짐)은 제한 없음.
 */
export function hasRestrictions(info: Pick<EncryptionInfo, "permissionBits" | "r">): boolean {
  const p = info.permissionBits;
  if ((p & BLOCKING_BITS) !== BLOCKING_BITS) return true;
  return info.r >= 3 && (p & PRINT_HIGH_BIT) === 0;
}

const ALL_PERMISSIONS = {
  printing: "highResolution",
  modifying: true,
  copying: true,
  annotating: true,
  fillingForms: true,
  contentAccessibility: true,
  documentAssembly: true,
} as const satisfies SecurityOptions["permissions"];

/**
 * 스펙 2.2: 같은 방식이 pdf-lib 에 있으면 그 방식, 없으면 AES-256 으로 올린다(upgraded).
 * 권한 암호를 모르므로 편집 제한은 다시 걸지 않는다 — 권한은 전부 허용, 권한 암호는 열기 암호와 같게 둔다.
 */
export function planReencryption(info: EncryptionInfo, openPassword: string): ReencryptPlan {
  const base = { userPassword: openPassword, ownerPassword: openPassword, permissions: { ...ALL_PERMISSIONS } };
  switch (info.method) {
    case "aes-256":
      return { method: "aes-256", upgraded: false, options: { ...base, algorithm: "AES-256" } satisfies SecurityOptions };
    case "aes-128":
      return { method: "aes-128", upgraded: false, options: { ...base, algorithm: "AES-128" } satisfies SecurityOptions };
    case "rc4-128":
      return {
        method: "rc4-128",
        upgraded: false,
        // RC4 는 pdf-lib 가 allowWeakCryptography 없이는 거부한다
        options: { ...base, algorithm: "RC4-128", allowWeakCryptography: true } satisfies SecurityOptions,
      };
    default:
      return { method: "aes-256", upgraded: true, options: { ...base, algorithm: "AES-256" } satisfies SecurityOptions };
  }
}
