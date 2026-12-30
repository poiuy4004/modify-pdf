// 가리기 영역(5단계 B1 — 스펙 3.1, 계획 D1·D2·D3): 쪽별 영역 목록. image-edits.ts 의 꼴(쪽별 목록, 빈 목록이면 키 삭제, 불변 갱신)을 따른다.
// 영역 하나는 "상자 원점 기준 쪽 공간의 사각형 + 적용 여부"다. 사각형은 쪽 회전과 무관하게 저장한다(D2) — 엔진이 상자 원점을 더해 사용자 공간으로 바꾼다.
// 불변식: redactions 의 키는 order 에 있는 쪽(원본·다른 원본·빈 쪽 모두)이고, 목록은 비어 있지 않으며 id 오름차순·중복 없음, 쪽당 REDACT_AREAS_PER_PAGE 이하.
// id 는 그 쪽 안 생성 순번(지금 있는 id 의 최댓값 + 1 — D1). 실행 취소는 상태 전체를 되돌리므로 지운 id 가 다시 나와도 엉키지 않는다.
// 적용하지 않은 영역은 파일에 아무 영향이 없다(D3) — 저장·미리보기·내용 판·isPristine 은 적용된 영역만 본다.

import type { Box } from "./coords.ts";
import type { DocState, PageId } from "./doc-state.ts";
import { hasExactKeys } from "./own-keys.ts";
import { setOwn } from "./own-record.ts";
import { REDACT_AREAS_PER_PAGE, REDACT_MIN_SIZE } from "./redact-limits.ts";

/** 영역을 만든 길(5단계 B3 D22): 직접 그림·찾아서·남은 곳에서. 목록의 꼬리표와 셈에만 쓰고 가리기 동작·appliedKey 에는 들지 않는다 */
export const REDACT_ORIGINS = Object.freeze(["drawn", "found", "remnant"] as const);
export type RedactOrigin = (typeof REDACT_ORIGINS)[number];

export interface Redaction {
  readonly id: number;
  /** 상자 원점 기준 쪽 공간 [x0, y0, x1, y1](x0<x1, y0<y1, 너비·높이 REDACT_MIN_SIZE 이상) */
  readonly rect: Box;
  readonly applied: boolean;
  readonly origin: RedactOrigin;
}

/** 네 성분이 유한하면 정렬한 사각형, 너비나 높이가 REDACT_MIN_SIZE 보다 작거나 유한하지 않으면 null */
export function normalizeRect(b: Box): Box | null {
  if (!b.every((v) => typeof v === "number" && Number.isFinite(v))) return null;
  const x0 = Math.min(b[0], b[2]), x1 = Math.max(b[0], b[2]);
  const y0 = Math.min(b[1], b[3]), y1 = Math.max(b[1], b[3]);
  if (x1 - x0 < REDACT_MIN_SIZE || y1 - y0 < REDACT_MIN_SIZE) return null;
  return [x0, y0, x1, y1];
}

/** 자기 필드 네 개가 정확히 있고 정규형인 사각형(정렬·유한·최소 크기)을 갖는 값인가. 엔진이 요청의 적용 영역을 거를 때도 쓴다(redact-areas.ts) */
export function isNormalRect(v: unknown): v is Box {
  if (!Array.isArray(v) || v.length !== 4) return false;
  for (let i = 0; i < 4; i++) if (!Object.hasOwn(v, i) || typeof v[i] !== "number") return false;
  const box = v as unknown as Box;
  const n = normalizeRect(box);
  return n !== null && n.every((c, i) => c === box[i]);
}

/** 영역 값의 꼴: id 1 이상 정수, rect 정규형, applied 참·거짓, origin 은 REDACT_ORIGINS 가운데 하나, 그 밖의 필드 없음 */
export function isRedaction(v: unknown): v is Redaction {
  if (!hasExactKeys(v, ["id", "rect", "applied", "origin"])) return false;
  const { id, rect, applied, origin } = v;
  return typeof id === "number" && Number.isInteger(id) && id >= 1 && isNormalRect(rect) && typeof applied === "boolean" && REDACT_ORIGINS.includes(origin as RedactOrigin);
}

/** 쪽 하나의 영역 목록의 꼴: 배열, 영역마다 isRedaction, id 오름차순(중복 없음), 쪽당 REDACT_AREAS_PER_PAGE 이하. 엔진이 받은 상태를 거를 때 쓴다 */
export function isRedactionList(list: unknown): list is readonly Redaction[] {
  return Array.isArray(list) && list.length <= REDACT_AREAS_PER_PAGE
    && list.every((r: unknown, i) => isRedaction(r) && (i === 0 || (list[i - 1] as Redaction).id < r.id));
}

const NO_REDACTIONS: readonly Redaction[] = Object.freeze([]);

/** 그 쪽의 영역(id 오름차순). 없으면 빈 배열(공유 상수) */
export function redactionsOn(state: DocState, page: PageId): readonly Redaction[] {
  return Object.hasOwn(state.redactions, page) ? (state.redactions[page] ?? NO_REDACTIONS) : NO_REDACTIONS;
}

/** redactions 에서 page 키만 바꾼 새 상태(rest 가 비면 키를 뺀다). redact-add-bulk.ts 도 쓴다 */
export function withPage(state: DocState, page: PageId, rest: readonly Redaction[]): DocState {
  const redactions: Record<PageId, readonly Redaction[]> = {};
  for (const id of Object.keys(state.redactions)) {
    if (id !== page) setOwn(redactions, id, state.redactions[id]!);
  }
  if (rest.length > 0) setOwn(redactions, page, rest);
  return { ...state, redactions };
}

