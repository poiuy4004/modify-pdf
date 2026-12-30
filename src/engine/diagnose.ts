// 문서 진단: 여는 즉시 화면이 안내를 띄울 수 있게 스캔·서명·제한·크기를 한 번에 모은다(스펙 4.3).
// 서명 필드 읽기는 pdf-lib 설치본의 catalog.lookup / PDFDict.lookupMaybe 를 쓴다(암호 문서도 열린 상태라 그대로 읽힌다).
import { PDFArray, PDFDict, PDFName, PDFNull } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { exceedsComfort } from "../core/limits.ts";
import { createDeadline, deadlinePassed } from "./deadline.ts";
import type { Deadline, DeadlineOptions } from "./deadline.ts";
import { hasRestrictions } from "./encryption.ts";
import type { OpenedDocument } from "./open.ts";
import { pdfOf } from "./pdf-handle.ts";
import { summarizeScan } from "./scan-detect.ts";
import type { ScanSummary } from "./scan-detect.ts";

/**
 * null 은 "읽지 못함"이다. 0 이나 빈 요약으로 두면 "서명 없음"·"스캔 아님"으로 조용히 읽히므로 타입으로 구분한다.
 * 화면은 null 이면 해당 안내 대신 "확인하지 못함"을 띄운다.
 */
export interface Diagnosis {
  /** 앞쪽 쪽들의 스캔 요약. 요약 전체가 실패했을 때만 null. 예산 소진·상한으로 못 읽은 쪽은 scan.unknown 에 센다 */
  scan: ScanSummary | null;
  /** 서명 값이 있는 서명 필드 수(/FT /Sig 이고 /V 있음). 양식 구조가 어긋나거나 한도를 넘어 다 못 셌으면 null */
  signatureCount: number | null;
  /** 암호 문서이고 권한 비트가 전부 허용이 아님. 판정하지 못하면 안내가 더해지는 쪽(true) */
  restricted: boolean;
  encryptedWithOpenPassword: boolean;
  oversize: { pages: boolean; bytes: boolean };
}

/** 필드 트리를 훑는 한도. 순환·거대한 트리가 시간을 잡아먹지 않게 한다 */
const MAX_FIELD_NODES = 100_000;
const MAX_FIELD_DEPTH = 32;
/**
 * 훑는 항목 수(필드 노드 + 모든 /Kids 원소 + /Fields 원소) 합의 상한. 노드 수만 세면 여러 필드가 긴 /Kids 배열 하나를
 * 공유할 때 일이 노드 수 × 배열 길이로 곱해진다(검토 N11: 참조 50만 × 필드 400 에 5.8초). 이 PC 에서 100만 항목은
 * 수십 ms. 실문서 양식은 많아야 수천 항목이다.
 */
const MAX_FIELD_ITEMS = 1_000_000;
/** 항목 몇 개마다 시계를 볼지 */
const FIELD_CLOCK_CHECK_ITEMS = 4096;

const FT = PDFName.of("FT");
const V = PDFName.of("V");
const KIDS = PDFName.of("Kids");
const T = PDFName.of("T");

interface Inherited {
  ft: PDFName | undefined;
  hasValue: boolean;
}

/** 양식 구조가 규격과 달라 서명 수를 믿을 수 없을 때(또는 한도를 넘어 다 세지 못할 때) */
export class FormStructureError extends Error {
  override name = "FormStructureError";
}

const isDict = (v: unknown): v is PDFDict => v instanceof PDFDict;
const isArray = (v: unknown): v is PDFArray => v instanceof PDFArray;
const isName = (v: unknown): v is PDFName => v instanceof PDFName;

function expect<T>(value: unknown, is: (v: unknown) => v is T, what: string): T | undefined {
  if (value === undefined || value === PDFNull) return undefined;
  if (!is(value)) throw new FormStructureError(`${what} 의 형식이 맞지 않음`);
  return value;
}

/**
 * 서명 값이 있는 서명 필드 수. /FT 와 /V 는 부모에서 물려받을 수 있다(ISO 32000-1 12.7.3.1).
 * 필드 트리의 형식이 어긋나면(AcroForm 이 사전이 아님 등), 한도를 넘거나 마감이 지나 다 세지 못하면 FormStructureError.
 */
