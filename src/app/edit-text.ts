// 쪽 편집의 화면 문구: 편집 알림(눈에 보이는 알림 + 상태 알림), 작업 줄 이름표, 넣을 자리 이름표, 막는 이유(2단계 스펙 4.1·4.2).
// 쪽 번호·자리는 사람에게 보이는 1부터 센다. 기록표의 자리(0부터)는 편집 전 번호(from)·편집 뒤 자리(to·at)다.

import type { EditRecord } from "../core/edit-record.ts";
import { displayFileName } from "../core/display-name.ts";

// 수는 1단계 찾기 문구(find-messages.ts)와 같이 자리 구분을 넣는다(3,000쪽 문서까지 다룬다)
const num = (n: number) => n.toLocaleString("ko-KR");

function direction(by: 90 | -90): string {
  return by === 90 ? "오른쪽" : "왼쪽";
}

/**
 * 편집 결과 알림. 한 장이면 편집 전 쪽 번호, 여러 장이면 개수. sourceName 은 끼워 넣은 원본의 파일 이름 —
 * 보이지 않는 글자를 빼고 긴 이름은 가운데를 줄여 넣는다(display-name.ts). 보이는 글자가 없으면 이름 없이.
 * 이동은 기록표가 from === to 여도(떨어진 쪽들을 그 사이로 모은 경우) 옮긴 것으로 쓴다 — 순서가 그대로인 이동은 기록표가 없다.
 */
export function editToastText(record: EditRecord, sourceName?: string): string {
  const count = num(record.pages.length);
  const one = record.pages.length === 1;
  switch (record.kind) {
    case "delete":
      return one ? `${num(record.from + 1)}쪽을 삭제했습니다` : `쪽 ${count}개를 삭제했습니다`;
    case "rotate": {
      const side = direction(record.by);
      return one ? `${num(record.from + 1)}쪽을 ${side}으로 돌렸습니다` : `쪽 ${count}개를 ${side}으로 돌렸습니다`;
    }
    case "move":
      return one
        ? `${num(record.from + 1)}쪽을 ${num(record.to + 1)}번째 자리로 옮겼습니다`
        : `쪽 ${count}개를 ${num(record.to + 1)}번째 자리부터 옮겼습니다`;
    case "insert": {
      const pages = `쪽 ${count}개를 ${num(record.at + 1)}번째 자리에 넣었습니다`;
      const name = displayFileName(sourceName ?? "");
      return name !== "" ? `${name} 의 ${pages}` : pages;
    }
    case "blank":
      return `빈 쪽을 ${num(record.at + 1)}번째 자리에 넣었습니다`;
  }
}

/**
 * 알림 문구를 앞의 파일 이름과 나머지로 나눈다(화면이 이름만 <bdi> + 말줄임으로 감싼다). fileName 은 editToastText 가 문구에 넣은
 * 그 이름(displayFileName 결과)이고, 문구가 그 이름과 " 의 " 로 시작할 때만 나눈다. 아니면 name 은 null
 */
export function splitNoticeName(text: string, fileName: string | undefined): { name: string | null; rest: string } {
  if (fileName === undefined || fileName === "" || !text.startsWith(`${fileName} 의 `)) return { name: null, rest: text };
  return { name: fileName, rest: text.slice(fileName.length) };
}

/** 실행 취소·다시 실행의 편집 알림(무엇을 되돌렸는지는 기록표가 없어 적지 않는다) */
export const UNDO_NOTICE_TEXT = "실행 취소했습니다";
export const REDO_NOTICE_TEXT = "다시 실행했습니다";

/** 끄는 동안 포인터 옆에 보이는 장수. 한 장이면 그 쪽 번호(1부터), 여러 장이면 개수 */
export function dragBadgeText(count: number, page: number): string {
  return count === 1 ? `${num(page)}쪽` : `쪽 ${num(count)}개`;
}

export type PageActionKind = "rotate-left" | "rotate-right" | "delete" | "extract";

/** PageActionKind 가 늘면 satisfies 가 빠진 문구를 타입 오류로 알린다 */
const ACTION_VERB = {
  "rotate-left": "왼쪽으로 회전",
  "rotate-right": "오른쪽으로 회전",
  delete: "삭제",
  extract: "추출",
} as const satisfies Record<PageActionKind, string>;

/**
 * 작업 줄 버튼 이름표. selected 는 선택한 쪽 수(0 이면 선택 없음 → 지금 쪽), currentPage 는 1부터 세는 쪽 번호.
 * 선택이 있으면 한 장이어도 "선택한"을 붙인다("3쪽 삭제"가 쪽 번호인지 개수인지 헷갈리지 않게).
 */
export function actionLabel(kind: PageActionKind, input: { selected: number; currentPage: number }): string {
  const verb = ACTION_VERB[kind];
  return input.selected > 0 ? `선택한 ${num(input.selected)}쪽 ${verb}` : `${num(input.currentPage)}쪽 ${verb}`;
}

/** 끼워 넣을 자리 이름표. afterPage 는 1부터 세는 쪽 번호, 0(1 미만)은 맨 앞 자리 */
export function insertPointLabel(afterPage: number): string {
  return afterPage < 1 ? "맨 앞에 넣기" : `${num(afterPage)}쪽 뒤에 넣기`;
}

/** 빈 쪽을 더할 자리 이름표. afterPage 는 1부터 세는 쪽 번호, 0(1 미만)은 맨 앞 자리(지금 빈 쪽은 쪽 뒤에만 넣지만 꼴을 맞춘다) */
export function blankPointLabel(afterPage: number): string {
  return afterPage < 1 ? "맨 앞에 빈 쪽 추가" : `${num(afterPage)}쪽 뒤에 빈 쪽 추가`;
}

export const VIEW_ONLY_EDIT_REASON = "보기 전용 문서라 쪽을 편집할 수 없습니다";
/** 열린 문서가 없을 때(작업 줄이 그려지지 않는 때라 화면에 보이지 않는다) */
export const NO_DOC_REASON = "열린 문서가 없습니다";
export const DELETE_ALL_REASON = "모든 쪽을 지울 수는 없습니다. 한 쪽은 남아야 합니다";
export const INSERTING_EDIT_REASON = "PDF 를 끼워 넣는 동안에는 쪽을 편집할 수 없습니다";

// ── 화면의 고정 이름(작업 줄·편집 알림·썸네일) — 과제 10 검토 Minor 5: 문구를 이 파일 한 곳에 모은다 ─────────────

/** 작업 줄(role="toolbar")과 그 묶음(role="group")의 이름 */
export const PAGE_ACTIONS_NAME = "쪽 편집";
/** 작업 줄 [나누기]의 이름표. 대상은 늘 문서 전체라 이름표에 쪽을 적지 않는다 */
export const SPLIT_LABEL = "나누기";
export const PAGE_ACTION_GROUP_NAME = { edit: "회전·삭제", add: "빈 쪽·끼워 넣기", output: "추출·나누기" } as const;

/** 편집 알림의 [실행 취소] 버튼 */
export const EDIT_UNDO_BUTTON = "실행 취소";

/** 썸네일 목록 패널(aside)의 이름 — 안의 listbox 이름(「쪽 목록」)과 겹치지 않게(과제 10 검토 Minor 6) */
export const THUMB_PANEL_NAME = "쪽 패널";

/** 썸네일(option)의 이름. page 는 1부터 */
export function thumbOptionName(page: number, state: { blank: boolean; failed: boolean }): string {
  if (state.failed) return `${page}쪽, 미리보기를 표시하지 못했습니다`;
  return state.blank ? `${page}쪽, 빈 쪽` : `${page}쪽`;
}
