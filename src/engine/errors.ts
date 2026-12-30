// 엔진이 화면에 알리는 오류. 워커 경계를 넘을 때는 code·message 와, 있으면 line(거절된 줄)·fonts(등록소 열쇠)·image(거절된 그림 편집)만 건너간다(원문 예외 cause 는 넘지 않는다).
import type { SourceId } from "../core/doc-state.ts";
import type { LineRefusal } from "../core/line-info.ts";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import type { ImageRefusal } from "../core/image-draw-info.ts";
import type { RedactBlockReason } from "../core/redact-report.ts";

/** 거절된 글 편집이 가리키는 줄(D23): 쪽 고유 번호·줄 번호·까닭 코드만(파일 내용이 없다) */
export interface LineFault { readonly page: string; readonly line: number; readonly reason: LineRefusal }

/** 거절된 그림 편집(5단계 A — 계획 D11): 그 쪽의 그리기 순번과 까닭 코드만(파일 내용이 없다) */
export interface ImageFault { readonly draw: number; readonly why: ImageRefusal }

/** 막힌 가리기 영역(5단계 B1 — 계획 D17): 쪽 고유 번호·영역 id·까닭 코드만(파일 내용이 없다) */
export interface RedactFault {
  readonly pages: readonly { readonly page: string; readonly areas: readonly { readonly id: number; readonly reason: RedactBlockReason }[] }[];
}

export type EngineErrorCode =
  | "not-pdf"
  | "damaged"
  | "password-required"
  | "password-incorrect"
  | "undecryptable"
  /** 암호 문서인지 확인하지 못했다(파일에 /Encrypt 키가 있는데 사전을 못 찾음 등). 안전을 위해 열기를 멈춘다 */
  | "encryption-unverified"
  /** 암호 없다고 본 문서의 앞쪽 내용 스트림이 풀리지 않는다(암호를 숨겼거나 손상). 다시 쓰면 깨진 파일이 되므로 멈춘다 */
  | "content-undecodable"
  /** 화면(PDF.js)과 엔진(pdf-lib)이 같은 파일에서 다른 문서를 읽는다(같은 번호 객체·트레일러가 여럿이고 고르는 정의가 다름).
   * 다시 쓰면 화면과 다른 파일이 되므로 멈춘다 — structure-check.ts */
  | "structure-mismatch"
  /** 화면이 만들기를 취소했다(cancelBuild — 워커를 끝냈다). 다시 시도하지 않는다 */
  | "cancelled"
  /** 화면이 쥔 원본 파일을 다시 읽지 못했다(파일을 옮기거나 바꿈 — reload 거절). 그 원본이 필요한 만들기·끼워 넣기만 끝내고
   * 기억은 남겨 다음 요청 때 다시 읽는다. 열기에서는 나오지 않는다(보기 전용 사유가 아니다) — reload.ts */
  | "source-unreadable"
  /** 요청(만들기·정규화·미리보기)이 워커 세션에 없는 원본을 가리킨다 — 화면이 그 원본을 이미 놓은 뒤 늦게 도착하거나 다시 보낸 요청이
   * 흔하다(과제 6 재검토 M-D). 그 요청의 상태가 이미 지나갔으므로 화면은 조용히 버려도 된다. 열기에서는 나오지 않는다 */
  | "source-missing"
  /** 저장(다시 쓰기)에서 지운 쪽의 내용을 확실히 뺄 수 없어 멈췄다 — 지운 쪽과 나눠 쓰는 내용 스트림을 읽지 못함(과제 7, build-sweep.ts unsafeResult) */
  | "unsafe-unreadable"
  /** 같은 이유로 멈췄다 — 문서가 커서 확인의 한도(객체 수·풀어 읽는 양·시간)를 넘음 */
  | "unsafe-limit"
  /** 같은 이유로 멈췄다 — 지운 쪽의 내용이 정리하지 못한 다른 길로 아직 닿음 */
  | "unsafe-remnant"
  /** 열기 암호를 다시 걸어야 하는데 PDF/A 표시(XMP pdfaid)를 빼지 못해 pdf-lib 가 암호를 거절함(build-pdfa.ts) */
  | "pdfa-unencryptable"
  /** 쪽 내용을 읽지 못해(감쌀 수 없어) 넣은 개체를 그 쪽에 쓸 수 없다(3단계 계획 설계 결정 12 — 조용히 빼면 화면과 저장이 갈린다) */
  | "content-unwrappable"
  /** 넣은 개체 가운데 파일에 쓰지 못한 것이 있다(그림 바이트를 받지 못함·자산 없음 등 — 설계 결정 12) */
  | "object-unwritable"
  /** 텍스트를 쓸 글꼴(고른 글꼴 또는 대체 글꼴 sans-400)이 요청에 실려 오지 않았거나 풀지 못했다(3단계 과제 7 — 화면은 글꼴을 다 받은 뒤에만
   * 텍스트를 상태에 넣으므로(설계 결정 17) 정상 흐름에서는 나오지 않는다) */
  | "font-unavailable"
  /** 글 편집을 저장·미리보기에서 다시 계산했더니 받아들일 수 없다(줄이 달라졌거나 갈래가 다르다 — 스펙 4, 계획 D23). 오류 응답의 line 이 그 줄을 가리킨다 */
  | "line-edit-refused"
  /** 요청이 가리키는 새 글자 글꼴 열쇠가 엔진 등록소에 없다(워커가 다시 떴거나 잊었다 — 4단계 C D5). 오류 응답의 fonts 가 그 요청의
   * 모르는 열쇠 모두다. 화면의 엔진 클라이언트가 그 열쇠들을 묶음 등록 한 번으로 넣고 같은 요청을 한 번 다시 보낸다(app/glyph-font-registry-client.ts) */
  | "font-unknown"
  /** 지금 요청이 가리키는 글꼴만으로 등록소 상한(열쇠 수·바이트 합 — glyph-font-limits.ts)을 넘는다. 화면 문구 "넣은 글꼴이 너무 많아 처리하지 못했습니다" */
  | "font-limit"
  /** 그림 편집을 저장·미리보기에서 다시 계획했더니 받아들일 수 없다(지문이 다르거나 능력 밖·글 패치와 겹침 — 5단계 A 계획 D2·D11). 오류의 image 가 그 그리기를 가리킨다 */
  | "image-edit-refused"
  /** 적용된 가리기 영역을 저장·미리보기에서 다시 계산했더니 다 지울 수 없다(적용 뒤 편집으로 생김 — 5단계 B1 계획 D17). 오류의 redact 가 쪽·영역·까닭을 가리킨다 */
  | "redact-blocked"
  | "internal";

