// 문서 진단을 화면 안내 문구로 바꾼다(스펙 2.2·4.3). 순서: 보기 전용 → 스캔 → 서명 → 제한 → 크기.
// 50MB 초과는 파일을 읽기 전에 이미 물었으므로 여기서는 다시 알리지 않는다.
import type { Diagnosis, EngineErrorCode } from "../engine/protocol.ts";
import { MAX_COMFORT_PAGES } from "../core/limits.ts";

/**
 * 보기 전용의 이유: 엔진 오류 코드, 또는 엔진과 PDF.js 의 쪽 수·암호 여부가 달라 같은 문서로 볼 수 없을 때,
 * 또는 편집용으로 다시 쓴 정규화본을 화면에 열지 못했을 때(normalize-failed, 과제 2b — editable-source.ts)
 */
export type ViewOnlyReason = EngineErrorCode | "page-count-mismatch" | "encryption-mismatch" | "normalize-failed";

// 1단계 기능 기준으로 보기 전용 문서에서 되는 일과 안 되는 일(보기·확대·찾기·복사, 원본 그대로 내려받기는 된다)
const VIEW_ONLY_CAN_DO = "보기·찾기·복사와 원본 파일 내려받기는 할 수 있고, 내용은 고칠 수 없습니다.";

export interface Notice {
  id: string;
  level: "info" | "warn";
  text: string;
}

type Scan = NonNullable<Diagnosis["scan"]>;

const SCAN_UNKNOWN_TEXT =
  "일부 쪽은 내용이 복잡해 스캔 여부를 확인하지 못했습니다. 스캔한 쪽의 기존 글자는 고칠 수 없습니다.";

// 보기 전용의 이유. 어느 경우에도 사실인 문장만 쓴다(최종 검토 F1: 암호를 물은 적 없는 문서에 "암호는 맞지만"이 나왔다).
// PDF.js 는 이미 열었으므로 not-pdf 는 구조 문제로 묶는다. 암호를 물었는지는 엔진 코드로 가린다:
//  - undecryptable: 암호 사전은 읽었고 PDF.js 는 열었는데 엔진이 풀지 못함(빈 암호로 열린 문서도 여기).
//  - password-required·password-incorrect: PDF.js 가 받아들인 암호(또는 빈 암호)를 엔진이 받아들이지 않음.
//  - encryption-unverified: 암호 문서인지조차 확인하지 못함(파일 어딘가의 /Encrypt 글자 등). 물은 적이 없을 수 있다.
//  - content-undecodable: 암호 없다고 본 문서의 내용 스트림이 풀리지 않음. 암호를 숨긴 문서인지 손상인지 가리지 못한다.
//  - encryption-mismatch: 화면의 PDF.js 와 엔진이 암호 문서인지를 다르게 봄(R3-1). 어느 쪽이 맞는지는 가리지 않는다.
//  - structure-mismatch: PDF.js 와 엔진이 문서 구조를 다르게 읽음(같은 번호 객체·트레일러를 다르게 고름, 엔진이 못 읽은 객체 스트림 안쪽을 문서가 씀, 엔진이 못 읽은 객체가 링크·책갈피 등 보이지 않는 자리 밖에서 쓰임).
//  - normalize-failed: 엔진이 다시 쓴 정규화본을 만들지 못했거나, PDF.js 가 열지 못했거나, 쪽 수·크기·회전이 엔진과 다름.
/**
 * 보기 전용 사유의 까닭만 적은 문구(무엇을 막았는지는 말하지 않는다). 끼워 넣기 거절처럼 바탕 문서의 「편집을 막았습니다」가 맞지 않는
 * 문맥이 쓴다(과제 12 검토 Minor 2·3). 바탕 문서 안내(viewOnlyReason)와 같은 사실을 같은 말로 적는다
 */
