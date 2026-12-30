// 확인 창 지우기 토글 아래 "켜면:"(켜졌으면 "적용하면:") 줄(5단계 B3 과제 15 고침 1 — 검토 I2·M8·M9, 계획 D15~D20).
// 셈은 그 토글의 scrubsIf 뿐이다(저장이 지우는 셈과 같은 함수·같은 말 목록 — D15). 저장이 그 토글로 하는 일을 빠짐없이 말한다:
// 주석·양식 칸은 걸린 곳 전체를 말하고 그 가운데 큰 동작(주석 통째로 빼기·칸 값 비우기)을 덧붙인다. 0 인 갈래는 뺀다. 글은 싣지 않는다(GC29).
import { formatCount as num } from "../core/format-count.ts";
import type { ScrubCounts, ScrubFlag } from "../core/remnant-report.ts";

/** 주석·양식 칸 마디: "주석·양식 칸에서 걸린 곳 k곳을 지웁니다 — 그 가운데 주석 x개는 통째로 빼고, 양식 칸 y개는 값을 비웁니다(…)" */
function fieldClause(c: ScrubCounts): string | null {
  const k = Math.max(c.bySource.annot + c.bySource.field, c.annotsRemoved + c.fieldsEmptied);
  if (k === 0) return null;
  const fields = `양식 칸 ${num(c.fieldsEmptied)}개는 값을 비웁니다(칸은 남고 비어 보입니다)`;
  const annots = `주석 ${num(c.annotsRemoved)}개는 통째로`;
  const big = c.annotsRemoved > 0 ? (c.fieldsEmptied > 0 ? `${annots} 빼고, ${fields}` : `${annots} 뺍니다`) : c.fieldsEmptied > 0 ? fields : null;
  return `주석·양식 칸에서 걸린 곳 ${num(k)}곳을 지웁니다${big === null ? "" : ` — 그 가운데 ${big}`}`;
}

/** [찾은 것 지우기]의 마디: 주석·양식 칸 → 책갈피 → 쪽 레이블 → 바꿈(목적지 이름·레이어 이름) */
function foundClauses(c: ScrubCounts): (string | null)[] {
  const by = c.bySource;
  const renamed = [c.destsRenamed > 0 ? `목적지 이름 ${num(c.destsRenamed)}개` : null, by.layer > 0 ? `레이어 이름 ${num(by.layer)}개` : null]
    .filter((s): s is string => s !== null);
  return [
    fieldClause(c),
    by.outline > 0 ? `책갈피 ${num(by.outline)}개를 뺍니다(아래 항목은 남습니다)` : null,
    by.label > 0 ? `쪽 레이블 ${num(by.label)}개를 지웁니다` : null,
    renamed.length === 0 ? null : `${renamed.join("·")}를 바꿉니다`,
  ];
}

/** [문서 정보 지우기]의 마디: 문서 정보 항목(늘 지우는 네 항목 포함)과 XMP(통째로) */
function infoClause(c: ScrubCounts): string | null {
  const info = c.bySource.info, xmp = c.bySource.xmp;
  const always = "(제목·지은이·주제·키워드는 늘 지움)";
  // 카탈로그 XMP 를 통째로 빼므로 PDF/UA 식별(pdfuaid)도 사라진다(과제 15 고침 2 — scrub-meta.test.ts 가 고정). PDF/A 식별은 켜든 끄든
  // 편집 저장이 빼고 따로 알리므로(build.ts pdfa-removed) 이 줄에 넣지 않는다 — 끄면 남는 것처럼 읽히지 않게
  const ua = "(PDF/UA 표시가 있으면 함께 빠집니다)";
  if (info > 0 && xmp > 0) return `문서 정보 항목 ${num(info)}개${always}와 XMP ${num(xmp)}개를 통째로 지웁니다${ua}`;
  if (info > 0) return `문서 정보 항목 ${num(info)}개를 지웁니다${always}`;
  return xmp > 0 ? `XMP ${num(xmp)}개를 통째로 지웁니다${ua}` : null;
}

/** [첨부 파일 모두 빼기]의 마디. limited = 첨부 셈이 하한(다 찾지 못함 — M8) */
function attachClause(c: ScrubCounts, limited: boolean): string | null {
  if (c.attachments === 0) return null;
  return `첨부 파일 ${num(c.attachments)}개를 뺍니다(첨부 아이콘 주석도 빠집니다${limited ? ". 다 찾지 못한 것은 남을 수 있습니다" : ""})`;
}

/** 토글 아래 줄(D15 — 토글이 꺼져 있어도 보인다). on = 켜짐이면 "적용하면:", 아니면 "켜면:". 지울 것이 없으면 null */
export function ifText(flag: ScrubFlag, c: ScrubCounts, on: boolean, attachLimited: boolean): string | null {
  const alt = c.bySource.alt + c.bySource.marked;
  const clauses =
    flag === "docInfo" ? [infoClause(c)]
    : flag === "altText" ? [alt > 0 ? `대체 글 ${num(alt)}곳을 지웁니다` : null]
    : flag === "attachments" ? [attachClause(c, attachLimited)]
    : foundClauses(c);
  const said = clauses.filter((s): s is string => s !== null);
  return said.length === 0 ? null : `${on ? "적용하면" : "켜면"}: ${said.join(". ")}`;
}
