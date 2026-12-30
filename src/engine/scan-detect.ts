// 스캔 문서 판정: 쪽의 내용 명령을 세어 "글자가 없는 쪽", "보이지 않는 글자층만 있는 쪽"을 찾는다.
// PDF.js 의 연산자 목록은 그림을 디코딩하므로 쓰지 않는다(계획 설계 결정 6).
// pdf-lib 설치본(2.11.1)에서 확인한 API: PDFPageLeaf.Contents(), PDFDict.get·lookupMaybe·entries,
// PDFContext.lookupMaybe, PDFName.decodeText, PDFRef.tag. 스트림 풀기는 scan-decode.ts.
// 상속 /Resources 는 PDFPageLeaf.Resources() 를 쓰지 않고 직접 찾는다: 그것은 /Parent 를 재귀로 끝까지 올라가
// 순환이면 스택이 넘치고(그 쪽이 unknown), 길면 쪽마다 사슬 전체를 훑는다.
import { PDFArray, PDFDict, PDFName, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { iterateContentOps } from "./content-tokens.ts";
import type { ContentOp } from "./content-tokens.ts";
import type { OpenedDocument } from "./open.ts";
import { pdfOf } from "./pdf-handle.ts";
import { decodeCapped } from "./scan-decode.ts";
import {
  BudgetExceeded, SCAN_CLOCK_CHECK_ENTRIES, SCAN_CLOCK_CHECK_OPS, SCAN_DECODE_CACHE_BYTE_LIMIT, SCAN_DOC_DECODE_LIMIT, SCAN_DOC_FORM_VISIT_LIMIT, SCAN_DOC_OP_LIMIT, SCAN_MAX_CONTENT_STREAMS,
  SCAN_PAGE_BYTE_BUDGET, SCAN_PAGE_OP_LIMIT, SCAN_STREAM_BYTE_LIMIT, checkDeadline, createScanShared,
} from "./scan-shared.ts";
import type { FormResult, ScanOptions, ScanShared } from "./scan-shared.ts";
import { MAX_PARENT_STEPS } from "./page-geometry.ts";

export { createScanShared, SCAN_DOC_BYTE_BUDGET, SCAN_PAGE_BYTE_BUDGET, SCAN_STREAM_BYTE_LIMIT } from "./scan-shared.ts";
export type { ScanOptions, ScanShared } from "./scan-shared.ts";

export interface PageTextStats {
  visibleTextOps: number;
  invisibleTextOps: number;
  imageOps: number;
  /** 내용을 끝까지 읽지 못했다(문법 오류·너무 큼·폼이 너무 깊음 등). 이때 위 수는 읽은 데까지다 */
  unknown: boolean;
}

export interface ScanSummary {
  sampled: number;
  noText: number;
  invisibleOnly: number;
  unknown: number;
  total: number;
}

/** 앞에서부터 이만큼만 센다 */
export const SCAN_SAMPLE_LIMIT = 100;
/** 폼 XObject 를 따라가는 깊이(쪽 내용이 0). 큰 그림 쪽 세기(large-images.ts)도 같은 깊이를 쓴다 */
export const MAX_FORM_DEPTH = 3;
/** 한 쪽에서 읽는 폼 방문 수 상한(쪽 방문 기록 크기) */
const MAX_FORM_VISITS_PER_PAGE = 2000;

const XOBJECT = PDFName.of("XObject");
const SUBTYPE = PDFName.of("Subtype");
const RESOURCES = PDFName.of("Resources");
const PARENT = PDFName.of("Parent");
const IMAGE = PDFName.of("Image");
const FORM = PDFName.of("Form");

const INVISIBLE_MODES: ReadonlySet<number> = new Set([3, 7]);
const TEXT_SHOWING_OPS: ReadonlySet<string> = new Set(["Tj", "TJ", "'", '"']);

interface PageBudget {
  remaining: number;
  ops: number;
}

/** 폼 분석이 바깥(부른 쪽) 리소스 사전을 실제로 조회했는지 기록한다(폼 캐시 키에 리소스를 넣을지 정한다) */
interface ResourceUse {
  readonly dict: PDFDict | undefined;
  used: boolean;
}

interface ScanContext {
  readonly ctx: PDFContext;
  readonly stats: PageTextStats;
  readonly visited: Set<string>;
  readonly page: PageBudget;
  readonly doc: ScanShared;
  /** 쪽에서 바로 부른, 자기 /Resources 가 없는 폼을 분석하는 중이면 그 물려받은 사전의 사용 기록 */
  readonly inheritedUse?: ResourceUse;
}

/**
 * 스트림 하나를 풀어 바이트로. 상한(스트림·쪽·문서 예산 중 가장 작은 것)을 넘기 전에 풀기를 멈춘다:
 * `getBytes(상한 + 1)` 은 필요한 만큼만 풀고 멈춘다(설치본 DecodeStream.getBytes 확인 — 테스트로 고정).
 * 원본 크기·필터 겹 수·가운데 겹 크기 상한은 scan-decode.ts 가 맡는다.
 */
function decodeStream(sc: Pick<ScanContext, "page" | "doc">, stream: PDFStream): Uint8Array {
  checkDeadline(sc.doc);
  const limit = Math.max(0, Math.min(SCAN_STREAM_BYTE_LIMIT, sc.page.remaining, sc.doc.remaining));
  const charge = (n: number): void => {
    sc.page.remaining = Math.max(0, sc.page.remaining - n);
    sc.doc.remaining = Math.max(0, sc.doc.remaining - n);
  };
  // 같은 스트림은 문서 안에서 한 번만 푼다. 예산은 풀 때와 똑같이 뺀다(판정이 캐시 유무에 달리지 않게)
  let outcome = sc.doc.decoded.get(stream);
  // 예산이 바닥났으면 풀지 않는다(풀었다면 첫 바이트에서 예산을 넘었을 것이다. 가운데 겹을 8MiB 까지 푸는 일도 막는다)
  if (limit === 0 && (outcome === undefined || !("bytes" in outcome) || outcome.bytes.length > 0)) {
    if (outcome !== undefined && "error" in outcome) throw outcome.error;
    return overLimit(sc, limit, charge);
  }
  if (outcome === undefined) {
    if (++sc.doc.decodes > SCAN_DOC_DECODE_LIMIT) {
      sc.doc.remaining = 0;
      throw new BudgetExceeded("푸는 스트림 수가 상한을 넘음");
    }
    let bytes: Uint8Array;
    try {
      // 필터 가운데 겹에서 푼 바이트도 비용이므로 예산에서 뺀다(실패해도)
      bytes = decodeCapped(stream, limit, charge);
    } catch (e) {
      sc.doc.decoded.set(stream, { error: e }); // 깨진 스트림·구조 상한: 입력의 성질이라 다시 풀어도 같다
      throw e;
    }
    // 예산 때문에 끊긴 결과는 그때의 예산에 달린 것이라 기억하지 않는다. 스트림 상한을 넘은 것은 입력의 성질이다
    if (bytes.length > limit && bytes.length <= SCAN_STREAM_BYTE_LIMIT) overLimit(sc, limit, charge);
    outcome = bytes.length <= limit ? { bytes } : { tooBig: true };
    // 바이트는 캐시 전체 상한 안에서만 담는다(넘으면 다음에 다시 푼다 — 판정은 같다)
    const size = "bytes" in outcome ? outcome.bytes.length : 0;
    if (sc.doc.decodedBytes + size <= SCAN_DECODE_CACHE_BYTE_LIMIT) {
      sc.doc.decoded.set(stream, outcome);
      sc.doc.decodedBytes += size;
    }
  }
  if ("error" in outcome) throw outcome.error;
  if ("tooBig" in outcome || outcome.bytes.length > limit) return overLimit(sc, limit, charge);
  charge(outcome.bytes.length);
  return outcome.bytes;
}

/** 풀린 크기가 상한을 넘었다: 풀었다면 limit + 1 바이트를 쓰고 멈췄을 것이다 */
function overLimit(sc: Pick<ScanContext, "page">, limit: number, charge: (n: number) => void): never {
  charge(limit + 1);
  if (limit < SCAN_STREAM_BYTE_LIMIT) {
    sc.page.remaining = 0; // 이 쪽은 더 풀지 않는다
    throw new BudgetExceeded("내용 스트림이 크기 예산을 넘음");
  }
  throw new RangeError("내용 스트림이 크기 상한을 넘음");
}

/** 쪽의 /Contents(스트림 하나 또는 배열)를 풀어 줄바꿈으로 이어 붙인다 */
function readPageContents(sc: ScanContext, contents: unknown): Uint8Array {
  if (contents instanceof PDFArray && contents.size() > SCAN_MAX_CONTENT_STREAMS) {
    throw new RangeError("/Contents 배열이 너무 김");
  }
  const items = contents instanceof PDFArray ? contents.asArray() : [contents];
  const parts: Uint8Array[] = [];
  let total = 0;
  for (const raw of items) {
    const item: unknown = sc.ctx.lookup(raw as PDFObject);
    if (!(item instanceof PDFStream)) continue;
    const bytes = decodeStream(sc, item);
    total += bytes.length;
    if (total > SCAN_STREAM_BYTE_LIMIT) throw new RangeError("내용 스트림이 너무 큼");
    parts.push(bytes);
  }
  const out = new Uint8Array(total + parts.length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
    out[at++] = 0x0a;
  }
  return out;
}

function lastNumber(op: ContentOp): number | null {
  const operand = op.operands.at(-1);
  return operand?.kind === "number" ? operand.value : null;
}

/**
 * 이름(복호한 글자열) → XObject. 토큰을 PDFName 으로 만들지 않아 pdf-lib 의 전역 이름 풀이 부풀지 않는다.
 * 항목이 수십만 개인 사전도 있을 수 있어 만드는 중에 시계를 보고, 다 만든 맵만 캐시한다.
 */
function xobjectMap(shared: ScanShared, resources: PDFDict | undefined): Map<string, PDFObject> | undefined {
  const xobjects = resources?.lookupMaybe(XOBJECT, PDFDict);
  if (xobjects === undefined) return undefined;
  // /XObject 사전 객체로 캐시한다: 쪽마다 따로 만든 /Resources 가 큰 /XObject 사전 하나를 공유해도 한 번만 만든다
  let map = shared.xobjectMaps.get(xobjects);
  if (map === undefined) {
    const entries = xobjects.entries();
    map = new Map();
    for (let i = 0; i < entries.length; i++) {
      if (i % SCAN_CLOCK_CHECK_ENTRIES === SCAN_CLOCK_CHECK_ENTRIES - 1) checkDeadline(shared);
      const [key, value] = entries[i] as [PDFName, PDFObject];
      map.set(key.decodeText(), value);
    }
    shared.xobjectMaps.set(xobjects, map);
  }
  return map;
}

/** 리소스 사전 객체의 번호(문서 범위). 같은 사전이면 같은 번호, 없으면 0 */
function resourceId(shared: ScanShared, resources: PDFDict | undefined): number {
  if (resources === undefined) return 0;
  let id = shared.resourceIds.get(resources);
  if (id === undefined) {
    id = shared.resourceIds.size + 1;
    shared.resourceIds.set(resources, id);
  }
  return id;
}

/**
 * 쪽의 /Resources(자기 것 또는 /Parent 에서 물려받은 것). 처음 만난 키의 값을 쓴다(설치본 PDFPageLeaf.Resources 와 같은 규칙).
 * 순환하면 거기서 멈추고(PDF.js getInheritableProperty 와 같음), 너무 깊으면 RangeError(그 쪽 unknown).
 */
export function pageResources(ctx: PDFContext, page: PDFDict): PDFDict | undefined {
  const seen = new Set<PDFDict>();
  for (let dict: PDFDict | undefined = page; dict !== undefined && !seen.has(dict); dict = dict.lookupMaybe(PARENT, PDFDict)) {
    if (seen.size >= MAX_PARENT_STEPS) throw new RangeError("쪽 트리가 너무 깊음");
    seen.add(dict);
    const raw = dict.get(RESOURCES);
    if (raw !== undefined) return ctx.lookupMaybe(raw, PDFDict);
  }
  return undefined;
}

/** `Do` 가 가리키는 XObject 를 찾아 그림이면 세고 폼이면 그 안을 센다 */
function handleDo(sc: ScanContext, op: ContentOp, resources: PDFDict | undefined, mode: number, depth: number): void {
  const operand = op.operands[0];
  if (operand?.kind !== "name") return;
  if (sc.inheritedUse !== undefined && resources === sc.inheritedUse.dict) sc.inheritedUse.used = true;
  const target = xobjectMap(sc.doc, resources)?.get(operand.value);
  const stream = sc.ctx.lookup(target);
  if (!(stream instanceof PDFStream)) return; // 없는 자원은 렌더러도 무시한다
  const subtype = stream.dict.lookup(SUBTYPE);
  if (subtype === IMAGE) {
    sc.stats.imageOps++;
    return;
  }
  if (subtype !== FORM) return;
  // 같은 폼을 보이는 모드와 보이지 않는 모드로 부르면 결과가 다르므로 모드 종류까지 키에 넣는다(순환 방지는 유지)
  const modeKind = INVISIBLE_MODES.has(mode) ? "i" : "v";
  const key = target instanceof PDFRef ? `${target.tag}/${modeKind}` : null;
  if (key !== null) {
    if (sc.visited.has(key)) return; // 이미 센 폼(순환 포함)은 다시 세지 않는다
    sc.visited.add(key);
  }
  if (depth >= MAX_FORM_DEPTH || sc.visited.size > MAX_FORM_VISITS_PER_PAGE) {
    sc.stats.unknown = true;
    return;
  }
  countFormVisit(sc.doc);
  const own = stream.dict.lookupMaybe(RESOURCES, PDFDict);
  // 쪽에서 바로 부른 폼은 결과를 문서 범위로 캐시한다(키는 formResult 참고)
  if (depth === 0 && key !== null) {
    mergeForm(sc, formResult(sc, key, stream, own, resources, mode));
    return;
  }
  try {
    walkContent(sc, decodeStream(sc, stream), own ?? resources, mode, depth + 1);
  } catch (e) {
    if (e instanceof BudgetExceeded) throw e; // 예산·마감 실패는 쪽 전체를 멈춘다(부모 결과가 캐시에 남지 않게)
    sc.stats.unknown = true;
  }
}

function countFormVisit(shared: ScanShared): void {
  checkDeadline(shared);
  if (++shared.formVisits > SCAN_DOC_FORM_VISIT_LIMIT) {
    shared.remaining = 0;
    throw new BudgetExceeded("폼 방문 수가 상한을 넘음");
  }
}

/**
 * 폼 하나를 분석한다. 결과는 (폼, 모드 종류, 그리고 폼이 실제로 조회한 리소스 사전)에만 달려 있으므로 문서 범위 캐시에 둔다.
 * - 자기 /Resources 가 있으면 쓰는 사전이 폼에 딸려 있으므로 키는 폼과 모드 종류뿐이다.
 * - 없으면 부른 쪽의 사전을 물려받는다. 분석 중 그 사전을 실제로 조회했으면(`Do`) 키에 사전 번호를 넣고,
 *   조회하지 않았으면 결과가 사전과 무관하므로 폼과 모드 종류만으로 캐시한다(검토 N12: 쪽마다 따로 만든
 *   /Resources 에서 같은 큰 폼을 불러도 한 번만 푼다). 같은 이름이 쪽마다 다른 폼을 가리키는 경우는 이름 조회가
 *   이미 쪽 리소스에서 끝나 다른 폼 참조가 되므로 키가 섞이지 않는다.
 * 안쪽 어디서든 예산·마감 때문에 불완전했던 결과는 캐시하지 않고(다음 호출 때 상태가 다르다) 쪽을 중단한다.
 * 순환은 자기 키를 방문 처리해 막는다.
 */
function formResult(
  sc: ScanContext, visitKey: string, stream: PDFStream, own: PDFDict | undefined, inherited: PDFDict | undefined, mode: number,
): FormResult {
  const freeKey = `${visitKey}/-`;
  const boundKey = own === undefined ? `${visitKey}/${resourceId(sc.doc, inherited)}` : freeKey;
  const cached = sc.doc.forms.get(freeKey) ?? sc.doc.forms.get(boundKey);
  if (cached) return cached;
  const stats: PageTextStats = { visibleTextOps: 0, invisibleTextOps: 0, imageOps: 0, unknown: false };
  const use: ResourceUse | undefined = own === undefined ? { dict: inherited, used: false } : undefined;
  const inner: ScanContext = { ...sc, stats, visited: new Set([visitKey]), inheritedUse: use };
  try {
    walkContent(inner, decodeStream(inner, stream), own ?? inherited, mode, 1);
  } catch (e) {
    stats.unknown = true;
    if (e instanceof BudgetExceeded) {
      mergeForm(sc, { stats, keys: inner.visited }); // 읽은 데까지는 쪽에 보탠다
      throw e;
    }
  }
  const result: FormResult = { stats, keys: inner.visited };
  sc.doc.forms.set(use?.used === true ? boundKey : freeKey, result);
  return result;
}

function mergeForm(sc: ScanContext, form: FormResult): void {
  sc.stats.visibleTextOps += form.stats.visibleTextOps;
  sc.stats.invisibleTextOps += form.stats.invisibleTextOps;
  sc.stats.imageOps += form.stats.imageOps;
  if (form.stats.unknown) sc.stats.unknown = true;
  for (const k of form.keys) sc.visited.add(k);
}

/** 연산자 하나를 센다: 쪽·문서 연산 상한과 주기적인 시계 확인 */
function countOp(sc: ScanContext): void {
  if (++sc.page.ops > SCAN_PAGE_OP_LIMIT) throw new BudgetExceeded("쪽의 연산자 수가 상한을 넘음");
  if (++sc.doc.ops > SCAN_DOC_OP_LIMIT) {
    sc.doc.remaining = 0;
    throw new BudgetExceeded("문서의 연산자 수가 상한을 넘음");
  }
  if (sc.doc.ops % SCAN_CLOCK_CHECK_OPS === 0) checkDeadline(sc.doc);
}

/**
 * 내용 명령을 읽으며 센다. 렌더 모드(Tr)는 그래픽 상태라 q/Q 로 저장·복원되고 BT 에서 초기화되지 않는다.
 * 폼은 부른 쪽의 렌더 모드를 이어받지만 폼 안의 변경은 밖으로 나오지 않는다.
 * 문법 오류는 호출한 쪽이 잡는다(읽은 데까지는 이미 세어 둔 값이 남는다).
 */
function walkContent(sc: ScanContext, bytes: Uint8Array, resources: PDFDict | undefined, startMode: number, depth: number): void {
  let mode = startMode;
  const saved: number[] = [];
  // 연산자 하나 안의 긴 작업(긴 토큰·인라인 그림 끝 찾기)에서도 마감을 본다
  for (const op of iterateContentOps(bytes, { checkpoint: () => checkDeadline(sc.doc) })) {
    countOp(sc);
    if (TEXT_SHOWING_OPS.has(op.op)) {
      if (INVISIBLE_MODES.has(mode)) sc.stats.invisibleTextOps++;
      else sc.stats.visibleTextOps++;
    } else if (op.op === "Tr") {
      const value = lastNumber(op);
      if (value !== null && Number.isInteger(value) && value >= 0 && value <= 7) mode = value;
    } else if (op.op === "q") saved.push(mode);
    else if (op.op === "Q") mode = saved.pop() ?? mode;
    else if (op.op === "BI") sc.stats.imageOps++;
    else if (op.op === "Do") handleDo(sc, op, resources, mode, depth);
  }
}

/**
 * 한 쪽의 글자 그리기·그림 명령 수. 폼 XObject 는 깊이 3 까지 따라간다(방문한 폼은 다시 세지 않음).
 * shared 를 넘기면 문서 전체의 예산·마감·폼 캐시를 여러 쪽이 나눠 쓴다(summarizeScan).
 * 캐시 때문에 같은 폼을 부른 쪽끼리 폼 안 세부 개수가 쪽 방문 기록과 어긋날 수 있다(0 인지 아닌지는 정확).
 */
export function countPageText(doc: OpenedDocument, pageIndex: number, shared?: ScanShared): PageTextStats {
  const pdf = pdfOf(doc);
  if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pdf.getPageCount()) {
    throw new RangeError(`쪽 번호가 범위 밖입니다: ${pageIndex}`);
  }
  const node = pdf.getPage(pageIndex).node;
  const stats: PageTextStats = { visibleTextOps: 0, invisibleTextOps: 0, imageOps: 0, unknown: false };
  const sc: ScanContext = {
    ctx: pdf.context,
    stats,
    visited: new Set(),
    page: { remaining: SCAN_PAGE_BYTE_BUDGET, ops: 0 },
    doc: shared ?? createScanShared(),
  };
  try {
    walkContent(sc, readPageContents(sc, node.Contents()), pageResources(sc.ctx, node), 0, 0);
  } catch {
    stats.unknown = true;
  }
  return stats;
}

