// 남을 곳 절의 「찾지 못했거나 지우지 못한 곳」 줄(5단계 B3 과제 15 — GC17: 셈으로 보인다, "없음"으로 보이지 않는다). 토글이 없다.
// 자리를 정하지 못한 글·상한에 걸린 곳은 쪽 번호를 붙인다(고침 1 M6 — "그 쪽에서 직접 가려 주세요").
import { REMNANT_DOC_SOURCES, type RemnantPageHits, type RemnantReport } from "../core/remnant-report.ts";
import { MISS_TEXT, places, SOURCE_NAME } from "../app/redact-remnant-text.ts";
import { pageNumbers, sumOf, type RemnantPages } from "./redact-remnant-pages.ts";

/** 그 갈래(unplaced·capped)가 있는 쪽들의 줄(없으면 null) */
function placeLine(hs: readonly RemnantPageHits[], k: "capped" | "unplaced", at: RemnantPages, text: (n: number, pages: readonly number[]) => string): string | null {
  const n = sumOf(hs, k);
  return n === 0 ? null : text(n, pageNumbers(hs.filter((h) => h[k] > 0).map((h) => h.page), at));
}

export function missLines(r: RemnantReport, at: RemnantPages): string[] {
  const all = [...r.text, ...r.images];
  const src = r.sources;
  const limited = REMNANT_DOC_SOURCES.filter((k) => src[k].limited).map((k) => SOURCE_NAME[k]);
  const unreadable = REMNANT_DOC_SOURCES.filter((k) => src[k].unreadable > 0).map((k) => `${SOURCE_NAME[k]} ${places(src[k].unreadable, false, "개")}`);
  const ext = r.externalDests;
  return [
    r.terms === 0 ? MISS_TEXT.noTerms : null,
    r.imageDrawsUnlocated > 0 ? MISS_TEXT.unlocated(r.imageDrawsUnlocated) : null,
    placeLine(all, "unplaced", at, MISS_TEXT.unplaced),
    placeLine(all, "capped", at, MISS_TEXT.capped),
    r.unreadPages > 0 ? MISS_TEXT.unreadPages(r.unreadPages) : null,
    r.unmapped > 0 ? MISS_TEXT.unmapped(r.unmapped) : null,
    r.termsDropped > 0 ? MISS_TEXT.dropped(r.termsDropped) : null,
    limited.length > 0 ? MISS_TEXT.limited(limited) : null,
    unreadable.length > 0 ? MISS_TEXT.unreadable(unreadable) : null,
    r.altKept > 0 ? MISS_TEXT.altKept(r.altKept) : null,
    ext.hits > 0 || ext.limited ? MISS_TEXT.external(ext.hits, ext.limited) : null,
  ].filter((s): s is string => s !== null);
}
