// 전체 다시 쓰기의 읽기·쓰기 한 곳(과제 2b). 저장(build.ts buildDocument)과 화면용 정규화본(rewrite.ts normalizeDocument)이
// 이 두 함수와 그 사이의 같은 다시 짜기(build.ts rewritePipeline)를 함께 쓴다.
import type { PDFDocument } from "@cantoo/pdf-lib";
import { withStringEncryption } from "./encrypt-strings.ts";
import { EngineError } from "./errors.ts";
import { nullifyInvalidObjects, stripLinearized } from "./invalid-objects.ts";
import { loadPdf } from "./load.ts";
import type { OpenedDocument } from "./open.ts";

/**
 * 세션이 든 원본을 다시 쓰기용으로 원본 바이트에서 새로 읽는다(세션의 파싱본은 바꾸지 않는다).
 * 암호: 열 때(open.ts)와 같은 값 — 열기 암호 문서는 받아들인 암호, 편집 제한만 걸린 문서는 빈 암호, 암호 없는 문서는 undefined.
 * 읽은 뒤 읽지 못한 객체를 모두 null 로, 모든 간접 사전의 /Linearized 를 지운다 — 다시 쓴 파일에 날바이트·선형화 표시가
 * 실려 뷰어가 엉뚱한 것을 읽지 않게(invalid-objects.ts 머리 주석).
 */
export async function reopenForRewrite(doc: OpenedDocument): Promise<PDFDocument> {
  const pdf = await loadPdf(doc.original, doc.encryption ? (doc.openPassword ?? "") : undefined);
  if (doc.encryption !== null && !pdf.context.isDecrypted) {
    throw new EngineError("internal", "암호 문서를 다시 여는 데 실패했습니다");
  }
  nullifyInvalidObjects(pdf);
  stripLinearized(pdf);
  return pdf;
}

/**
 * 전체 다시 쓰기로 저장한다(증분 저장 없음). 엔진은 저장마다 원본에서 새로 연 문서를 쓴다(build.ts 머리 주석).
 * 암호를 건 문서면 pdf-lib 가 평문으로 두는 문자열도 암호화한다(encrypt-strings.ts — 객체마다 저장 시점 사본, 메모리 문서는 평문 그대로).
 */
export function saveRewrite(pdf: PDFDocument): Promise<Uint8Array> {
  return withStringEncryption(pdf.context, () =>
    pdf.save({
      rewrite: true, // 증분 저장(변경분 덧붙이기)을 끈다
      objectsPerTick: Infinity, // 일 나누기를 끈다
      updateFieldAppearances: false, // 양식 모양을 다시 만들지 않는다(없던 AcroForm 을 만들지도 않는다)
      addDefaultPage: false,
    }),
  );
}
