// 가리기 계산 결과의 꼴(5단계 B1 — 스펙 6.2·6.3, 계획 D19·D26·D29. B2 과제 2 가 D20 의 셈·사실을 더함): 쪽마다 영역별 막힘 까닭과 지운 것의 셈.
// 확인 창의 셈과 내려받기 때의 셈을 같은 함수(엔진)가 내고, 앱·화면은 이 꼴만 읽는다. 문구는 src/app/redact-text.ts 한 곳에 둔다.

import type { PageId } from "./doc-state.ts";
import type { RemnantReport } from "./remnant-report.ts";

/**
 * 영역(또는 쪽 전체)을 막는 까닭(D26 + 개정 1 D29 "pattern"). 목록은 워커 경계를 넘어온 값을 거를 때도 쓴다(engine-connection.ts).
 * 5단계 B2 과제 10(D22): 엔진이 더는 내지 않는 "image-partial"·"inline-image"(그림은 다시 쓰거나 통째로 지운다)·"glyph-in-form"(폼 안 글자는 폼 사본에서 뺀다)을 뺐다
 */
export const REDACT_BLOCK_REASONS = [
  "form",
  "glyph-unknown",
  "glyph-zero-size",
  "glyph-clip-mode",
  "glyph-vertical",
  "glyph-width",
  "content-unreadable",
  "content-unbalanced",
  "pattern",
  // 5단계 B2(과제 2): 그 쪽의 폼 호출·폼 사본이 상한(REDACT_FORM_*)을 넘어 다 지울 수 없다
  "form-limit",
] as const;
export type RedactBlockReason = (typeof REDACT_BLOCK_REASONS)[number];

/** 알려진 막힘 까닭인가 */
export const isRedactBlockReason = (v: unknown): v is RedactBlockReason => typeof v === "string" && (REDACT_BLOCK_REASONS as readonly string[]).includes(v);

/**
 * 영역에 일부만 걸친 그림을 다시 쓰지 못해 그리기를 통째로 지운 까닭(5단계 B2 — D20): 풀기 실패, 다시 쓰지 않는 형식, 풀린 크기 상한 넘음,
 * 사본 상한 넘음. 목록은 워커 경계를 넘어온 값을 거를 때도 쓴다(engine-connection.ts)
 */
export const REDACT_WHOLE_REASONS = ["decode-failed", "unsupported", "too-large", "copy-limit"] as const;
export type RedactWholeReason = (typeof REDACT_WHOLE_REASONS)[number];

/** 알려진 통째로 지운 까닭인가 */
export const isRedactWholeReason = (v: unknown): v is RedactWholeReason => typeof v === "string" && (REDACT_WHOLE_REASONS as readonly string[]).includes(v);

/** 영역 하나가 지운(또는 남긴) 것의 셈. 모두 0 이상 정수 */
export interface RedactCounts {
  /** 뺀 글자 */
  readonly glyphs: number;
  /** 지운 원래 그림 그리기 */
  readonly images: number;
  /** 지운 새 그림(3단계 개체 — D10) */
  readonly newImages: number;
  /**
   * 지운 그리기 가운데 같은 이름이 그 쪽(폼·Type3 글리프 안 포함)에 아직 그려져 그 쪽 자원에 이름이 남는 수(D15 — 쪽 안의 셈).
   * 파일 전체에 남는 그림 객체 수는 저장 알림의 RedactTotals.imageObjectsKept(이 파일 RedactTotals)로 따로 센다 — 둘은 뜻이 다르다
   */
  readonly imagesKept: number;
  /** 칠을 뺀 도형(영역에 다 듦 — D9) */
  readonly shapes: number;
  /** 영역에 걸치기만 해 남긴 도형(D9) */
  readonly shapesCrossing: number;
  /** 지운 셰이딩(sh) */
  readonly shadings: number;
  /** 뺀 주석(D12) */
  readonly annots: number;
  /** 뺀 대체 글(D13) */
  readonly altTexts: number;
  /** 일부만 지운 그림 그리기(다시 씀 — XObject·인라인, 5단계 B2 D20). 같은 그리기에 걸친 영역은 저마다 센다 */
  readonly imagesPartial: number;
  /** 통째로 지운 그림 그리기(일부만 걸쳤지만 다시 쓸 수 없어 그리기를 지움 — D20) */
  readonly imagesWhole: number;
}

