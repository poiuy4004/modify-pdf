// 5단계 C D30: 미리보기가 채우지 못한 칸 이름의 기억과 거름. 판 열쇠는 값의 해시라 실행 취소로 옛 열쇠가 다시 맞는다 —
// 캐시 적중 때도 그 판의 이름을 다시 알리려고 열쇠마다 기억한다(미리보기 저장소에 그 항목이 있는 동안만 쓴다).
import { FORM_MAX_NODES } from "../core/form-limits.ts";

/** 응답의 unfilled 를 거른다: 배열이 아니거나 문자열 아닌 원소는 버리고, 개수는 칸 한도로 자른다 */
export function sanitizeUnfilled(raw: unknown): readonly string[] {
  if (!Array.isArray(raw)) return [];
  const names: string[] = [];
  for (const v of raw) {
    if (typeof v !== "string") return []; // 꼴이 틀린 응답은 통째로 믿지 않는다
    if (names.length >= FORM_MAX_NODES) break;
    names.push(v);
  }
  return names;
}

export interface UnfilledMemory {
  record(key: string, sourceId: string, names: readonly string[]): void;
  /** 그 열쇠로 기억한 이름(없으면 빈 목록 — 기억이 없다 = 채우지 못한 칸이 없었다) */
  recall(key: string, sourceId: string): readonly string[];
}

/** exists: 미리보기 저장소에 그 열쇠의 항목이 아직 있는가. 문서(sourceId)가 바뀌면 비운다 */
export function createUnfilledMemory(exists: (key: string) => boolean): UnfilledMemory {
  const map = new Map<string, readonly string[]>();
  let owner = "";
  const reset = (sourceId: string) => { if (owner !== sourceId) { map.clear(); owner = sourceId; } };
  return {
    record(key, sourceId, names) {
      reset(sourceId);
      for (const k of map.keys()) if (!exists(k)) map.delete(k); // 저장소가 내보낸 항목은 잊는다
      if (names.length === 0) map.delete(key);
      else map.set(key, names);
    },
    recall(key, sourceId) {
      reset(sourceId);
      return exists(key) ? (map.get(key) ?? []) : [];
    },
  };
}
