// 문서 열기: PDF 인지 확인하고, 암호 정보를 읽고, pdf-lib 로 열어 쪽 정보를 만든다.
import { PDFArray, PDFName, PDFRawStream } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { PageGeometry } from "../core/coords.ts";
import { EngineError } from "./errors.ts";
import { readEncryptionInfo } from "./encryption.ts";
import { mentionsEncryptKey } from "./encrypt-key-scan.ts";
import type { EncryptionInfo } from "./encryption.ts";
import { pageGeometry } from "./page-geometry.ts";
import { decodePrefix } from "./stream-probe.ts";
import { assertNoMissingAfterInvalid, assertStreamLengths, loadCheckedPdf } from "./structure-check.ts";

export interface PageInfo extends PageGeometry {}

export interface OpenedDocument {
  /** 원본 바이트(바꾸지 않는다) */
  readonly original: Uint8Array;
  /** pdf-lib PDFDocument (엔진 밖에서는 쓰지 않는다) */
  readonly pdf: unknown;
  readonly pages: readonly PageInfo[];
  readonly encryption: EncryptionInfo | null;
  /** 사용자가 넣은 열기 암호(빈 암호로 열렸으면 null) */
  readonly openPassword: string | null;
  /** 문서가 쓰는데 편집 엔진이 읽지 못해 정규화본·저장본에서 null 로 바뀌는 객체 수 — 보이지 않는 자리(깨진 링크 주석·문서 정보 등)에서만 닿는 것(그 밖이면 열기가 structure-mismatch, invalid-visibility.ts) */
  readonly droppedObjects: number;
}

const HEADER_SEARCH_BYTES = 1024;
const PDF_HEADER = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"

function hasPdfHeader(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, HEADER_SEARCH_BYTES) - PDF_HEADER.length;
  for (let i = 0; i <= end; i++) {
    if (PDF_HEADER.every((b, k) => bytes[i + k] === b)) return true;
  }
  return false;
}

/** 쪽의 내용 스트림들(풀어 볼 수 있는 PDFRawStream 만) */
function contentStreams(pdf: PDFDocument, page: number): PDFRawStream[] {
  const contents = pdf.getPage(page).node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((ref) => pdf.context.lookup(ref)) : [contents];
  return streams.filter((s): s is PDFRawStream => s instanceof PDFRawStream);
}

/** 암호 없다고 본 문서에서 풀어 볼 내용 스트림 수(필터가 있는 것만 센다)와, 그것을 찾아볼 앞쪽 쪽 수 */
export const CONTENT_PROBE_STREAMS = 4;
export const CONTENT_PROBE_PAGES = 8;

/**
 * 암호 안전망의 둘째 겹(최종 수정 재검토 R2-1): 암호 사전을 못 찾았고 pdf-lib 도 암호 문서로 보지 않은 문서도, 앞쪽(최대
 * CONTENT_PROBE_PAGES 쪽)의 필터가 있는 내용 스트림 최대 CONTENT_PROBE_STREAMS 개를 앞부분만(decodePrefix) 풀어 본다.
 * 암호문은 압축 해제가 깨지므로(FlateDecode 머리 불량 등) 암호를 숨긴 문서가 평문 편집 가능으로 열리는 것을 막는다.
 * 손상됐지만 뷰어는 여는 문서도 여기서 보기 전용이 된다(받아들인 대가).
 * 한계: 필터 없는 내용 스트림만 있는 문서는 이 방법으로 가리지 못한다(암호문도 그대로 "풀린다").
 */
