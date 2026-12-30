// 지우기 걸이의 지우기 전 훑기(5단계 B3 과제 10 — 계획 D15): 계획 요청(remnant-search.ts)과 같은 출처 걸음(DOC_SOURCE_DEPS.searchDocSources)과,
// 대체 글 깃발이 켜졌으면 결과 쪽마다 같은 표시된 내용 훑기(scanMarkedInto — 쪽 사이에 같은 셈·같은 seen)를 돌려 DocScan 하나로 낸다.
// 계획은 쪽 걸음 안에서 같은 훑기를 하고 그 결과를 같은 자리(scans.marked·altKept)에 둔다 — 그래서 확인 창의 셈과 저장의 셈이 같은 대상에서 난다.
import { PDFDict } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import type { TermIndex } from "../core/remnant-match.ts";
import type { RemnantDocSource } from "../core/remnant-report.ts";
import { finishMarked, markedSeen, scanMarkedInto } from "./remnant-marked.ts";
import { SourceTally, type SourceScan } from "./remnant-place.ts";
import { DOC_SOURCE_DEPS } from "./remnant-source-deps.ts";
import { ALL_SOURCES, type DocScan } from "./remnant-sources.ts";

/** 쪽 걸음이 낸 표시된 내용 셈을 DocScan 의 자리에 둔다(altKept 는 출처 걸음의 것에 더한다) */
export const withMarked = (scan: DocScan, marked: SourceScan, altKept: number): DocScan =>
  ({ ...scan, scans: { ...scan.scans, marked }, altKept: scan.altKept + altKept });

/** 결과 쪽마다 표시된 내용 대체 글(쪽 사이에 같은 셈·seen — 계획의 쪽 걸음과 같다) */
function markedPages(pdf: PDFDocument, kept: readonly PDFRef[], index: TermIndex): { marked: SourceScan; altKept: number } {
  const t = new SourceTally("marked", index);
  const seen = markedSeen();
  let altKept = 0;
  for (const ref of kept) altKept += scanMarkedInto(t, pdf, pdf.context.lookup(ref, PDFDict), seen);
  altKept += finishMarked(t, seen);
  return { marked: t.result(), altKept };
}

/** 출처 걸음 한 번 + (marked 면) 쪽마다 표시된 내용 — 지우기 전 문서의 DocScan */
export async function fullDocScan(
  pdf: PDFDocument, kept: readonly PDFRef[], index: TermIndex, step: () => Promise<void>,
  sources: ReadonlySet<RemnantDocSource> = ALL_SOURCES, marked = true,
): Promise<DocScan> {
  const scan = await DOC_SOURCE_DEPS.searchDocSources(pdf, kept, index, step, sources);
  if (!marked) return scan;
  const m = markedPages(pdf, kept, index);
  return withMarked(scan, m.marked, m.altKept);
}