export const VIEW_ONLY_CAUSE = {
  undecryptable: "편집 엔진이 이 문서의 암호를 풀지 못했습니다",
  "password-required": "편집 엔진이 이 문서의 암호를 받아들이지 않았습니다",
  "password-incorrect": "편집 엔진이 이 문서의 암호를 받아들이지 않았습니다",
  "encryption-unverified": "암호가 걸린 문서인지 확인하지 못했습니다",
  "content-undecodable": "편집 엔진이 문서 내용 일부를 풀지 못했습니다 — 암호가 걸렸거나 손상된 문서일 수 있습니다",
  cancelled: "편집 엔진에 문제가 생겼습니다",
  "source-unreadable": "편집 엔진에 문제가 생겼습니다",
  "source-missing": "편집 엔진에 문제가 생겼습니다",
  internal: "편집 엔진에 문제가 생겼습니다",
  "unsafe-unreadable": "편집 엔진에 문제가 생겼습니다",
  "unsafe-limit": "편집 엔진에 문제가 생겼습니다",
  "unsafe-remnant": "편집 엔진에 문제가 생겼습니다",
  "pdfa-unencryptable": "편집 엔진에 문제가 생겼습니다",
  "content-unwrappable": "편집 엔진에 문제가 생겼습니다",
  "object-unwritable": "편집 엔진에 문제가 생겼습니다",
  "font-unavailable": "편집 엔진에 문제가 생겼습니다",
  "line-edit-refused": "편집 엔진에 문제가 생겼습니다",
  "font-unknown": "편집 엔진에 문제가 생겼습니다",
  "font-limit": "편집 엔진에 문제가 생겼습니다",
  "image-edit-refused": "편집 엔진에 문제가 생겼습니다",
  "redact-blocked": "편집 엔진에 문제가 생겼습니다",
  "page-count-mismatch": "편집 엔진과 화면 표시가 문서의 쪽 수를 다르게 읽었습니다",
  "encryption-mismatch": "화면과 편집 엔진이 이 문서의 암호 여부를 다르게 읽었습니다",
  "structure-mismatch": "화면과 편집 엔진이 이 문서의 구조를 다르게 읽었습니다",
  "normalize-failed": "편집용으로 다시 읽은 결과를 화면에 표시하지 못했습니다",
  damaged: "편집 엔진이 문서 구조를 읽지 못했습니다",
  "not-pdf": "편집 엔진이 문서 구조를 읽지 못했습니다",
} as const satisfies Record<ViewOnlyReason, string>;

function viewOnlyReason(code: ViewOnlyReason): string {
  switch (code) {
    case "undecryptable":
      return "편집 엔진이 이 문서의 암호를 풀지 못했습니다";
    case "password-required":
    case "password-incorrect":
      return "편집 엔진이 이 문서의 암호를 받아들이지 않았습니다";
    case "encryption-unverified":
      return "암호가 걸린 문서인지 확인하지 못해 안전을 위해 편집을 막았습니다";
    case "content-undecodable":
      return "편집 엔진이 문서 내용 일부를 풀지 못해 안전을 위해 편집을 막았습니다 — 암호가 걸렸거나 손상된 문서일 수 있습니다";
    case "cancelled": // 열기는 취소되지 않는다(cancelBuild 는 build 만 멈춘다). 코드 목록을 다 받기 위한 자리
    case "source-unreadable": // 만들기·끼워 넣기의 실패이지 문서의 상태가 아니다. 열기에서는 나오지 않는다(client.ts reread)
    case "source-missing": // 놓은 원본을 가리킨 늦은 요청(과제 6 재검토 M-D). 열기에서는 나오지 않는다
    case "internal":
    case "unsafe-unreadable": // 아래 넷은 만들기의 실패다. 열기에서는 나오지 않는다(엔진 과제 7)
    case "unsafe-limit":
    case "unsafe-remnant":
    case "pdfa-unencryptable":
    case "content-unwrappable": // 이 둘은 개체 써넣기(저장·미리보기)의 실패다. 열기에서는 나오지 않는다(3단계 과제 5)
    case "object-unwritable":
    case "font-unavailable": // 텍스트 써넣기의 실패다(3단계 과제 7). 열기에서는 나오지 않는다
    case "line-edit-refused": // 글 편집 쓰기의 실패다(4단계 A 과제 9). 열기에서는 나오지 않는다
    case "font-unknown": // 아래 둘은 새 글자 글꼴 등록소의 실패다(4단계 C D5). 열기에서는 나오지 않는다
    case "font-limit":
    case "image-edit-refused": // 그림 편집 쓰기의 실패다(5단계 A). 열기에서는 나오지 않는다
    case "redact-blocked": // 가리기 쓰기의 실패다(5단계 B1). 열기에서는 나오지 않는다
      return "편집 엔진에 문제가 생겼습니다";
    case "page-count-mismatch":
      return "편집 엔진과 화면 표시가 문서의 쪽 수를 다르게 읽었습니다";
    case "encryption-mismatch":
      return "화면과 편집 엔진이 이 문서의 암호 여부를 다르게 읽었습니다 — 안전을 위해 편집을 막았습니다";
    case "structure-mismatch":
      return "화면과 편집 엔진이 이 문서의 구조를 다르게 읽었습니다 — 고쳐 저장하면 화면과 다른 파일이 될 수 있어 편집을 막았습니다";
    case "normalize-failed":
      return "편집용으로 다시 읽은 결과를 화면에 표시하지 못했습니다 — 안전을 위해 편집을 막았습니다";
    case "damaged":
    case "not-pdf":
      return "편집 엔진이 문서 구조를 읽지 못했습니다";
  }
}

