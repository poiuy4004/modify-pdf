// 끼워 넣기(과제 12)의 화면 문구: 넣는 중 줄·진행 단계, 넣지 않은 파일의 이유, 넣은 뒤 경고, 큰 파일 확인, 파일 놓기 안내.
// 파일 이름은 보이지 않는 글자를 빼고 긴 이름은 가운데를 줄인 꼴(display-name.ts)로 넣는다. 이름 뒤에는 조사를 붙이지 않는다
// (받침을 알 수 없다 — 1단계 rejectionText 와 같은 규칙. 「보고서.pdf 는」처럼 띄운다).
import { displayFileName } from "../core/display-name.ts";
import { formatBytes } from "../core/format-bytes.ts";
import { MAX_COMFORT_BYTES } from "../core/limits.ts";
import type { InsertState } from "./app-store.ts";
import { VIEW_ONLY_CAUSE, type ViewOnlyReason } from "./diagnosis-messages.ts";
import { failureText } from "./failure-text.ts";

const shown = (name: string) => displayFileName(name) || name;

/** 넣는 중 줄의 문구. 여러 파일이면 (n/N) 을 붙인다 */
export function insertingText(name: string, index: number, total: number, phase: InsertState["phase"]): string {
  if (phase === "confirm-large") return "큰 파일 확인을 기다리는 중";
  const what = phase === "reading" ? "읽는 중" : phase === "password" ? "암호를 기다리는 중" : "넣는 중";
  const count = total > 1 ? ` (${index}/${total})` : "";
  return `${shown(name)} ${what}${count}`;
}

/** 한 파일 안의 단계 이름(진행률 바의 단계 표시). step 은 1~3 */
export function insertStepLabel(step: number): string {
  const names = ["파일 읽기", "열기·확인", "화면용 준비"] as const;
  const at = Math.min(Math.max(Math.trunc(step), 1), names.length);
  return `${at}/${names.length} 단계: ${names[at - 1]}`;
}

/**
 * 넣지 않은 이유. 보기 전용으로만 열리는 사유(엔진 오류·쪽 수·암호 판정·정규화본)와 1단계 검사의 사유, 그리고 끼워 넣기에만 있는 것:
 * password-skipped(암호 창에서 취소), open-failed(PDF.js 가 열지 못함), insert-failed(쪽을 상태에 넣지 못함 — 쪽 0개 등)
 */
export type InsertRefusal = ViewOnlyReason | "not-pdf" | "empty" | "password-skipped" | "read-failed" | "open-failed" | "insert-failed";

/** 1단계 오류 문구(failure-text.ts)에서 끝의 마침표를 뗀 것 */
const plain = (text: string) => text.replace(/\.$/u, "");

export function insertRefusalReason(reason: InsertRefusal): string {
  switch (reason) {
    case "not-pdf":
    case "empty":
    case "read-failed":
      return plain(failureText(reason));
    case "open-failed":
      return plain(failureText("damaged"));
    case "password-skipped":
      return "암호를 입력하지 않았습니다";
    case "insert-failed":
      return "이 파일의 쪽을 넣지 못했습니다";
    default:
      // 까닭만 적은 표를 그대로 쓴다 — 바탕 문서용 「편집을 막았습니다」는 끼워 넣기 문맥에 맞지 않는다(과제 12 검토 Minor 2·3)
      return VIEW_ONLY_CAUSE[reason];
  }
}

/** 여러 파일을 넣고 끝난 알림(과제 12 검토 Minor 5). at 은 첫 새 쪽의 자리(0부터) */
export function insertLandedText(fileCount: number, pageCount: number, at: number): string {
  return `파일 ${fileCount}개의 쪽 ${pageCount.toLocaleString("ko-KR")}개를 ${(at + 1).toLocaleString("ko-KR")}번째 자리부터 넣었습니다`;
}

/** 넣기 보고(InsertReport)의 실패 한 줄. 이름이 없으면(폴더만 놓음) 이유만 */
export function insertFailureLine(name: string, reasonText: string): string {
  return name === "" ? reasonText : `${shown(name)} 는 넣지 않았습니다: ${reasonText}`;
}

