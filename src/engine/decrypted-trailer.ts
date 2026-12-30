// 교차 참조 스트림 꼴 암호 문서의 트레일러 /Info·/ID 되살리기(엔진 고침 5 — @cantoo/pdf-lib 2.11.1 결함 우회).
//
// 결함(설치본 소스로 확인 — core/parser/PDFObjectParser.js parseDictOrStream, PDFParser.js parseIndirectObject,
// PDFXRefStreamParser.js parseIntoContext): 푸는 읽기는 간접 객체의 스트림을 모두 "푼다". 교차 참조 스트림은 규격상 암호화하지
// 않으므로 그 내용이 엉뚱한 바이트가 되어 항목 읽기가 실패하고, 객체는 PDFInvalidObject 가 되며 트레일러 정보(그 사전의 /Info·/ID·
// /Encrypt)가 context.trailerInfo 에 실리지 않는다(/Root 는 pdf-lib 가 카탈로그를 찾아 되살린다). 그대로 다시 쓰면 정규화본·저장본에서
// 문서 정보(제목·만든이 등)가 빠진다 — 화면(PDF.js)은 원본에서 그것을 읽는다.
// 교차 참조 스트림이 압축되지 않았으면 그 풀기가 성공해 트레일러가 채워지는데, 사전 속 /ID 문자열까지 "풀린" 엉뚱한 값이다
// (엔진 마무리 — fix5 검토 Minor 7, 재현으로 확인: AES 는 빈 문자열, RC4 는 다른 바이트).
// 우회: 다 읽은 뒤 /Info 가 비었으면 화면이 쓰는 트레일러(xref-resolve.ts — 풀지 않고 교차 참조를 따라 읽는다)의 값으로 채운다
// (pdf-lib 가 읽은 같은 번호의 사전이 있을 때만). /ID 는 암호 문서에서 풀면 안 되는 값이므로 늘 그 트레일러 값으로 덮는다.
import { PDFArray, PDFDict, PDFName, PDFRef } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { resolveXref } from "./xref-resolve.ts";

export function restoreDecryptedTrailer(pdf: PDFDocument, bytes: Uint8Array): void {
  const t = pdf.context.trailerInfo;
  if (!pdf.context.isDecrypted) return;
  const xref = resolveXref(bytes);
  if (xref === null) return;
  const info = xref.trailer.get(PDFName.of("Info"));
  if (t.Info === undefined && info instanceof PDFRef && pdf.context.lookup(info) instanceof PDFDict) t.Info = info;
  const id = xref.trailer.get(PDFName.of("ID"));
  if (id instanceof PDFArray) t.ID = id;
}