/**
 * 앞쪽 SCAN_SAMPLE_LIMIT 쪽을 세어 요약한다. 판정(스캔 문서인지)은 화면이 비율로 정한다.
 * 보이는 글자를 이미 찾은 쪽은 상한에 걸려 끝까지 못 읽었어도 "글자 있음"이 확정이므로 unknown 으로 세지 않는다.
 * 문서 예산이 바닥났거나 시간 마감이 지나면 남은 쪽은 읽지 않고 unknown 으로 센다.
 */
export function summarizeScan(doc: OpenedDocument, options?: ScanOptions): ScanSummary {
  const total = doc.pages.length;
  const sampled = Math.min(total, SCAN_SAMPLE_LIMIT);
  const summary: ScanSummary = { sampled, noText: 0, invisibleOnly: 0, unknown: 0, total };
  const shared = createScanShared(options);
  for (let i = 0; i < sampled; i++) {
    if (shared.remaining <= 0 || shared.deadline.expired) {
      summary.unknown++;
      continue;
    }
    const s = countPageText(doc, i, shared);
    if (s.visibleTextOps > 0) continue;
    if (s.unknown) summary.unknown++;
    else if (s.invisibleTextOps === 0) summary.noText++;
    else summary.invisibleOnly++;
  }
  return summary;
}
