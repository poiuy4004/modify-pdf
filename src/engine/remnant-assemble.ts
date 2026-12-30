// 남은 곳 보고 짓기(5단계 B3 과제 9 — 계획 D12): 쪽 걸음의 모음과 출처 걸음의 DocScan 을 RemnantReport 의 셈으로 옮긴다(깃발 셈·쪽은 remnant-plan.ts).
// 확인 창에 보일 수(D12 — 걸린 말·찾은 글은 싣지 않는다, GC29):
//  - text·images: 쪽마다 곳 수와 자리(쪽 공간 사각형). imageDrawsUnlocated: 자리를 정하지 못한 같은 그림의 그리기 수.
//  - unreadPages: 쪽 글을 읽지 못하거나 일부만 읽은 쪽 수. 그런 쪽에서도 같은 그림 걸음은 따로 돌아 그 쪽 /XObject 의 대상 이름을
//    imageDrawsUnlocated 로 센다 — 두 셈은 단위가 달라(쪽 · 그리기) 서로 빼지 않는다(과제 9 판정 4). 화면은 둘을 따로 보인다.
//  - sources: 출처마다 곳 수·한도·읽지 못함. marked 는 쪽 걸음이 센 것이다. altKept: 폼·Type 3·주석 모양 안의 대체 글(지우지 않는 곳).
//  - attachments: 파일 명세 수(D20 — 트리·FileAttachment 주석·/AF 어디서 닿든 같은 명세는 하나, 과제 13 판정 1), scripts: 문서 JS 동작 수.
//  - externalDests: 바깥 목적지(GoToR·GoToE /D)에 걸린 곳 — 지우지 않아 늘 남음(과제 13 판정 5).
//    attachLimited: 트리·닿음 걷기를 다 훑지 못해 두 셈이 하한이다("n개 이상" — 과제 9 판정 5).
//  - notes: 여기서는 0 — 쪽 PageId 를 아는 remnant-plan.ts 가 DocScan.notes 로 채운다(과제 11 — D18 N8, scrub-pages.ts notesOf).
import type { PageId } from "../core/doc-state.ts";
import { REMNANT_DOC_SOURCES, type RemnantPageHits, type RemnantReport, type RemnantSourceCount, type RemnantDocSource } from "../core/remnant-report.ts";
import type { SourceScan, SourceTally } from "./remnant-place.ts";
import type { DocScan } from "./remnant-sources.ts";

/** 쪽 걸음의 모음(remnant-search.ts 가 쪽마다 더한다) */
export interface PageWalk {
  readonly text: RemnantPageHits[]; readonly images: RemnantPageHits[];
  unreadPages: number; unlocated: number; altKept: number;
  readonly marked: SourceTally;
}

/** 보고 짓기에 쓰는 요청 값 */
export interface AssembleInput { readonly terms: readonly string[]; readonly termsDropped: number; readonly unmapped: number }

const countOf = (s: SourceScan): RemnantSourceCount => ({ hits: s.hits, limited: s.limited, unreadable: s.unreadable });

/** 출처마다 셈(marked 는 쪽 걸음의 것) */
function sourceCounts(scan: DocScan, marked: SourceScan): Record<RemnantDocSource, RemnantSourceCount> {
  return Object.fromEntries(REMNANT_DOC_SOURCES.map((s) => [s, countOf(s === "marked" ? marked : scan.scans[s])])) as Record<RemnantDocSource, RemnantSourceCount>;
}

/** 쪽 걸음 + 출처 걸음 → 보고(깃발 셈 scrubsIf·쪽 scrubPages 는 빼고) */
export function assembleRemnants(input: AssembleInput, scan: DocScan, walk: PageWalk): Omit<RemnantReport, "scrubsIf" | "scrubPages"> {
  const a = scan.attachments;
  const notes: { hits: number; pages: readonly PageId[] } = { hits: 0, pages: [] };
  return {
    terms: input.terms.length, termsDropped: input.termsDropped, unmapped: input.unmapped,
    text: walk.text, images: walk.images, imageDrawsUnlocated: walk.unlocated, unreadPages: walk.unreadPages,
    sources: sourceCounts(scan, walk.marked.result()), altKept: walk.altKept + scan.altKept,
    attachments: a.files, scripts: scan.scripts, attachLimited: a.limited, externalDests: scan.externalDests,
    notes, termList: [...input.terms],
  };
}