export function countSignatures(ctx: PDFContext, catalog: PDFDict, deadline?: Deadline): number {
  const acroForm = expect(catalog.lookup(PDFName.of("AcroForm")), isDict, "/AcroForm");
  const fields = expect(acroForm?.lookup(PDFName.of("Fields")), isArray, "/Fields");
  if (!fields) return 0;
  const seen = new Set<PDFDict>();
  let count = 0;
  let items = 0;
  /** 항목 n 개를 훑는다고 센다. 한도를 넘거나 마감이 지나면 다 세지 못한 것이므로 0 으로 숨기지 않고 알린다 */
  const spend = (n: number): void => {
    const before = items;
    items += n;
    if (items > MAX_FIELD_ITEMS) throw new FormStructureError("필드 트리 항목이 한도를 넘음");
    // 처음 한 번, 그 뒤로 항목 FIELD_CLOCK_CHECK_ITEMS 개마다 시계를 본다
    const crossed = before === 0 || Math.floor(items / FIELD_CLOCK_CHECK_ITEMS) !== Math.floor(before / FIELD_CLOCK_CHECK_ITEMS);
    if (crossed && deadline !== undefined && deadlinePassed(deadline)) throw new FormStructureError("진단 시간 마감을 넘음");
  };

  const visit = (node: PDFDict, inherited: Inherited, depth: number): void => {
    if (seen.has(node)) return; // 순환
    if (seen.size >= MAX_FIELD_NODES || depth > MAX_FIELD_DEPTH) throw new FormStructureError("필드 트리가 한도를 넘음");
    seen.add(node);
    spend(1);
    const ft = expect(node.lookup(FT), isName, "/FT") ?? inherited.ft;
    const hasValue = inherited.hasValue || valueIsPresent(node);
    const kidsArray = expect(node.lookup(KIDS), isArray, "/Kids");
    // 배열을 풀기 전에 길이만큼 먼저 센다(공유된 긴 배열을 노드마다 다 풀지 않게)
    if (kidsArray) spend(kidsArray.size());
    const kids = kidsArray?.asArray().map((k) => ctx.lookup(k)).filter((k) => k instanceof PDFDict) ?? [];
    // 자식이 이름(/T)을 가진 필드면 그쪽이 필드이고, 아니면 이 노드가 필드이고 자식은 위젯이다
    if (kids.some((k) => k.has(T))) {
      for (const kid of kids) visit(kid, { ft, hasValue }, depth + 1);
      return;
    }
    if (ft === PDFName.of("Sig") && hasValue) count++;
  };

  spend(fields.size());
  for (const f of fields.asArray()) {
    const node = ctx.lookup(f);
    if (node instanceof PDFDict) visit(node, { ft: undefined, hasValue: false }, 0);
  }
  return count;
}

/** 서명 값은 서명 사전이다. /V 가 비었거나(null) 사전이 아니면 서명이 없는 것으로 본다 */
function valueIsPresent(node: PDFDict): boolean {
  return node.lookup(V) instanceof PDFDict;
}

/**
 * 한 부분을 따로 감싼다. 실패하면 fallback 을 돌려주고(한 부분의 실패가 다른 부분을 지우지 않게),
 * 우리 코드의 버그가 null 로 가려지지 않도록 부분 이름과 예외 이름만 남긴다(문서 내용·암호는 싣지 않는다).
 */
function attempt<T>(part: string, fallback: T, run: () => T): T {
  try {
    return run();
  } catch (e) {
    console.warn(`[diagnose] ${part} 읽기 실패: ${e instanceof Error ? e.name : typeof e}`);
    return fallback;
  }
}

/**
 * 진단. 스캔과 서명 세기는 하나의 시간 마감(기본 DIAGNOSE_TIME_LIMIT_MS)을 나눠 쓴다. options 로 시계와 마감을
 * 바꿀 수 있다(테스트). 서명 세기를 먼저 한다: 실문서에서는 금방 끝나고(항목 상한 100만으로 묶임), 마감에 걸리기 쉬운
 * 쪽은 스캔이라 스캔이 시간을 다 써도 서명 수는 남게 하려는 순서다.
 */
export function diagnose(doc: OpenedDocument, options?: DeadlineOptions): Diagnosis {
  const pdf = pdfOf(doc); // 엔진이 연 문서가 아니면 호출 규약 위반이므로 예외로 알린다
  const enc = doc.encryption;
  const deadline = createDeadline(options);
  const signatureCount = attempt<number | null>("signatures", null, () => countSignatures(pdf.context, pdf.catalog, deadline));
  const scan = attempt<ScanSummary | null>("scan", null, () => summarizeScan(doc, { deadline }));
  return {
    scan,
    signatureCount,
    restricted: attempt("restriction", true, () => enc !== null && hasRestrictions(enc)),
    encryptedWithOpenPassword: enc?.hasOpenPassword === true,
    oversize: exceedsComfort({ pages: doc.pages.length, bytes: doc.original.length }),
  };
}
