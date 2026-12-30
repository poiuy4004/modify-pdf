// 워커 경계의 찾기 창 요청 꼴 검사(5단계 B3 과제 14 — 계획 D21): engine-connection.ts 가 redact-find 결과와 그 진행을 받기 전에 거른다(닫힌 실패 —
// 어긋나면 결과는 internal, 진행 묻기는 버린다). 사각형은 isNormalRect(정렬·유한·최소 크기), 쪽은 문자열·겹침 없음, 셈은 0 이상 정수, 그 밖의 칸 없음.
import { hasExactKeys } from "../core/own-keys.ts";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import { isNormalRect } from "../core/redactions.ts";
import { knowsTotal, REDACT_FIND_PHASES } from "./protocol-remnant.ts";

const count = (n: unknown): boolean => Number.isInteger(n) && (n as number) >= 0;

const pageOk = (v: unknown): boolean =>
  hasExactKeys(v, ["page", "rects"]) && typeof v.page === "string" && Array.isArray(v.rects) &&
  v.rects.length >= 1 && v.rects.length <= REDACT_AREAS_PER_PAGE && v.rects.every(isNormalRect);

/** redact-find 결과의 꼴: 쪽마다 사각형(1~상한 개, 정규형), 쪽 겹침 없음, 셈 넷. 시험이 직접 본다 */
export function findResultOk(raw: unknown): boolean {
  if (!hasExactKeys(raw, ["pages", "matches", "capped", "unplaced", "unreadPages"])) return false;
  const { pages, matches, capped, unplaced, unreadPages } = raw;
  if (![matches, capped, unplaced, unreadPages].every(count) || !Array.isArray(pages) || !pages.every(pageOk)) return false;
  return new Set(pages.map((p) => (p as { page: string }).page)).size === pages.length && (capped as number) + (unplaced as number) <= (matches as number);
}

/** 찾기 진행의 꼴: open·survey 는 0/0, work·find 는 2 ≤ total 이고 next ≤ total - 1(끝 칸은 클라이언트가 채운다), 그 밖의 칸 없음 */
export function findProgressOk(raw: unknown): boolean {
  if (!hasExactKeys(raw, ["next", "total", "phase"])) return false;
  const { next, total, phase } = raw;
  if (!count(next) || !count(total) || !(REDACT_FIND_PHASES as readonly unknown[]).includes(phase)) return false;
  if (!knowsTotal(phase as string)) return next === 0 && total === 0;
  return (total as number) >= 2 && (next as number) <= (total as number) - 1;
}
