// 폰트 사전 읽기의 공용 도우미 — line-font.ts·line-font-simple.ts·line-font-type0.ts 가 함께 쓴다.
// 값 조회는 형을 확인하며 따라가고(맞지 않으면 undefined — 던지지 않는다), 스트림은 상한을 두고 푼다.
// pdf-lib 설치본(2.11.1) 확인: PDFName.decodeText(#xx 를 푼 바이트), PDFString·PDFHexString.decodeText, PDFNumber.asNumber,
// PDFDict.get, PDFArray.size·get.
import { PDFArray, PDFDict, PDFHexString, PDFInvalidObject, PDFName, PDFNumber, PDFStream, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { CMap } from "./line-cmap.ts";
import type { LineFont } from "./line-font.ts";
import { isEmptyToUnicode, toUnicodeFromTable, type ToUnicode } from "./line-tounicode.ts";
import type { Budget } from "./line-cmap-table.ts";
import { parseCMapText } from "./line-cmap-text.ts";
import { CMAP_STREAM_LIMIT, MAX_NAME_LENGTH, MAX_SHORT_STRING_LENGTH } from "./line-font-limits.ts";
import { decodeCapped } from "./scan-decode.ts";
import { N } from "./pdf-name.ts";

/**
 * 읽는 쪽(문서 하나)이 한 일. entries·bytes 는 예산이라 표·스트림이 끝내 실패해도 쓴 만큼 남는다(실패를 되풀이해 일을 곱하지 못하게).
 * cells 는 /Widths·Differences 에서 읽은 칸 수(예산은 아니고 시험이 일의 양을 보는 계수기).
 */
export interface ReaderWork {
  /** CMap·ToUnicode 에 넣은 항목과 codespace 범위 */
  readonly entries: Budget;
  /** CMap·ToUnicode 스트림을 푼 바이트(가운데 겹 포함) */
  readonly bytes: Budget;
  cells: number;
  /** 폰트 프로그램(/FontFile2·/FontFile3)을 푼 바이트(4단계 B 과제 12b — CMap 예산과 따로) */
  readonly programs: Budget;
  /** 글리프 윤곽 경계를 실제로 읽은 횟수(예산은 아니고 시험이 선형성을 보는 계수기 — 폰트·글리프마다 한 번) */
  outlines: number;
  /** 글리프 윤곽 읽기의 일(최종 검토 C1 — 폰트마다의 예산과 함께 문서 하나의 모든 폰트가 나눠 쓴다, line-font-gate.ts). 없으면 문서 예산 없이 폰트 예산만 */
  readonly glyphs?: Budget;
}

/** 읽는 쪽(문서 하나)이 폰트들 사이에 나눠 쓰는 것: 이름으로 읽는 CMap·UCS2 표, 일의 예산, 객체 단위 캐시 */
export interface FontLoaders {
  cmap(name: string): Promise<CMap | null>;
  toUnicode(name: string): Promise<ToUnicode | null>;
  readonly work: ReaderWork;
  /** 객체(스트림·배열)마다 한 번만 만든다 — 여러 폰트가 같은 객체를 가리켜도 다시 읽지 않는다 */
  memo<T>(kind: string, key: object, make: () => T): T;
  /** fontkit 모듈(윤곽 읽기 — 4단계 B 과제 12b). 받지 못하면 null(윤곽 모름) */
  fontkit(): Promise<FontkitModule | null>;
}

export type FontkitModule = typeof import("@cantoo/fontkit");

/** ToUnicode 의 상태: 없음 / 읽음 / 있지만 읽지 못함(그 폰트의 글자는 다른 표로 대신 읽지 않는다) */
export type ToUnicodeState = { readonly kind: "none" } | { readonly kind: "ok"; readonly tu: ToUnicode } | { readonly kind: "bad" };

export const get = (ctx: PDFContext, d: PDFDict | undefined, key: string): PDFObject | undefined => (d === undefined ? undefined : ctx.lookup(d.get(N(key))));
export const dictAt = (ctx: PDFContext, d: PDFDict | undefined, key: string): PDFDict | undefined => {
  const v = get(ctx, d, key);
  return v instanceof PDFDict ? v : undefined;
};
export const numOf = (o: PDFObject | undefined): number | undefined => (o instanceof PDFNumber && Number.isFinite(o.asNumber()) ? o.asNumber() : undefined);

/**
 * 이름 객체의 글자. MAX_NAME_LENGTH 보다 길면 풀지 않고 undefined — 이름은 간접 객체로 여러 폰트가 함께 가리킬 수 있어, 긴 이름을 폰트마다
 * 풀고 견주면 일이 폰트 수만큼 곱해진다(공유된 90KB /BaseFont × 1,000 이 3.1초였다). 길이는 꼴 그대로(asString)라 풀지 않고 안다.
 */
export const nameText = (o: PDFObject | undefined): string | undefined =>
  o instanceof PDFName && o.asString().length <= MAX_NAME_LENGTH ? o.decodeText() : undefined;
export const nameOf = (ctx: PDFContext, d: PDFDict | undefined, key: string): string | undefined => nameText(get(ctx, d, key));
/** 짧은 문자열(/Registry·/Ordering)의 글자. MAX_SHORT_STRING_LENGTH 보다 길면 풀지 않고 undefined(이름과 같은 까닭) */
export const stringOf = (o: PDFObject | undefined): string | undefined =>
  (o instanceof PDFString || o instanceof PDFHexString) && o.asString().length <= MAX_SHORT_STRING_LENGTH ? o.decodeText() : undefined;

/** 배열의 앞 max 개 수(간접 값은 따라간다). 수가 아닌 자리는 null. tally 가 있으면 실제로 꺼낸 칸마다 cells 를 하나씩 센다 */
export function numbersOf(ctx: PDFContext, a: PDFArray, max = a.size(), tally?: { cells: number }): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < Math.min(max, a.size()); i++) {
    if (tally !== undefined) tally.cells++;
    out.push(numOf(ctx.lookup(a.get(i))) ?? null);
  }
  return out;
}