/** RedactCounts 의 열쇠 전부(차례 고정). 셈 비교(redact-state.ts)와 워커 경계 거르기(engine-connection.ts)가 같은 목록을 쓴다 */
export const REDACT_COUNT_KEYS = [
  "glyphs", "images", "newImages", "imagesKept", "shapes", "shapesCrossing", "shadings", "annots", "altTexts", "imagesPartial", "imagesWhole",
] as const satisfies readonly (keyof RedactCounts)[];

/** 그 쪽에서 다시 쓴 그림의 사실(D20 — 그리기 단위, 같은 그리기는 한 번만). 모두 0 이상 */
export interface RedactRewriteFacts {
  /** 다시 쓴 그림 수 */
  readonly images: number;
  /** 그 가운데 원래가 손실 형식(DCT·손실 JPX)이던 수 */
  readonly lossy: number;
  /** 그 가운데 깊이가 바뀐 수(16→8, JPX 가 원래 깊이와 다름) */
  readonly depthChanged: number;
  /**
   * 다시 쓰기 전 데이터 바이트 합 — XObject 는 그림·마스크 스트림의 파일 속 바이트(사전 제외), 인라인은 쪽 내용 속 데이터 자리(ID 뒤 공백 하나 다음부터
   * EI 앞까지 — 헤더 BI…ID 제외). 둘 다 "데이터"만 잰다(과제 9 — 6c 걱정 3)
   */
  readonly bytesBefore: number;
  /** 다시 쓴 뒤 데이터 바이트 합 — bytesBefore 와 같은 자리를 잰다(XObject 는 사본 스트림의 Flate 바이트, 인라인은 새 데이터 자리 — 새 헤더 제외) */
  readonly bytesAfter: number;
  /** 그 쪽만의 사본으로 만든 폼 수 */
  readonly formCopies: number;
}

/** RedactRewriteFacts 의 열쇠 전부(차례 고정). 쪽 사실 비교(redact-state.ts)와 워커 경계 거르기(engine-connection.ts)가 같은 목록을 쓴다 */
export const REDACT_REWRITE_KEYS = [
  "images", "lossy", "depthChanged", "bytesBefore", "bytesAfter", "formCopies",
] as const satisfies readonly (keyof RedactRewriteFacts)[];

export interface RedactAreaReport {
  readonly id: number;
  /** 막혔으면 그 까닭(그 영역은 아무것도 지우지 않는다 — 약속 17), 아니면 null */
  readonly blocked: RedactBlockReason | null;
  /** 그 영역을 막는 까닭 전부(B2 — 확인 창이 모두 보인다). B1 동작에서는 blocked === null ? [] : [blocked] */
  readonly reasons: readonly RedactBlockReason[];
  readonly counts: RedactCounts;
}

export interface RedactPageReport {
  readonly page: PageId;
  readonly areas: readonly RedactAreaReport[];
  /** 쪽 전체를 막는 까닭(그 쪽의 모든 적용 영역이 막힌다), 없으면 null */
  readonly pageBlocked: RedactBlockReason | null;
  /** 그 쪽 잎에서 뺀 딸린 자료(D14) */
  readonly extrasRemoved: readonly ("Thumb" | "PieceInfo" | "Metadata")[];
  /** 그 쪽에서 다시 쓴 그림·폼 사본의 사실(D20) */
  readonly rewrite: RedactRewriteFacts;
  /** 통째로 지운 그리기의 까닭별 수(D20) */
  readonly whole: Readonly<Record<RedactWholeReason, number>>;
  /** 이 쪽의 풀기 가운데 풀개 불러오기 실패가 있었다(기억하지 않음 — D4·개정 1 M8). 확인 창이 한 줄로 알린다 */
  readonly loaderFailed: boolean;
}

