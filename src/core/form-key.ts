// 내용 판의 여섯째 구간(5단계 C D5): 그 쪽에 위젯이 있는 채운 칸이 있으면 "f" + 동기 FNV-1a 16자. 값 글은 판에 들지 않는다(GC21).
import type { DocState, PageId } from "./doc-state.ts";
import { NO_FIELD_VALUES } from "./form-values.ts";
import { fnv1aHex16 } from "./fnv1a.ts";

export function formKeyOn(state: DocState, page: PageId): string {
  const values = state.fieldValues ?? NO_FIELD_VALUES; // 손으로 짓는 시험 상태처럼 필드가 빠진 상태도 안전하게
  if (Object.keys(values).length === 0) return ""; // 채움이 없으면 바로(대부분의 쪽)
  const p = Object.hasOwn(state.pages, page) ? state.pages[page] : undefined;
  if (p === undefined || p.kind !== "source" || p.source !== state.base) return "";
  const names = Object.keys(values).filter((n) => values[n]!.pages.includes(p.sourceIndex)).sort();
  if (names.length === 0) return "";
  return `f${fnv1aHex16(JSON.stringify(names.map((n) => [n, values[n]!.value])))}`;
}
