// 찾기 창 [찾은 곳 가리기 표시]의 문구 한 곳(5단계 B3 과제 16 — 계획 D21, GC7·GC17·GC29). 입력은 셈·단계뿐이다 — 질의 글은 어떤 문구에도 넣지 않는다
// (질의는 사용자가 친 것이지만 가린 글일 수 있다). 찾기 창(PDF.js)과 엔진의 수가 다르면 두 수를 함께 보인다(D21 — 매핑 없는 글자·쪽 밖 글자).
import { formatCount as num } from "../core/format-count.ts";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import type { RedactFindProgress } from "../engine/protocol-remnant.ts";
import type { FindMarkCounts, FindMarkFailure } from "./redact-find-state.ts";
import { MISS_TEXT, places } from "./redact-remnant-text.ts";
import { REDACT_APPLY_TEXT, redactStepProgress } from "./redact-text.ts";

export const FIND_MARK_TEXT = {
  button: "찾은 곳 가리기 표시",
  /** 찾기 구간("find")의 진행 이름 */
  findStep: "찾은 곳 표시",
  /** 10초가 넘으면 */
  slow: "문서가 커서 시간이 걸립니다",
  cancel: "취소",
  retry: "다시 시도",
  failed: "영역을 표시하지 못했습니다",
  stale: "찾을 내용이나 문서가 바뀌어 영역을 표시하지 않았습니다",
  already: "찾은 곳은 이미 가리기 영역으로 표시되어 있습니다",
  /** 모두 상한·자리 못 정함에 걸림(고침 1 M4) */
  none: "찾은 곳을 영역으로 표시하지 못했습니다 — 아래를 확인해 주세요",
  seeBelow: "아래를 확인해 주세요",
  /** 표시하지 못한 곳의 꼬리(쪽 번호가 없어 「그 쪽에서」 대신 「그곳은」 — 고침 1 M4, 최종 고침 M-7 띄어쓰기) */
  manual: "그곳은 직접 가려 주세요",
  /** 찾기 창에 찾은 곳이 없어 단추가 막힌 까닭(최종 고침 M-5) */
  noneWhy: "찾기 창에서 찾은 곳이 있어야 쓸 수 있습니다",
  /** 가리기 적용 확인 창이 열려 있을 때 단추가 막힌 까닭(고침 1 I4) */
  dialogOpen: "가리기 적용 확인 창을 닫은 뒤 쓸 수 있습니다",
} as const;

/** 진행률 바의 보이는 이름: open "문서를 여는 중" → survey "가리기 준비 중" → work "가리기 계산 n/N" → find "찾은 곳 표시 n/N"(n·N 은 전체 기준) */
export function findMarkStep(p: RedactFindProgress): string {
  if (p.phase === "open" || p.total < 1) return p.phase === "survey" ? REDACT_APPLY_TEXT.phaseSurvey : REDACT_APPLY_TEXT.phaseOpen;
  if (p.phase === "survey") return REDACT_APPLY_TEXT.phaseSurvey;
  const next = Math.min(Math.max(p.next, 0), p.total);
  return p.phase === "work" ? redactStepProgress(next, p.total) : `${FIND_MARK_TEXT.findStep} ${num(next)}/${num(p.total)}`;
}

/** 새로 더한 영역·이미 있던 같은 영역(사각형 단위 — 곳 수와 섞지 않는다). 이미 있던 것이 0 이면 그 꼬리는 뺀다(미뤄 둔 T16 R-M1) */
const areaTail = (c: FindMarkCounts): string => ` — 새로 더한 영역 ${num(c.added)}개${c.already > 0 ? `, 이미 있던 같은 영역 ${num(c.already)}개` : ""}`;

/**
 * 첫 줄(고침 1 I2·M4). 갈래는 엔진 수(matches)와 찾기 창 수(pdfjs)로 고른다. 수가 다르면 찾기 창 수·엔진 수·표시한 곳·새로 더한 영역·이미 있던 영역을
 * 모두 적는다(D21). placed = 엔진이 자리를 다 정해 영역으로 실은 곳(상한·자리 못 정함은 다음 줄들이 센다)
 */
function headLine(c: FindMarkCounts): string {
  const shown = places(c.pdfjs, c.truncated);
  const placed = Math.max(0, c.matches - c.capped - c.unplaced);
  if (c.matches === 0) return `찾기 창은 ${shown}을 찾았지만 가리기 계산에서는 찾은 곳이 없습니다 — ${FIND_MARK_TEXT.manual}`;
  if (c.matches !== c.pdfjs || c.truncated) {
    const head = `찾기 창 ${shown}·가리기 계산 ${places(c.matches)} 가운데`;
    return placed === 0 ? `${head} 영역으로 표시한 곳이 없습니다 — ${FIND_MARK_TEXT.seeBelow}` : `${head} ${places(placed)}을 영역으로 표시했습니다${areaTail(c)}`;
  }
  if (placed === 0) return FIND_MARK_TEXT.none;
  if (c.added === 0 && c.already > 0) return FIND_MARK_TEXT.already;
  if (c.already > 0) return `찾은 곳 ${places(placed)}을 영역으로 덮었습니다${areaTail(c)}`;
  return `찾은 곳 ${places(placed)}을 가리기 영역으로 표시했습니다`; // n 은 곳 수(영역 사각형 수가 아니다 — 최종 고침 M-8)
}

/** 끝 알림 줄(GC17 — 상한·자리 못 정함·읽지 못한 쪽은 0 이 아니면 보인다) */
export function findMarkLines(c: FindMarkCounts): string[] {
  const lines = [headLine(c)];
  if (c.capped > 0) lines.push(`쪽마다 영역은 ${num(REDACT_AREAS_PER_PAGE)}개까지라 ${places(c.capped)}은 표시하지 못했습니다`);
  if (c.unplaced > 0) lines.push(`자리를 정하지 못한 곳 ${places(c.unplaced)}은 다 표시하지 못했습니다 — ${FIND_MARK_TEXT.manual}`);
  if (c.unreadPages > 0) lines.push(MISS_TEXT.unreadPages(c.unreadPages));
  return lines;
}

export const findMarkFailedText = (why: FindMarkFailure): string => (why === "stale" ? FIND_MARK_TEXT.stale : FIND_MARK_TEXT.failed);
