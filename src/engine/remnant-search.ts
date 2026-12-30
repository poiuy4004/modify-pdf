// 남은 곳 찾기(스펙 6.5 — 5단계 B3 과제 9, 계획 D1·D6·D11·D14·D15) — build-remnant.ts 와 무관. 계획 요청(report)의 쓸기 뒤 결과 문서에서
// 쪽 걸음(결과 쪽마다: 쪽 글 · 같은 그림의 다른 그리기 · 표시된 내용 대체 글) 한 번과 출처 걸음(searchDocSources — 넷) 한 번을 돈다.
// 쪽은 rebuilt.kept[i] ↔ state.order[i] 로만 짚는다(getPages 금지 — 다시 짜기 전 목록이다, 사전 검토 C2).
// 한 쪽의 글 자리와 그림 자리는 그 쪽의 영역 상한을 나눠 쓴다(room = REDACT_AREAS_PER_PAGE − 기존 영역 − 글 사각형 — 과제 9 판정 3). 이미 있는 같은
// 사각형은 자리를 쓰지 않는다(PageRoom — 최종 고침, 미뤄 둔 T16).
// 걸음마다 tick(진행 한 칸·그만두기)을 한 번 부른다 — 쪽 수 + REMNANT_SOURCE_STEPS 번(remnantUnits). 말과 찾은 글은 엔진 메모리에만(GC29).
import { PDFDict } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PageId } from "../core/doc-state.ts";
import type { PageRoom } from "../core/redact-fresh-rects.ts";
import { REMNANT_SOURCE_STEPS } from "../core/redact-limits.ts";
import { buildTermIndex, findTerms, indexSpent, mergeSpans, type TermIndex } from "../core/remnant-match.ts";
import type { RemnantPageHits, RemnantReport } from "../core/remnant-report.ts";
import type { CMapLoader } from "./line-cmap.ts";
import { EngineError } from "./errors.ts";
import { createFontReader, type FontReader } from "./line-font.ts";
import { assembleRemnants, type PageWalk } from "./remnant-assemble.ts";
import { remnantHay } from "./remnant-hay.ts";
import { imageDrawHits } from "./remnant-image-draws.ts";
import { finishMarked, markedSeen, scanMarkedInto, type MarkedSeen } from "./remnant-marked.ts";
import { readPageGlyphs } from "./remnant-page-glyphs.ts";
import { pageHits } from "./remnant-page-hits.ts";
import { SourceTally } from "./remnant-place.ts";
import { DOC_SOURCE_DEPS } from "./remnant-source-deps.ts";
import type { DocScan } from "./remnant-sources.ts";
import { withMarked } from "./scrub-scan.ts";

export interface RemnantInput {
  readonly pdf: PDFDocument; readonly kept: readonly PDFRef[]; readonly order: readonly PageId[];
  readonly terms: readonly string[]; readonly termsDropped: number; readonly unmapped: number;
  /** 같은 그림의 다른 그리기 대상: 그리기를 지운 원래 그림 가운데 결과 문서에서 아직 닿는 것(D11 — 과제 9 판정 2) */
  readonly goneImages: ReadonlySet<PDFStream>;
  /** 그 쪽의 남은 자리(기존 영역 수·사각형 — 상한 나눠 쓰기, D7·T16). 부를 때마다 새 값 */
  readonly roomOn: (page: PageId) => PageRoom;
  /** 쪽 글꼴 읽기의 CMap 불러오기(세션 선반의 것 — 가리기 쓰기와 같다) */
  readonly loadCMap: CMapLoader;
  /** 대조 일 예산(기본 REMNANT_MATCH_WORK_MAX — 시험이 줄여 쓴다. 최종 고침 I2) */
  readonly matchWork?: number;
}

/** 진행 단위: 결과 쪽 수 + 출처 걸음 넷(D14) */
export const remnantUnits = (pageCount: number): number => pageCount + REMNANT_SOURCE_STEPS;

/** 쪽 걸음 하나에 쓰는 것(같은 문서·같은 말 — 쪽마다 새로 만들지 않는다) */
interface Walker { readonly input: RemnantInput; readonly index: TermIndex; readonly reader: FontReader; readonly marked: SourceTally; readonly seen: MarkedSeen }

/** 결과 쪽 하나: 쪽 글 → 같은 그림 → 표시된 내용 대체 글을 acc 에 더한다 */
async function walkPage(w: Walker, i: number, acc: PageWalk): Promise<void> {
  const { pdf, kept, order, goneImages, roomOn } = w.input;
  const leaf = pdf.context.lookup(kept[i]!, PDFDict);
  const page = order[i]!;
  const room = roomOn(page); // 글과 그림이 이어 쓴다
  const pg = await readPageGlyphs(pdf, leaf, w.reader);
  const hay = pg === "unreadable" ? null : remnantHay(pg);
  const spans = hay === null ? null : mergeSpans(findTerms(w.index, hay.text));
  // 일부만 읽은 쪽도 센다(과제 5 고침 1 — 과제 9 판정 1). 대조 일 예산을 다 써 다 찾지 못한 쪽도(최종 고침 I2)
  if (pg === "unreadable" || pg.incomplete || indexSpent(w.index)) acc.unreadPages++;
  if (pg !== "unreadable" && hay !== null && spans !== null) { // pg 좁히기
    const hit = pageHits(pg, hay, spans, page, room);
    if (hit.hits > 0) acc.text.push(hit);
  }
  const img = imageDrawHits(pdf, leaf, page, goneImages, room);
  if (img.hits.hits > 0) acc.images.push(img.hits);
  acc.unlocated += img.unlocated;
  acc.altKept += scanMarkedInto(w.marked, pdf, leaf, w.seen);
}

/** 쪽 걸음 + 출처 걸음 한 번(D15). 보고(깃발 셈·쪽은 부르는 쪽 — remnant-plan.ts)와 그 보고를 만든 DocScan(엔진 안에서만) */
export async function searchRemnants(
  input: RemnantInput, tick: () => Promise<void>, deps: typeof DOC_SOURCE_DEPS = DOC_SOURCE_DEPS,
): Promise<{ report: Omit<RemnantReport, "scrubsIf" | "scrubPages">; scan: DocScan }> {
  if (input.kept.length !== input.order.length) throw new EngineError("internal", "결과 문서의 쪽 수가 쪽 차례와 다릅니다"); // 짝이 어긋나면 닫힌 실패(최종 고침 M5)
  const index = buildTermIndex(input.terms, input.matchWork);
  const w: Walker = { input, index, reader: createFontReader(input.pdf.context, input.loadCMap), marked: new SourceTally("marked", index), seen: markedSeen() };
  const acc: PageWalk = { text: [] as RemnantPageHits[], images: [] as RemnantPageHits[], unreadPages: 0, unlocated: 0, altKept: 0, marked: w.marked };
  for (let i = 0; i < input.kept.length; i++) {
    await walkPage(w, i, acc);
    await tick();
  }
  acc.altKept += finishMarked(w.marked, w.seen); // 안쪽에서만 쓰인 이름 사전(과제 10 고침 1)
  const scan = await deps.searchDocSources(input.pdf, input.kept, index, tick); // 출처 걸음 — 요청마다 한 번(D15)
  // 계획의 깃발 셈(scrubsIf)이 저장의 지우기와 같은 대상에서 나게 쪽 걸음의 표시된 내용 셈을 DocScan 의 자리에 둔다(과제 10 — scrub-scan.ts 와 같다)
  return { report: assembleRemnants(input, scan, acc), scan: withMarked(scan, acc.marked.result(), acc.altKept) };
}