export interface RedactPlanResult {
  readonly pages: readonly RedactPageReport[];
  /**
   * 그리기를 지운 그림 객체 가운데 결과 파일 어딘가(영역 없는 다른 쪽 포함)에서 아직 그려져 남는 수 — 저장 알림의 RedactTotals.imageObjectsKept 와
   * 같은 셈(과제 7 — 전체 쪽 차례로 셈한다, 개정 1 I7). 영역별 imagesKept(그 쪽 안의 셈)와 뜻이 다르다
   */
  readonly imageObjectsKept: number;
  /** 사본을 만든 원래 폼 가운데 쓸기 뒤에도 결과에서 닿는 것의 수(D19·D20 — imageObjectsKept 와 같은 셈: 다른 쪽이 그 폼을 그리면 남는다) */
  readonly formObjectsKept: number;
  /** 지운 글자의 말이 문서의 다른 곳에 남은 셈과 자리(5단계 B3 과제 2 — D12·D15, remnant-report.ts). 저장 보고에는 없다 */
  readonly remnants: RemnantReport;
}

/** 모든 셈이 0 인 새 값 */
export function emptyCounts(): RedactCounts {
  return { glyphs: 0, images: 0, newImages: 0, imagesKept: 0, shapes: 0, shapesCrossing: 0, shadings: 0, annots: 0, altTexts: 0, imagesPartial: 0, imagesWhole: 0 };
}

/** 다시 쓰기 사실이 모두 0 인 새 값 */
export function emptyRewrite(): RedactRewriteFacts {
  return { images: 0, lossy: 0, depthChanged: 0, bytesBefore: 0, bytesAfter: 0, formCopies: 0 };
}

/** 네 까닭 모두 0 인 새 값 */
export function emptyWhole(): Record<RedactWholeReason, number> {
  return { "decode-failed": 0, unsupported: 0, "too-large": 0, "copy-limit": 0 };
}

/** 영역 보고 하나. 까닭 목록은 막힘 까닭 하나(또는 없음) — B1 동작 그대로(5단계 B2 과제 2). 여러 까닭을 모으는 판정은 reasons 를 따로 채운다 */
export function redactAreaReport(id: number, blocked: RedactBlockReason | null, counts: RedactCounts): RedactAreaReport {
  return { id, blocked, reasons: blocked === null ? [] : [blocked], counts };
}

/** 다시 쓴 그림·통째로 지운 그리기·풀개 불러오기 실패가 없는 쪽 사실(5단계 B2 과제 2 — 다시 쓰기 길이 들어오기 전의 기본값) */
export function emptyPageFacts(): Pick<RedactPageReport, "rewrite" | "whole" | "loaderFailed"> {
  return { rewrite: emptyRewrite(), whole: emptyWhole(), loaderFailed: false };
}

/** 두 다시 쓰기 사실의 항목별 합 */
export function addRewrite(a: RedactRewriteFacts, b: RedactRewriteFacts): RedactRewriteFacts {
  return {
    images: a.images + b.images,
    lossy: a.lossy + b.lossy,
    depthChanged: a.depthChanged + b.depthChanged,
    bytesBefore: a.bytesBefore + b.bytesBefore,
    bytesAfter: a.bytesAfter + b.bytesAfter,
    formCopies: a.formCopies + b.formCopies,
  };
}

/** 두 셈의 항목별 합 */
export function addCounts(a: RedactCounts, b: RedactCounts): RedactCounts {
  return {
    glyphs: a.glyphs + b.glyphs,
    images: a.images + b.images,
    newImages: a.newImages + b.newImages,
    imagesKept: a.imagesKept + b.imagesKept,
    shapes: a.shapes + b.shapes,
    shapesCrossing: a.shapesCrossing + b.shapesCrossing,
    shadings: a.shadings + b.shadings,
    annots: a.annots + b.annots,
    altTexts: a.altTexts + b.altTexts,
    imagesPartial: a.imagesPartial + b.imagesPartial,
    imagesWhole: a.imagesWhole + b.imagesWhole,
  };
}

/** 모든 쪽·영역의 셈을 더한다. 영역의 셈을 있는 그대로 더한다 — 막힌 영역의 셈을 0 으로 두는 것은 결과를 내는 쪽(엔진)의 몫이다 */
export function totalCounts(r: Pick<RedactPlanResult, "pages">): RedactCounts {
  let sum = emptyCounts();
  for (const page of r.pages) for (const area of page.areas) sum = addCounts(sum, area.counts);
  return sum;
}