/** /BaseFont 에서 부분 집합 꼬리표를 뺀 이름 */
export const stripTag = (name: string): string => name.replace(/^[A-Z]{6}\+/, "");

/** 기술자에 폰트 프로그램(/FontFile·/FontFile2·/FontFile3) 스트림이 있는가 */
export const hasFontProgram = (ctx: PDFContext, descriptor: PDFDict | undefined): boolean =>
  ["FontFile", "FontFile2", "FontFile3"].some((k) => get(ctx, descriptor, k) instanceof PDFStream);

/** 예산에서 n 을 뺀다(남은 것보다 많으면 남은 것만 — 바닥난다) */
const spendUpTo = (b: Budget, n: number): void => { b.used = Math.min(b.max, b.used + Math.max(0, n)); };

/**
 * 스트림을 상한(limit — 기본 CMAP_STREAM_LIMIT, 폰트 프로그램은 FONT_PROGRAM_LIMIT — 4단계 B 과제 12b) 안에서 푼다. PDF.js 와 같은
 * 바이트로 읽고 풀 수 없으면(필터 — filtersAgree, 길이 — sameBytesAsPdfJs: decodeCapped 가 먼저 보고 던진다, stream-trust.ts) 풀지 않는다. 남은 바이트 예산이 0 이면 풀지 않는다(읽지 못함). 마지막 겹의 상한은 limit 과 남은 예산 가운데
 * 작은 것, 가운데 겹의 상한은 원본 상한(limit 의 두 배 — ASCIIHex 처럼 원본이 결과의 두 배인 필터까지 받는다)과 남은 예산 가운데 작은 것이다.
 * 풀개는 겹의 상한(+ 작은 여유)을 넘기려는 순간 멈추고(decodeCapped 의 DecodeOptions), 겹마다 실제로 푼 바이트를 성공·실패와 무관하게 예산에서 뺀다 — 그래서 문서 하나가 실제로 푸는 양은 예산 + 스트림 하나
 * (마지막 겹 상한)를 넘지 않는다(수정 4). 풀지 못했거나 넘치면 null.
 */
