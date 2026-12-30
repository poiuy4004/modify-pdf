// 스캔 판정이 문서 범위로 나눠 쓰는 상태와 한도. 비용이 큰 입력(압축 폭탄, 연산자·폼·스트림 폭주)을
// 바이트 예산·구조 상한·시간 마감으로 막는다. 시간 마감은 최종 안전망이고, 앞의 둘은 결정적 방어다.
import type { PDFDict, PDFObject, PDFStream } from "@cantoo/pdf-lib";
import { createDeadline, deadlinePassed } from "./deadline.ts";
import type { Deadline, DeadlineOptions } from "./deadline.ts";
import type { PageTextStats } from "./scan-detect.ts";

/** 풀어낸 내용 스트림 하나가 이보다 크면 그 쪽은 unknown */
export const SCAN_STREAM_BYTE_LIMIT = 4 * 1024 * 1024;
/**
 * 한 쪽(폼 포함)과 문서 전체에서 풀어 읽는 바이트 예산. 넘으면 그 쪽은 unknown 이고, 문서 예산이 바닥나면
 * 남은 쪽은 풀지 않고 바로 unknown 이다. 풀다 실패한 바이트도 예산에서 뺀다(실제로 쓴 비용이므로).
 * 실문서는 samples 58개에서 문서당 16MiB 미만을 썼다. 쪽 예산 16MiB 는 스트림 상한(4MiB)의 4배.
 */
export const SCAN_PAGE_BYTE_BUDGET = 16 * 1024 * 1024;
export const SCAN_DOC_BYTE_BUDGET = 24 * 1024 * 1024;
/**
 * 연산자 몇 개마다 시계를 볼지(2의 거듭제곱). 연산자 처리 자체는 하나에 1µs 안팎이라 이 간격은 수 ms 안이다.
 * 연산자 하나 안의 긴 작업(긴 토큰·인라인 그림 끝 찾기)은 이 간격과 따로, 토크나이저가 읽은 양(16KiB)마다 시계를 본다.
 */
export const SCAN_CLOCK_CHECK_OPS = 4096;
/** /XObject 사전을 이름 맵으로 바꿀 때 항목 몇 개마다 시계를 볼지 */
export const SCAN_CLOCK_CHECK_ENTRIES = 4096;
/*
 * 구조 상한(결정적 방어). 값은 samples/public 58개(앞 100쪽)의 실제 최대치를 재서 그 수십 배로 잡았다:
 * 쪽당 /Contents 스트림 수 최대 9(→512, 57배), 쪽당 연산자 수 최대 263,784(→6M, 23배),
 * 문서당 연산자 수 최대 715,400(→16M, 22배), 문서당 폼 방문 수 최대 2,565(→50,000, 19배).
 */
/** 쪽 /Contents 배열의 스트림 수 */
export const SCAN_MAX_CONTENT_STREAMS = 512;
/** 한 쪽(폼 포함)에서 읽는 연산자 수 */
export const SCAN_PAGE_OP_LIMIT = 6_000_000;
/** 문서 전체에서 읽는 연산자 수 */
export const SCAN_DOC_OP_LIMIT = 16_000_000;
/** 문서 전체에서 따라가는 폼 방문 수(캐시에 맞은 것도 센다) */
export const SCAN_DOC_FORM_VISIT_LIMIT = 50_000;
/**
 * 문서 전체에서 실제로 푸는 서로 다른 스트림 수(같은 스트림은 한 번만 푼다). samples 58개 최대 2,581(→20,000, 7.7배).
 * 작은 Flate 스트림 하나 풀기가 이 PC 에서 약 40µs 라 상한까지 약 0.8초다(쪽마다 다른 작은 스트림 512개 × 100쪽 입력).
 */
export const SCAN_DOC_DECODE_LIMIT = 20_000;
/**
 * 풀어 둔 스트림 캐시 전체 크기 상한(문서 하나를 읽는 동안). 스트림 상한(4MiB)의 2배라 가장 큰 공유 스트림도 하나는
 * 담긴다. 캐시는 여러 쪽이 같은 내용 스트림을 다시 부를 때 푸는 시간만 아낀다(폼은 결과 캐시가 따로 있고, 예산은 적중해도
 * 뺀다). 넘으면 더 담지 않는다 — 판정은 같고 다시 풀 뿐이다. 진단이 쥐는 메모리를 수십 MB 안으로 두려는 값.
 */
export const SCAN_DECODE_CACHE_BYTE_LIMIT = 8 * 1024 * 1024;

/** 폼 하나(쪽에서 바로 부른 것)를 분석한 결과. 같은 폼을 여러 쪽이 부르면 한 번만 푼다 */
export interface FormResult {
  readonly stats: PageTextStats;
  /** 그 폼 안에서 방문한 폼 키(쪽의 방문 기록에 합친다) */
  readonly keys: ReadonlySet<string>;
}

/** 스트림 하나를 풀어 본 결과: 바이트, 스트림 상한(4MiB) 초과, 또는 풀기 실패(깨짐·구조 상한) */
export type DecodeOutcome = { readonly bytes: Uint8Array } | { readonly tooBig: true } | { readonly error: unknown };

export interface ScanOptions extends DeadlineOptions {
  /** 이미 만든 마감을 나눠 쓴다(diagnose 가 서명 세기와 함께 쓴다). 주면 now·timeLimitMs 는 보지 않는다 */
  deadline?: Deadline;
}

/** 문서 범위에서 쪽들이 나눠 쓰는 것: 남은 바이트, 마감, 연산·폼 방문 수, 폼 분석 결과와 리소스 관련 캐시 */
export interface ScanShared {
  remaining: number;
  readonly forms: Map<string, FormResult>;
  readonly deadline: Deadline;
  ops: number;
  formVisits: number;
  /** 실제로 푼 스트림 수 */
  decodes: number;
  /** 풀어 본 스트림의 결과. 여러 쪽이 같은 스트림을 가리키면 다시 풀지 않는다(예산은 쓸 때마다 뺀다) */
  readonly decoded: Map<PDFStream, DecodeOutcome>;
  /** decoded 에 담은 바이트 합(SCAN_DECODE_CACHE_BYTE_LIMIT 까지) */
  decodedBytes: number;
  /** 리소스 사전 객체마다 붙이는 번호(폼 캐시 키용). 같은 사전이면 같은 번호 */
  readonly resourceIds: Map<PDFDict, number>;
  /** /XObject 사전 → 이름(복호한 글자열) → 객체. 문서를 읽는 동안만 쓰므로 나중에 사전이 바뀌어도 낡지 않는다 */
  readonly xobjectMaps: Map<PDFDict, Map<string, PDFObject>>;
}

export function createScanShared(options: ScanOptions = {}): ScanShared {
  return {
    remaining: SCAN_DOC_BYTE_BUDGET,
    forms: new Map(),
    deadline: options.deadline ?? createDeadline(options),
    ops: 0,
    formVisits: 0,
    decodes: 0,
    decoded: new Map(),
    decodedBytes: 0,
    resourceIds: new Map(),
    xobjectMaps: new Map(),
  };
}

/** 예산·마감 때문에 읽지 못함(입력이 아니라 상태에 달린 실패 — 결과를 캐시하지 않고 그 쪽을 중단한다) */
export class BudgetExceeded extends RangeError {}

/** 시계를 보고 마감이 지났으면 문서 예산을 0 으로 하고 던진다 */
export function checkDeadline(shared: ScanShared): void {
  if (deadlinePassed(shared.deadline)) {
    shared.remaining = 0;
    throw new BudgetExceeded("스캔 시간 마감을 넘음");
  }
}
