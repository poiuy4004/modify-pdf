// pdf-lib 로 문서를 여는 한 곳. 열기(open.ts)와 결과 만들기(build.ts)가 같은 옵션을 쓴다.
import { EncryptedPDFError, PDFDocument, ParseSpeeds } from "@cantoo/pdf-lib";
import { installDecryptedStringFix, readByFixedParser } from "./decrypted-strings.ts";
import { restoreDecryptedTrailer } from "./decrypted-trailer.ts";
import { EngineError } from "./errors.ts";

/**
 * password: 암호 문서면 문자열(빈 암호는 ""), 암호 없는 문서면 undefined.
 * - ignoreEncryption 은 쓰지 않는다(그렇게 열어 저장하면 내용이 깨진다 — 사전 검증 1A 요구 11).
 * - parseSpeed: 일 나누기를 끈다(기본값은 워커에서 열기를 10배 넘게 느리게 했다 — 1A-2 요구 10).
 * - updateMetadata: false — 만든 프로그램·수정 시각을 pdf-lib 가 바꾸지 않게 한다.
 * - 암호 문서: 푼 리터럴 문자열을 바로잡는 갈고리를 먼저 건다(decrypted-strings.ts). 걸지 못했거나 풀어 읽은 문서가 그 갈고리를
 *   거치지 않았으면 다시 쓴 파일이 깨지므로 읽지 않는다.
 *   읽은 뒤 교차 참조 스트림에서 잃은 트레일러 /Info·/ID 를 되살린다(decrypted-trailer.ts).
 */
export async function loadPdf(bytes: Uint8Array, password: string | undefined): Promise<PDFDocument> {
  if (!installDecryptedStringFix() && password !== undefined) {
    throw new EngineError("internal", "암호 문서의 문자열을 바로잡을 수 없어 읽지 않습니다");
  }
  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(bytes, {
      ...(password !== undefined ? { password } : {}),
      parseSpeed: ParseSpeeds.Fastest,
      updateMetadata: false,
      // 5단계 C D1: getForm 을 쓰지 않지만 어디서든 불리면 XFA 를 지우지 않게 하는 안전망. 이 옵션은 getForm 안에서만 읽힌다(설치본 PDFDocument.ts 384)
      preserveXFA: true,
    });
  } catch (e) {
    throw toEngineError(e);
  }
  if (pdf.context.isDecrypted && !readByFixedParser(pdf.context)) {
    throw new EngineError("internal", "암호 문서의 문자열을 바로잡는 갈고리가 걸리지 않아 읽지 않습니다");
  }
  restoreDecryptedTrailer(pdf, bytes);
  return pdf;
}

// 문구는 pdf-lib 2.11.1 core/crypto.js 의 CipherTransformFactory 가 던지는 것
function toEngineError(e: unknown): EngineError {
  const message = e instanceof Error ? e.message : String(e);
  if (message === "NEEDS PASSWORD") return new EngineError("password-required", "열기 암호가 필요합니다");
  if (message === "Password incorrect") return new EngineError("password-incorrect", "암호가 맞지 않습니다");
  if (
    e instanceof EncryptedPDFError ||
    /^(unknown encryption method|unsupported encryption algorithm|invalid key length)/.test(message)
  ) {
    return new EngineError("undecryptable", `암호를 풀 수 없는 문서입니다: ${message}`);
  }
  return new EngineError("damaged", `문서를 읽을 수 없습니다: ${message}`);
}