export function assertContentDecodes(pdf: PDFDocument): void {
  let probed = 0;
  const pages = Math.min(pdf.getPageCount(), CONTENT_PROBE_PAGES);
  for (let page = 0; page < pages && probed < CONTENT_PROBE_STREAMS; page++) {
    for (const s of contentStreams(pdf, page)) {
      if (probed >= CONTENT_PROBE_STREAMS) break;
      if (s.dict.get(PDFName.of("Filter")) === undefined) continue;
      probed++;
      try {
        decodePrefix(s);
      } catch (e) {
        throw new EngineError("content-undecodable", `${page + 1}쪽 내용 스트림을 풀 수 없습니다: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  }
}

/** 첫 쪽의 내용 스트림을 풀어 본다. 암호를 받아들였는데도 풀리지 않는 파일을 거른다(스펙 2.2) */
function assertFirstPageDecodes(pdf: PDFDocument): void {
  const streams = contentStreams(pdf, 0);
  try {
    // 끝까지 풀지 않고 앞쪽 일부만 푼다(압축 폭탄 방지 — stream-probe.ts)
    for (const s of streams) decodePrefix(s);
  } catch (e) {
    throw new EngineError("undecryptable", `암호는 맞지만 내용을 풀 수 없습니다: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * 암호 문서:
 * - 빈 암호로 열리면(편집 제한만 걸린 문서) 받은 암호와 상관없이 빈 암호로 열고 openPassword 는 null.
 *   권한 암호를 열기 암호로 다루면 결과 파일에 없던 열기 암호가 생긴다.
 * - 열기 암호가 필요한데 암호가 없거나 비었으면 빈 암호로 한 번 시도하고, 안 되면 password-required.
 * - 한계: 열기 암호 자리에 권한 암호를 넣어도 pdf-lib 는 받아들인다. 어느 암호로 열렸는지는 pdf-lib 내부에만 있고
 *   암호 검사를 직접 구현하지 않으므로 가려내지 못한다. openPassword 는 입력한 암호 그대로이고, 결과 파일은
 *   그 암호로 열린다(build.ts 가 'entered-password-applied' 로 알린다).
 *
 * 암호 상태가 불확실하면 열기를 멈춘다. 화면은 그때 "보기 전용" 으로 간다.
 * - 우리가 /Encrypt 사전을 읽었는데 pdf-lib 가 풀지 않은 채 열었다(undecryptable).
 * - 우리는 사전을 못 찾았는데 파일에 /Encrypt 키가 있거나(mentionsEncryptKey), pdf-lib 가 암호 문서로 알아봤다
 *   (encryption-unverified — 암호를 물은 적이 없을 수 있어 "암호는 맞지만"과 구별한다, 최종 검토 F1).
 * - 암호 없다고 본 문서의 앞쪽 내용 스트림이 풀리지 않는다(content-undecodable — 위 두 검사를 피하도록 꾸민 암호 문서도
 *   여기서 걸린다. assertContentDecodes).
 * 이대로 다시 쓰면 암호문 스트림이 평문 문서에 그대로 실려 결과가 깨진다.
 * 암호와 별개로, pdf-lib 가 읽은 문서가 화면(PDF.js)이 교차 참조로 읽는 문서와 다르면(같은 번호 객체·트레일러 미끼) 멈춘다
 * (structure-mismatch — loadCheckedPdf). 미끼 /Encrypt 사전으로 엉뚱한 키로 푸는 문서도 여기서 걸린다.
 * pdf-lib 가 읽지 못한 객체가 있는 문서에서 문서가 무효가 된 객체 스트림 안쪽을 쓰거나, 쪽에 보이는 것(내용·자원·주석 모양)이
 * 읽지 못한 객체면 같은 사유로 멈춘다(structure-check.ts assertNoMissingAfterInvalid). 보이지 않는 자리(깨진 링크 주석·문서 정보 등)만 읽지 못했으면
 * 막지 않고 droppedObjects 로 센다(다시 쓰기에서 null 이 된다). 닿는 스트림을 pdf-lib 가 /Length 와 다른 길이로 읽었어도 같은 사유로 멈춘다
 * (structure-check.ts assertStreamLengths).
 */
export async function openDocument(bytes: Uint8Array, password?: string): Promise<OpenedDocument> {
  if (!hasPdfHeader(bytes)) throw new EngineError("not-pdf", "PDF 파일이 아닙니다");

  const encryption = await readEncryptionInfo(bytes);
  if (encryption === null && mentionsEncryptKey(bytes)) {
    throw new EngineError("encryption-unverified", "암호 정보를 읽지 못했습니다(/Encrypt 가 있으나 사전을 찾지 못함)");
  }
  const usePassword = encryption?.hasOpenPassword === true && password ? password : "";
  // 화면과 다른 문서를 읽었으면(같은 번호 객체·트레일러 미끼) 여기서 structure-mismatch — structure-check.ts
  const pdf = await loadCheckedPdf(bytes, encryption ? usePassword : undefined);
  if (encryption !== null && !pdf.context.isDecrypted) {
    throw new EngineError("undecryptable", "암호 사전은 읽혔지만 문서를 풀어 열지 못했습니다");
  }
  if (encryption === null && pdf.isEncrypted) {
    throw new EngineError("encryption-unverified", "암호 문서인데 암호 정보를 읽지 못했습니다");
  }
  // 무효 객체가 있는 문서에서 객체 스트림 안쪽이 없거나 보이는 것이 무효면 structure-mismatch. 암호 판정 뒤에 — 위 사유가 먼저
  const droppedObjects = assertNoMissingAfterInvalid(pdf, bytes);
  // 닿는 스트림을 pdf-lib 가 /Length 와 다른 길이로 읽었으면(내용 안의 endstream 낱말 등) structure-mismatch — structure-check.ts
  assertStreamLengths(pdf);

  let pages: PageInfo[];
  try {
    pages = pdf.getPages().map((page) => pageGeometry(page.node));
  } catch (e) {
    throw new EngineError("damaged", `쪽 구조를 읽을 수 없습니다: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (pages.length === 0) throw new EngineError("damaged", "쪽이 없는 문서입니다");
  if (encryption !== null) assertFirstPageDecodes(pdf);
  else assertContentDecodes(pdf);

  return {
    original: bytes,
    pdf,
    pages,
    encryption,
    openPassword: encryption?.hasOpenPassword === true ? usePassword : null,
    droppedObjects,
  };
}
