// 나누기의 지운 셈 모으기(5단계 B3 과제 13 — 개정 3 m11): 조각마다의 detail.scrubs 를 깃발마다·칸마다 더하고 scrubsLimited 를 더한다.
// 조각마다 지우는 곳(그 조각의 쪽 주석·칸, 그 조각에 남은 문서 수준 글)은 그 파일의 것이라 더한 셈은 "파일들에서 지운 셈"이다.
// split-text.ts 가 120줄을 넘지 않게 따로 둔다.
import { REMNANT_DOC_SOURCES, SCRUB_FLAGS, type ScrubCounts, type ScrubFlag } from "../core/remnant-report.ts";
import type { BuildDetail } from "../engine/protocol.ts";

const EXTRA = ["destsRenamed", "attachments", "fieldsEmptied", "annotsRemoved"] as const;

/** 두 셈을 칸마다 더한다 */
function addCounts(a: ScrubCounts, b: ScrubCounts): ScrubCounts {
  const bySource = Object.fromEntries(REMNANT_DOC_SOURCES.map((s) => [s, a.bySource[s] + b.bySource[s]])) as ScrubCounts["bySource"];
  return { bySource, ...(Object.fromEntries(EXTRA.map((k) => [k, a[k] + b[k]])) as Omit<ScrubCounts, "bySource">) };
}

/**
 * 지운 셈 칸: 어느 조각에도 없는 깃발은 없다. 셈이 있는 조각이 없으면 — null 인 조각이 있으면 null, 칸이 있는 조각이 없으면 칸 없음(지금 detail 그대로)
 */
export function mergeScrubDetail(details: readonly BuildDetail[]): Pick<BuildDetail, "scrubs" | "scrubsLimited"> {
  const present = details.flatMap((d) => (d.scrubs === undefined || d.scrubs === null ? [] : [d.scrubs]));
  if (present.length === 0) return details.some((d) => d.scrubs === null) ? { scrubs: null } : {};
  const scrubs: Partial<Record<ScrubFlag, ScrubCounts>> = {};
  for (const f of SCRUB_FLAGS) {
    const each = present.flatMap((p) => (p[f] === undefined ? [] : [p[f]]));
    if (each.length > 0) scrubs[f] = each.reduce(addCounts);
  }
  return { scrubs, scrubsLimited: details.reduce((n, d) => n + (d.scrubsLimited ?? 0), 0) };
}
