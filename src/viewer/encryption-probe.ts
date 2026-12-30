// 화면의 PDF.js 가 이 문서를 암호 문서로 읽었는가(암호 판정 맞대기 R3-1, 사전 검증 결정 P6 = pdfjs-metadata).
// 근거(설치본 pdfjs-dist 6.5.438): build/pdf.worker.mjs 의 documentInfo 가 `EncryptFilterName: xref.encrypt?.filterName ?? null`,
// 권한은 트레일러 /Encrypt 가 사전이고 /P 가 숫자일 때만 Set — 타입 types/src/display/api.d.ts 의
// `getPermissions(): Promise<Set<number> | null>`, `getMetadata(): Promise<{ info: object; metadata: Metadata }>`.
// 권한 플래그가 하나도 없는 암호 문서는 빈 Set 이므로 `.size` 가 아니라 `!== null` 로 본다(결정 P6).
import type { PDFDocumentProxy } from "pdfjs-dist";

/** 두 질문을 함께 보낸다(왕복 한 번 분량). 어느 하나라도 실패하면 판정하지 못한 것이므로 참(막는 쪽)으로 본다 */
export async function pdfjsSeesEncryption(pdf: PDFDocumentProxy): Promise<boolean> {
  try {
    const [metadata, permissions] = await Promise.all([pdf.getMetadata(), pdf.getPermissions()]);
    const filter = (metadata.info as { EncryptFilterName?: unknown }).EncryptFilterName;
    return filter !== null && filter !== undefined ? true : permissions !== null;
  } catch {
    return true;
  }
}
