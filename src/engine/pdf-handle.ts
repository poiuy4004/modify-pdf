// OpenedDocument 의 `pdf`(unknown)를 pdf-lib 문서로 좁히는 한 곳. 엔진 안에서 같은 번들의 pdf-lib 를 쓰는 한 항상 맞다.
// postMessage 로 복제된 객체나 다른 사본의 pdf-lib 가 섞이면 TypeError 로 바로 드러낸다(조용히 0 으로 세지 않는다).
import { PDFDocument } from "@cantoo/pdf-lib";
import type { OpenedDocument } from "./open.ts";

export function pdfOf(doc: OpenedDocument): PDFDocument {
  if (!(doc.pdf instanceof PDFDocument)) throw new TypeError("엔진이 연 문서가 아닙니다");
  return doc.pdf;
}