/**
 * 그 쪽에 적용하지 않은 영역을 더한다. 새 상태와 새 id.
 * 쪽이 상태에 없거나, 사각형이 정규화되지 않거나(normalizeRect), 쪽당 상한에 이미 닿았으면 null
 */
export function addRedaction(state: DocState, page: PageId, rect: Box): { state: DocState; id: number } | null {
  if (!Object.hasOwn(state.pages, page) || !state.order.includes(page)) return null;
  const normal = normalizeRect(rect);
  if (normal === null) return null;
  const now = redactionsOn(state, page);
  if (now.length >= REDACT_AREAS_PER_PAGE) return null;
  // 목록이 id 오름차순이라 마지막이 최댓값이다
  const id = now.length === 0 ? 1 : now[now.length - 1]!.id + 1;
  const added: Redaction = { id, rect: normal, applied: false, origin: "drawn" };
  return { state: withPage(state, page, [...now, added]), id };
}

/** 적용하지 않은 영역의 사각형을 바꾼다. 적용된 영역·없는 id·정규화되지 않는 사각형·같은 사각형이면 state 그대로(같은 객체) */
export function moveRedaction(state: DocState, page: PageId, id: number, rect: Box): DocState {
  const now = redactionsOn(state, page);
  const at = now.findIndex((r) => r.id === id);
  const old = now[at];
  if (old === undefined || old.applied) return state;
  const normal = normalizeRect(rect);
  if (normal === null || normal.every((c, i) => c === old.rect[i])) return state;
  const next = now.slice();
  next[at] = { ...old, rect: normal };
  return withPage(state, page, next);
}

/** 영역을 없앤다(적용된 영역이면 그 적용을 되돌리는 것 — D21). 없으면 state 그대로(같은 객체) */
export function removeRedaction(state: DocState, page: PageId, id: number): DocState {
  const now = redactionsOn(state, page);
  if (!now.some((r) => r.id === id)) return state;
  return withPage(state, page, now.filter((r) => r.id !== id));
}

/** 쪽별 id 목록의 영역을 적용된 것으로 바꾼다. 없는 쪽·없는 id·이미 적용된 것은 건너뛰고, 바뀐 것이 없으면 state 그대로(같은 객체) */
export function markApplied(state: DocState, applied: Readonly<Record<PageId, readonly number[]>>): DocState {
  let next = state;
  for (const page of Object.keys(applied)) {
    const ids = new Set(applied[page]);
    const now = redactionsOn(next, page);
    if (!now.some((r) => !r.applied && ids.has(r.id))) continue;
    next = withPage(next, page, now.map((r) => (!r.applied && ids.has(r.id) ? { ...r, applied: true } : r)));
  }
  return next;
}

/** 그 쪽의 적용된 영역(id 오름차순) */
export function appliedOn(state: DocState, page: PageId): readonly Redaction[] {
  return redactionsOn(state, page).filter((r) => r.applied);
}

/**
 * 적용된 영역이 하나라도 있는가. 꼴이 깨진 값(외부 데이터 — 배열이 아닌 목록, applied 가 false 가 아닌 영역)은 적용된 것으로 본다:
 * 이 판정이 거짓이면 원본 바이트를 그대로 내보내므로(isPristine) 모를 때는 참 쪽이 안전하다
 */
export function hasApplied(state: DocState): boolean {
  for (const list of Object.values(state.redactions) as unknown[]) {
    if (!Array.isArray(list)) return true;
    for (const r of list as unknown[]) {
      if (typeof r !== "object" || r === null || (r as { applied?: unknown }).applied !== false) return true;
    }
  }
  return false;
}

/** 문서 전체의 적용하지 않은 영역 수 */
export function pendingCount(state: DocState): number {
  let n = 0;
  for (const list of Object.values(state.redactions)) for (const r of list) if (!r.applied) n += 1;
  return n;
}

/** pred 가 참인 쪽의 영역만 남긴 redactions. 빠지는 쪽이 없으면 같은 참조 */
export function redactionsKept(state: DocState, pred: (page: PageId) => boolean): DocState["redactions"] {
  const pages = Object.keys(state.redactions);
  if (pages.every(pred)) return state.redactions;
  const out: Record<PageId, readonly Redaction[]> = {};
  for (const page of pages) if (pred(page)) setOwn(out, page, state.redactions[page]!);
  return out;
}

/** 0.001 격자로 반올림한 정수를 지그재그(0,-1,1,-2,… → 0,1,2,3,…)로 바꿔 36진으로. 부호 글자 없이 [0-9a-z] 만 쓴다 */
function gridNumber(v: number): string {
  const n = Math.round(v * 1000);
  return (n >= 0 ? 2 * n : -2 * n - 1).toString(36);
}

/**
 * 적용된 영역의 내용 판 조각(개정 1 M3): 영역마다 id·x0·y0·x1·y1 다섯 수를 36진으로(좌표는 0.001 격자) "." 로 잇는다(id 차례).
 * 적용된 영역이 없으면 "". 값에서 정해지므로(WeakMap 일련번호가 아님) 구조화 복제한 상태로 엔진이 셈해도 같다. 글자는 [0-9a-z.]
 */
export function appliedKey(list: readonly Redaction[]): string {
  const parts: string[] = [];
  for (const r of list) {
    if (!r.applied) continue;
    parts.push(r.id.toString(36), gridNumber(r.rect[0]), gridNumber(r.rect[1]), gridNumber(r.rect[2]), gridNumber(r.rect[3]));
  }
  return parts.join(".");
}