export function streamBytes(s: PDFStream, budget: Budget, limit: number = CMAP_STREAM_LIMIT): Uint8Array | null {
  const left = budget.max - budget.used;
  if (left <= 0) return null;
  const cap = Math.min(limit, left);
  const raw = 2 * limit;
  try {
    const bytes = decodeCapped(s, cap, undefined, raw, {
      middleLimit: Math.min(raw, left), onDecoded: (n) => spendUpTo(budget, n),
    });
    return bytes.length > cap ? null : bytes;
  } catch {
    return null;
  }
}

/**
 * 폰트 사전의 /ToUnicode. 스트림이 아니면(이름 /Identity-H 등 포함) 없는 것으로, 항목이 하나도 없어도 없는 것으로 본다(PDF.js 와 같다).
 * pdf-lib 가 읽지 못한 객체(PDFInvalidObject — 내용 안의 `stream` 낱말 등)면 읽지 못함: PDF.js 는 그 스트림을 읽으므로 없는 것으로 보고 인코딩으로
 * 읽으면 조용히 틀린다(과제 3 재검토 5 N2).
 */
export function readToUnicodeState(ctx: PDFContext, dict: PDFDict, loaders: FontLoaders): Promise<ToUnicodeState> {
  const s = get(ctx, dict, "ToUnicode");
  if (s instanceof PDFInvalidObject) return Promise.resolve({ kind: "bad" });
  if (!(s instanceof PDFStream)) return Promise.resolve({ kind: "none" });
  return loaders.memo("tounicode", s, () => toUnicodeOfStream(s, loaders));
}

async function toUnicodeOfStream(s: PDFStream, loaders: FontLoaders): Promise<ToUnicodeState> {
  const bytes = streamBytes(s, loaders.work.bytes);
  if (bytes === null) return { kind: "bad" };
  try {
    // 항목은 넣는 대로 예산에서 빠진다 — 이 표가 아래에서 실패해도 쓴 만큼은 남는다
    const table = parseCMapText(bytes, loaders.work.entries);
    const use = table.useName === null ? null : await loaders.toUnicode(table.useName);
    if (table.useName !== null && use === null) return { kind: "bad" };
    const tu = toUnicodeFromTable(table, use);
    return isEmptyToUnicode(tu) ? { kind: "none" } : { kind: "ok", tu };
  } catch {
    return { kind: "bad" };
  }
}

/** 읽지 못한 폰트: 모든 조회가 비어 있다 */
export function brokenFont(id: string): LineFont {
  return {
    id, kind: "simple", baseName: "", embedded: false, vertical: false, trouble: "broken", emScale: 1, widthless: true,
    split: () => null, text: () => null, width: () => null, tableWidth: () => null, drawnText: () => null, codesFor: () => [], isSpace: () => false,
  };
}

/** 폰트 하나가 글자마다 보관하는 codesFor 답의 수 상한(넘으면 비우고 다시 쌓는다) */
const MAX_CODES_ANSWERS = 4096;

/**
 * codesFor 를 글자마다 한 번만 계산하게 감싼다(같은 글자면 같은 얼린 배열). 후보를 만드는 비용(역방향 표의 후보마다 나누기·다시 읽기)이
 * 같은 글자를 묻는 횟수만큼 곱해지지 않게 — 폰트 하나에서 서로 다른 글자들의 후보 합은 그 표의 항목 수를 넘지 않는다.
 */
export function oncePerChar<T>(compute: (char: string) => T[]): (char: string) => readonly T[] {
  const answers = new Map<string, readonly T[]>();
  return (char) => {
    const hit = answers.get(char);
    if (hit !== undefined) return hit;
    const answer = Object.freeze(compute(char));
    if (answers.size >= MAX_CODES_ANSWERS) answers.clear();
    answers.set(char, answer);
    return answer;
  };
}

/** 코드 후보 목록에서 겹친 것을 빼고 코드 오름차순으로 */
export function uniqueUnits<T extends { readonly code: number; readonly bytes: number }>(units: readonly T[]): T[] {
  const seen = new Set<string>();
  return units.filter((u) => { const k = `${u.bytes}:${u.code}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => a.code - b.code || a.bytes - b.bytes);
}