function scanNotice(scan: Scan | null): Notice | null {
  if (scan === null) return { id: "scan-unknown", level: "info", text: SCAN_UNKNOWN_TEXT };
  const { sampled, noText, invisibleOnly, unknown, total } = scan;
  if (sampled <= 0) return null;
  const scanned = noText + invisibleOnly;
  if (scanned === sampled) {
    return {
      id: "scan-full",
      level: "info",
      text: "스캔한 문서로 보입니다. 글자 정보가 없어 기존 글자는 고칠 수 없습니다. 새로 넣기와 쪽 편집은 할 수 있습니다.",
    };
  }
  // 글자가 확인된 쪽이 하나도 없는데 판정하지 못한 쪽이 있다
  if (unknown > 0 && scanned + unknown === sampled) return { id: "scan-unknown", level: "info", text: SCAN_UNKNOWN_TEXT };
  if (scanned === 0) return null; // 글자 쪽이 있고 판정 못 한 쪽만 조금 있으면 알리지 않는다
  const basis = sampled < total ? ` (앞 ${sampled}쪽 기준)` : "";
  return {
    id: "scan-partial",
    level: "info",
    text: `${sampled}쪽 중 ${scanned}쪽은 스캔한 그림이라 그 쪽의 기존 글자는 고칠 수 없습니다.${basis}`,
  };
}

function signatureNotice(count: number | null): Notice | null {
  if (count === null) {
    return {
      id: "signature-unknown",
      level: "warn",
      text: "전자서명이 있는지 확인하지 못했습니다. 서명이 있는 문서라면 수정할 때 서명이 무효가 됩니다.",
    };
  }
  if (count <= 0) return null;
  return { id: "signature", level: "warn", text: "전자서명이 들어 있는 문서입니다. 수정하면 서명이 무효가 됩니다." };
}

/** 큰 그림 상한에 걸린 쪽을 엔진이 다 세지 못했을 때(2단계 스펙 5.5, F16) */
const LARGE_IMAGES_UNCHECKED: Notice = {
  id: "large-images-unchecked",
  level: "info",
  text: "아주 큰 그림이 있으면 화면에서 그 자리가 비어 보일 수 있습니다(이 문서는 확인하지 못했습니다).",
};

/**
 * @param pageCount 문서의 쪽 수. 크기 안내에 숫자를 넣고, 진단이 없는 보기 전용 문서의 100쪽 초과를 판정하는 데 쓴다.
 * @param opts.largeImagesUnchecked 엔진이 연 바탕 문서인데 큰 그림 쪽을 세지 못했다(largeImagePages null). 엔진이 열지
 *   못한 보기 전용 문서는 알 수 없으므로 거짓으로 넘긴다(안내하지 않는다 — 한계로 문서에 적는다)
 */
export function noticesFor(
  d: Diagnosis | null,
  viewOnly: ViewOnlyReason | null,
  pageCount?: number,
  opts: { largeImagesUnchecked?: boolean } = {},
): Notice[] {
  const out: (Notice | null)[] = [];
  if (viewOnly !== null) {
    out.push({ id: "view-only", level: "warn", text: `이 문서는 보기 전용입니다. (${viewOnlyReason(viewOnly)}) ${VIEW_ONLY_CAN_DO}` });
  }
  if (d !== null) {
    out.push(scanNotice(d.scan), signatureNotice(d.signatureCount));
    if (d.restricted) out.push({ id: "restricted", level: "info", text: "작성자가 편집을 제한한 문서입니다." });
  }
  const pages = pageCount ?? d?.scan?.total;
  const oversize = d !== null ? d.oversize.pages : pages !== undefined && pages > MAX_COMFORT_PAGES;
  if (oversize) {
    const count = pages !== undefined ? `(${pages}쪽)` : "";
    out.push({ id: "oversize-pages", level: "info", text: `${MAX_COMFORT_PAGES}쪽을 넘는 문서입니다${count}. 느려질 수 있습니다.` });
  }
  if (opts.largeImagesUnchecked === true) out.push(LARGE_IMAGES_UNCHECKED);
  return out.filter((n): n is Notice => n !== null);
}
