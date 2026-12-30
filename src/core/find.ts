// 찾기(스펙 4.3): 쪽 글자에서 검색어 일치를 찾고, 일치 사이를 오간다. DOM 없는 순수 함수.
// 접는 규칙·위치 대응표는 find-text.ts. 대소문자 무시, 공백 묶음은 한 칸, 줄 끝(hasEOL)은 공백 한 칸, 항목은 이어 붙인다.
// 브리프는 "NFC 가 길이를 바꾸는 항목은 정규화하지 않는다" 였으나, 위치 대응표로 길이가 바뀌어도 원래 위치로 되돌릴 수 있어
// 모든 항목을 NFC 로 모은다(한글 NFD 본문도 찾는다 — find.test.ts).
// 일치는 쪽을 넘지 않는다(쪽 끝 + 다음 쪽 처음에 걸친 낱말은 찾지 않는다).
import { foldText, itemAt, prepareText, type PreparedText, type TextItem } from "./find-text.ts";

export type { PreparedText, TextItem } from "./find-text.ts";
export { prepareText } from "./find-text.ts";

export interface ItemPos {
  item: number;
  offset: number;
}

/** end 는 마지막 글자 다음 위치 */
export interface Match {
  page: number;
  start: ItemPos;
  end: ItemPos;
}

/** 앞뒤 공백 제거, NFC, 소문자, 공백 묶음을 한 칸으로. 빈 문자열이면 '' */
export function prepareQuery(raw: string): string {
  return foldText(raw).replace(/\s+/gu, " ").trim();
}

function toPos(p: PreparedText, g: number, atEnd: boolean): ItemPos {
  const item = itemAt(p.itemStarts, g, atEnd);
  return { item, offset: g - (p.itemStarts[item] ?? 0) };
}

/** 접어 둔 쪽 본문에서 찾는다(검색어가 바뀔 때마다 접지 않게). 겹치는 일치는 건너뛴다. limit 건까지만 */
export function findInPrepared(p: PreparedText, query: string, page: number, limit = Infinity): Match[] {
  const out: Match[] = [];
  if (query === "") return out;
  for (let k = p.text.indexOf(query); k >= 0 && out.length < limit; k = p.text.indexOf(query, k + query.length)) {
    const start = toPos(p, p.from[k] ?? 0, false);
    const end = toPos(p, p.to[k + query.length - 1] ?? 0, true);
    out.push({ page, start, end });
  }
  return out;
}

/** query 는 prepareQuery 결과 */
export function findInPage(items: readonly TextItem[], query: string, page: number): Match[] {
  if (query === "" || items.length === 0) return [];
  return findInPrepared(prepareText(items), query, page);
}

/**
 * 다음(dir 1)·이전(dir −1) 일치의 번호. matches 는 문서 순서. 끝에서 처음으로(처음에서 끝으로) 돈다.
 * current 가 없으면(또는 범위 밖이면) from.page 쪽부터: 다음은 그 쪽 이후 첫 일치, 이전은 그 쪽까지의 마지막 일치.
 */
export function nextMatchIndex(matches: readonly Match[], current: number | null, from: { page: number }, dir: 1 | -1): number | null {
  const n = matches.length;
  if (n === 0) return null;
  if (current !== null && current >= 0 && current < n) return (current + dir + n) % n;
  if (dir === 1) {
    const i = matches.findIndex((m) => m.page >= from.page);
    return i < 0 ? 0 : i;
  }
  const i = matches.findLastIndex((m) => m.page <= from.page);
  return i < 0 ? n - 1 : i;
}
