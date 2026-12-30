// 열기 암호 + PDF/A 표시(addenda 과제 7, Ruling I2): pdf-lib 의 encrypt() 는 카탈로그 XMP 가 PDF/A 를 밝히면
// 「Cannot encrypt a PDF/A document」로 던진다. 암호를 조용히 버리지 않도록 XMP 에서 PDF/A 식별(pdfaid)을 빼고 암호를 건 뒤 알린다
// (암호 걸린 PDF/A 는 애초에 규격에 맞지 않는다). 뺄 수 없으면 구분되는 오류(pdfa-unencryptable)로 저장 실패.
// pdf-lib 설치본(2.11.1)의 판정(그대로 따라 한다): api/PDFDocument.ts encrypt → readCatalogPDFAConformance(api/pdfa/catalogMetadata.ts:
// 카탈로그 /Metadata 가 PDFRawStream 이면 decodePDFRawStream 으로 풀어 UTF-8 로(fatal 아님) 읽음, 아니면 판정 없음) → parsePDFAConformanceFromXmp
// (api/pdfa/xmp.ts: pdfaid:part 1~3 과 pdfaid:conformance B·U 가 요소꼴이나 속성꼴로 둘 다 있으면 PDF/A, 1U 는 아님).
// 편집 저장(고침 1, Minor 13): 쪽을 지우거나 끼워 넣거나 돌린 뒤에는 PDF/A 적합성을 보장할 수 없으므로 암호와 무관하게 같은 방법으로 뺀다
// (build.ts — 고치지 않은 저장·정규화본은 그대로). 그때는 뺄 수 없어도 실패로 두지 않는다(암호를 걸 때만 실패 — 아래 함수의 strict).
// 그래서 새 XMP 에서 pdfaid 의 part·conformance·amd·rev 를 요소꼴·속성꼴 모두 지우고, 같은 함수로 다시 판정해 거짓임을 확인한다.
// pdf-lib 판정은 1B·2B·2U·3B·3U 만 PDF/A 로 보므로(1A·2A·3A, PDF/A-4 의 E·F·수준 없음, 1U 는 놓친다 — 엔진 재검토 r4 Minor 10),
// 빼는 조건과 다시 확인에 "pdfaid:part 가 요소꼴이나 속성꼴로 있음"(hasPdfa)을 더한다. 빼고 나서
// pdfaid:part 만 남으면(지우지 못한 꼴) 바꾸지 않고 거짓 — 암호를 걸 때도 실패로 두지 않는다(pdf-lib encrypt 는 그 꼴을 막지 않는다).
// UTF-8 이 아닌 XMP(최종 검토 m1)는 바이트 하나 = 글자 하나로 읽어 같은 방법으로 빼고 같은 방식으로 되돌려 쓴다(catalogXmp).
import { PDFRawStream, PDFRef, decodePDFRawStream, parsePDFAConformanceFromXmp } from "@cantoo/pdf-lib";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { EngineError } from "./errors.ts";
import { N } from "./pdf-name.ts";
import { byteChars } from "./byte-chars.ts";

const ELEMENT = /<pdfaid:(part|conformance|amd|rev)\b[^>]*?(?:\/>|>[\s\S]*?<\/pdfaid:\1\s*>)/g;
const ATTRIBUTE = /\bpdfaid:(part|conformance|amd|rev)\s*=\s*(["'])[\s\S]*?\2/g;
const PART = /<pdfaid:part\b|\bpdfaid:part\s*=/;

const unencryptable = (): EngineError => new EngineError("pdfa-unencryptable", "PDF/A 표시를 빼지 못해 암호를 걸 수 없습니다");

/** PDF/A 식별이 있는가: pdf-lib 판정이 PDF/A 이거나, 부·수준과 무관하게 pdfaid:part 가 있다 */
const hasPdfa = (xml: string): boolean => parsePDFAConformanceFromXmp(xml) !== undefined || PART.test(xml);

/** 고쳐 쓸 XMP 글과 그 글을 원래 인코딩의 바이트로 되돌리는 방법 */
interface XmpText {
  text: string;
  encode(text: string): Uint8Array;
}

const charBytes = (text: string): Uint8Array => Uint8Array.from(text, (ch) => ch.charCodeAt(0));

/**
 * 카탈로그 XMP 를 pdf-lib 와 같은 곳에서 읽는다(없거나 풀지 못하면 undefined). UTF-8 로 엄격히(fatal) 읽히면 그 글을, 아니면
 * (latin1 é 처럼 규격상 잘못된 꼴 — 최종 검토 m1) 바이트 하나를 글자 하나로 읽는다. pdfaid 의 요소·속성 이름과 값은 ASCII 라
 * ASCII 호환 인코딩이면 같은 정규식이 맞고, 되돌려 쓸 때 pdfaid 밖의 바이트는 하나도 바뀌지 않는다(UTF-8 로 읽어 고쳐 쓰면 U+FFFD 로 깨진다).
 * UTF-16 XMP 는 이 방법으로 pdfaid 가 보이지 않는다 — pdf-lib 도 PDF/A 로 보지 않으므로 그대로 둔다(문서화된 한계)
 */
function catalogXmp(pdf: PDFDocument): XmpText | undefined {
  let bytes: Uint8Array;
  try {
    const meta = pdf.catalog.lookup(N("Metadata"));
    if (!(meta instanceof PDFRawStream)) return undefined;
    bytes = decodePDFRawStream(meta).decode();
  } catch {
    return undefined;
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encode: (t) => new TextEncoder().encode(t) };
  } catch {
    return { text: byteChars(bytes), encode: charBytes };
  }
}

/** 카탈로그 XMP 가 PDF/A 식별을 밝히는가(빼지 못하는 꼴이어도 — 5단계 B3 과제 10: 문서 정보 지우기가 XMP 를 통째로 빼기 전에 판정한다, N6) */
export function catalogClaimsPdfa(pdf: PDFDocument): boolean {
  const xmp = catalogXmp(pdf);
  return xmp !== undefined && hasPdfa(xmp.text);
}

/**
 * XMP 가 PDF/A 를 밝히면 식별을 뺀 새 메타데이터 스트림으로 바꾸고 참. 빼고도 PDF/A 로 판정되면(pdf-lib 가 새 바이트를 읽는 방법 —
 * UTF-8, 깨진 바이트는 무시 — 으로 다시 본다) strict(암호를 걸기 전 — 기본)는 EngineError("pdfa-unencryptable"), 아니면(편집 저장)
 * 아무것도 바꾸지 않고 거짓
 */
export function stripPdfaIdentification(pdf: PDFDocument, strict = true): boolean {
  const xmp = catalogXmp(pdf);
  if (xmp === undefined || !hasPdfa(xmp.text)) return false;
  const stripped = xmp.text.replace(ELEMENT, "").replace(ATTRIBUTE, "");
  const bytes = xmp.encode(stripped);
  if (parsePDFAConformanceFromXmp(new TextDecoder("utf-8").decode(bytes)) !== undefined) {
    if (!strict) return false;
    throw unencryptable();
  }
  if (PART.test(stripped)) return false;
  const ctx = pdf.context;
  // 버리기가 끝난 뒤라 옛 스트림을 새 객체로 남기지 않는다 — 같은 ref 자리에 바꿔 넣는다(옛 식별이 파일에 남지 않게)
  const fresh = ctx.stream(bytes, { Type: "Metadata", Subtype: "XML" });
  const raw = pdf.catalog.get(N("Metadata"));
  if (raw instanceof PDFRef) ctx.assign(raw, fresh);
  else pdf.catalog.set(N("Metadata"), ctx.register(fresh));
  return true;
}