/** 열린 문서 없이 문서 요청을 받았을 때(워커 session.ts·화면 client.ts 가 같은 글 — 최종 검토 A.m10) */
export const NO_DOCUMENT = "열린 문서가 없습니다";

/** 요청 모양이 깨졌을 때(과제 17 수정 3회차 — 재검토 Minor 6). session.ts 가 다시 내보낸다(4단계 A 과제 9 에서 옮김 — line-requests.ts 와 값 순환을 피한다) */
export const MALFORMED_REQUEST_TEXT = "요청 모양이 올바르지 않습니다";

export class EngineError extends Error {
  readonly code: EngineErrorCode;
  /** source-unreadable: 다시 읽지 못한 원본 번호(SourceId). 그 밖의 오류에는 없다(워커 경계를 넘는 오류에는 싣지 않는다 — 이 오류는 화면 쪽에서만 생긴다) */
  readonly sourceId?: SourceId;
  /** line-edit-refused: 거절된 줄. 워커 경계를 넘는다(오류 응답의 error.line — 계획 D23) */
  readonly line?: LineFault;
  /** font-unknown: 모르는 글꼴 열쇠 모두, font-limit: 상한을 넘게 한 열쇠들. 워커 경계를 넘는다(오류 응답의 error.fonts — 과제 5 수정 1, I1) */
  readonly fonts?: readonly GlyphFontKey[];
  /** font-unknown: 그 요청이 가리킨 열쇠 중 이미 등록된 것들 — 화면이 다시 등록하는 동안 함께 고정해 LRU 가 잊지 않게 한다(과제 5 재검토 N2). 워커 경계를 넘는다 */
  readonly held?: readonly GlyphFontKey[];
  /** image-edit-refused: 거절된 그림 편집의 그리기 순번과 까닭. 워커 경계를 넘는다(오류 응답의 error.image — 5단계 A) */
  readonly image?: ImageFault;
  /** redact-blocked: 막힌 영역들. 워커 경계를 넘는다(오류 응답의 error.redact — 5단계 B1) */
  readonly redact?: RedactFault;

  /** cause: 원문 예외(워커 안 진단용 — 워커 경계를 넘지 않는다. 세션이 오류 보고 훅으로만 보낸다) */
  constructor(code: EngineErrorCode, message: string, detail?: { sourceId?: SourceId; line?: LineFault; fonts?: readonly GlyphFontKey[]; held?: readonly GlyphFontKey[]; image?: ImageFault; redact?: RedactFault }, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "EngineError";
    this.code = code;
    if (detail?.sourceId !== undefined) this.sourceId = detail.sourceId;
    if (detail?.line !== undefined) this.line = detail.line;
    if (detail?.fonts !== undefined) this.fonts = detail.fonts;
    if (detail?.held !== undefined) this.held = detail.held;
    if (detail?.image !== undefined) this.image = detail.image;
    if (detail?.redact !== undefined) this.redact = detail.redact;
  }
}

export function isEngineError(value: unknown): value is EngineError {
  return value instanceof EngineError;
}

/** 다시 읽으면 되는 끊김(문서를 바꿨거나 원본이 다시 열리는 중 — cancelled·source-missing). 줄 정보·그림 목록 캐시가 failed 로 남기지 않는다 */
export function isInterruption(value: unknown): boolean {
  return isEngineError(value) && (value.code === "cancelled" || value.code === "source-missing");
}
