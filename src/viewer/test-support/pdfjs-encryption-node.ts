// 시험 전용(Node): pdfjs-dist 의 legacy 빌드로 문서를 열어 pdfjsSeesEncryption 판정을 얻고 닫는다.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { pdfjsSeesEncryption } from "../encryption-probe.ts";

/** 열지 못하면(암호 틀림 등) 그 오류를 그대로 던진다 */
export async function seenByPdfjs(bytes: Uint8Array, password?: string): Promise<boolean> {
  const task = getDocument({ data: bytes.slice(), verbosity: 0, ...(password !== undefined ? { password } : {}) });
  try {
    const pdf = await task.promise;
    // legacy 빌드의 문서 객체는 본 빌드와 같은 클래스 모양이다(타입 선언 파일만 따로 있다)
    return await pdfjsSeesEncryption(pdf as unknown as PDFDocumentProxy);
  } finally {
    await task.destroy();
  }
}