/** 넣는 중 진행률(0~1): 파일 n/N 의 단계 s/3 를 전체 기준으로 환산한다(단계마다 되감지 않는다) */
export function insertProgress(index: number, total: number, step: number, steps: number): number {
  if (total <= 0 || steps <= 0) return 0;
  return Math.min(Math.max(((index - 1) * steps + step - 1) / (total * steps), 0), 1);
}

/** 바꿔 열기를 시작해 넣기를 멈췄을 때의 안내(과제 15 검토 A-1). landed: 그 넣기에서 이미 들어간 파일 수 */
export function insertStoppedText(landed: number): string {
  const head = "다른 파일을 열기 시작해 끼워 넣기를 멈췄습니다.";
  if (landed <= 0) return `${head} 넣던 파일은 들어가지 않았습니다.`;
  return `${head} 먼저 넣은 파일 ${landed.toLocaleString("ko-KR")}개는 들어가 있고, 나머지는 넣지 않았습니다.`;
}

/** 보기 전용 문서에 다른 PDF 를 넣으려 할 때(스펙 4.2) */
export const VIEW_ONLY_INSERT_REASON = "보기 전용 문서에는 다른 PDF 를 끼워 넣을 수 없습니다";

/** 썸네일 패널 위로 파일을 끌고 왔을 때의 안내(스펙 4.1) */
export const INSERT_DROP_TEXT = "여기에 놓으면 끼워 넣기";
/** 문서가 열린 채 패널 밖으로 끌고 왔을 때(1단계 「지금 문서를 닫고 새 파일을 엽니다」를 바꾼다) */
export const REPLACE_DROP_TEXT = "여기에 놓으면 이 파일로 바꿔 열기";
/** 끼워 넣는 중에 패널로 끌고 왔을 때 */
export const INSERT_BUSY_DROP_TEXT = "끼워 넣는 중이라 지금은 놓을 수 없습니다";
/** 패널에 폴더만 놓았을 때(1단계 폴더 안내의 끼워 넣기 꼴) */
export const FOLDER_INSERT_TEXT = "폴더는 끼워 넣을 수 없습니다. PDF 파일을 놓아 주세요.";

/** 넣은 문서에 걸려 있던 암호·제한은 결과에 걸리지 않는다(스펙 5.3, 과제 7 의 inserted-encryption-dropped 와 같은 문장) */
export function insertEncryptionWarning(name: string): string {
  return `끼워 넣은 ${shown(name)} 의 암호는 결과 파일에 걸리지 않습니다`;
}

/** 엔진이 읽지 못해 저장 때 빠지는 객체(OpenResult.droppedObjects — 바탕 문서 안내 dropped-objects.ts 의 끼워 넣기 꼴) */
export function insertDroppedWarning(name: string, count: number): string {
  return `끼워 넣은 ${shown(name)} 에서 읽지 못한 부분 ${count.toLocaleString("ko-KR")}개(링크·주석 등)는 저장할 때 빠집니다`;
}

/** 큰 그림 상한에 걸린 쪽이 있다(그 쪽 위에는 LargeImageNote 가 따로 뜬다) */
export function insertLargeImagesWarning(name: string, pages: number): string {
  return `끼워 넣은 ${shown(name)} 의 쪽 ${pages.toLocaleString("ko-KR")}개에 아주 큰 그림이 있어 화면에서 그 자리가 비어 보일 수 있습니다`;
}

/** 큰 그림 쪽을 엔진이 다 세지 못했다(largeImagePages null — 바탕 문서의 large-images-unchecked 안내의 끼워 넣기 꼴) */
export function insertLargeImagesUncheckedWarning(name: string): string {
  return `끼워 넣은 ${shown(name)}: 아주 큰 그림이 있으면 화면에서 그 자리가 비어 보일 수 있습니다(이 문서는 확인하지 못했습니다)`;
}

/** 큰 파일 확인 창의 본문(1단계 창의 틀: 크기 → 기준 → 느려질 수 있음) */
export function insertLargeText(totalBytes: number): string {
  return `열어 둔 파일까지 합쳐 ${formatBytes(totalBytes)} 입니다. ${MAX_COMFORT_BYTES / (1024 * 1024)}MB를 넘으면 느려지거나 메모리가 부족할 수 있습니다.`;
}