/** 두 까닭별 수의 항목별 합 */
export function addWhole(a: Readonly<Record<RedactWholeReason, number>>, b: Readonly<Record<RedactWholeReason, number>>): Record<RedactWholeReason, number> {
  const out = emptyWhole();
  for (const k of REDACT_WHOLE_REASONS) out[k] = a[k] + b[k];
  return out;
}

/**
 * 가리기 셈 합계(5단계 B2 과제 9): 영역 셈의 합(totalCounts — imagesKept 도 영역별 셈의 합)에 쪽마다의 다시 쓰기 사실 합(rewrite)·통째로 지운 까닭별 수 합(whole)·
 * 풀개 불러오기 실패가 하나라도 있었는가(loaderFailed)와 쓸기 뒤 남는 객체 수 둘을 더한 값. 확인 창(redact-plan 결과)과 저장 알림(build-notices.ts 의
 * BuildDetail.redactions)이 같은 함수(redactTotals)로 내므로 같은 상태면 같은 값이다. 문구는 앱이 붙인다 — loaderFailed 는 "풀개를 불러오지 못해 통째로 지움"
 * (그때 whole 의 decode-failed 에 든다), formObjectsKept 는 "다른 곳에서도 그려지거나(읽지 못한 내용이 그릴 수 있는 경우 포함) 가리켜 원래 폼이 남음"
 */
export interface RedactTotals extends RedactCounts {
  /** 그리기를 지운 그림 객체 가운데 쓸기 뒤 결과에서 아직 닿는 수(D15) */
  readonly imageObjectsKept: number;
  /** 사본을 뜬 원래 폼 가운데 쓸기 뒤에도 결과에서 닿는 수(D19) */
  readonly formObjectsKept: number;
  /** 쪽 rewrite 의 합(바이트 칸의 뜻은 RedactRewriteFacts) */
  readonly rewrite: RedactRewriteFacts;
  /** 쪽 whole 의 합 */
  readonly whole: Readonly<Record<RedactWholeReason, number>>;
  /** 어느 쪽에서든 풀개 불러오기가 실패했다 */
  readonly loaderFailed: boolean;
}

/** 계획 결과(또는 같은 꼴의 저장 보고 — 남은 곳 보고는 합계에 들지 않는다)의 합계 */
export function redactTotals(r: Pick<RedactPlanResult, "pages" | "imageObjectsKept" | "formObjectsKept">): RedactTotals {
  let rewrite = emptyRewrite();
  let whole = emptyWhole();
  for (const p of r.pages) {
    rewrite = addRewrite(rewrite, p.rewrite);
    whole = addWhole(whole, p.whole);
  }
  return {
    ...totalCounts(r), imageObjectsKept: r.imageObjectsKept, formObjectsKept: r.formObjectsKept, rewrite, whole, loaderFailed: r.pages.some((p) => p.loaderFailed),
  };
}

/**
 * 두 합계의 항목별 합(나누기가 파일마다의 알림을 모을 때), loaderFailed 는 하나라도. 남는 객체 두 수(imageObjectsKept·formObjectsKept)의 합은 "부분마다 센
 * 수의 합"이지 문서 전체의 수가 아니다 — 같은 원래 객체가 여러 파일에 남거나, 다른 파일의 쪽이 그려서 남던 객체가 그 파일에는 없을 수 있다(최대로 바꿔도
 * 맞지 않는다). 나누기 화면은 이 합을 쓰지 않고 "그런 파일 수"로 말한다(split-text.ts redactionsLine)
 */
export function addTotals(a: RedactTotals, b: RedactTotals): RedactTotals {
  return {
    ...addCounts(a, b), imageObjectsKept: a.imageObjectsKept + b.imageObjectsKept, formObjectsKept: a.formObjectsKept + b.formObjectsKept,
    rewrite: addRewrite(a.rewrite, b.rewrite), whole: addWhole(a.whole, b.whole), loaderFailed: a.loaderFailed || b.loaderFailed,
  };
}
