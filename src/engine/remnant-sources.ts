// 문서 수준 출처 걸음 넷(5단계 B3 과제 8 — 계획 D14·D15): 주석·양식 / 책갈피·목적지·레이블·층 / 문서 정보·XMP / 구조 대체 글을 차례로 훑고
// 걸음마다 step(진행·그만두기)을 한 번 부른다(REMNANT_SOURCE_STEPS 4 — 고른 출처와 무관하게 네 번, 진행 총량이 같게). 이어서 첨부·문서 JS 를 센다.
// 계획 요청(과제 9)과 저장의 지우기 걸이(과제 10~13)가 이 하나를 같은 말 목록으로 부른다(D15 — 확인 창의 셈 = 저장의 셈).
// sources 에 빠진 출처는 훑지 않고 빈 결과를 둔다. PIXEL_SOURCES(annot·field — 화소를 바꾸는 출처만)를 주면 첨부도 FileAttachment 주석만 모은다(D25 ⑤).
// marked 와 altKept 는 쪽 걸음(과제 9 — remnant-marked.ts scanMarkedInto)이 채운다.
// externalDests(과제 13 판정 5): 첨부 세기와 같은 닿음 걷기가 모은 GoToR·GoToE 동작의 /D 를 같은 말 색인으로 센다 — dest 출처를 고른 길에서만
// (미리보기 길은 훑지 않는다). 지우기는 이것을 고치지 않는다(D19). 닿음 걷기가 한도면 limited.
import type { PDFDict, PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import type { TermIndex } from "../core/remnant-match.ts";
import { REMNANT_DOC_SOURCES, type RemnantDocSource, type RemnantSourceCount } from "../core/remnant-report.ts";
import { scanStructAlt } from "./remnant-alt.ts";
import { NO_NOTES, scanAnnotsAndFields, type NoteScan } from "./remnant-annots.ts";
import { countAttachments, type AttachPlaces } from "./remnant-attach.ts";
import type { LeafSlot } from "./remnant-leaves.ts";
import { scanMeta } from "./remnant-meta.ts";
import { scanNames } from "./remnant-names.ts";
import { SourceTally, textOf, type SourceScan } from "./remnant-place.ts";
import { N } from "./pdf-name.ts";

export interface DocScan {
  readonly scans: Readonly<Record<RemnantDocSource, SourceScan>>;
  readonly attachments: AttachPlaces;
  readonly scripts: number;
  readonly altKept: number;
  /** 카탈로그 XMP 스트림을 가리키는 모든 주인(카탈로그 포함 — 문서 정보 출처를 훑지 않았으면 빈 목록. 과제 10 고침 1 I1) */
  readonly catalogXmpOwners: readonly PDFDict[];
  /** /Info 값 아래 간접 글 객체 가운데 말이 걸린 것(ModDate 포함 — 문서 정보 출처를 훑지 않았으면 빈 목록. 과제 17 고침 2 N2·N6) */
  readonly infoHitRefs: readonly PDFRef[];
  /** /Info 값 아래 간접 배열·사전을 거쳐 닿은 직접 글 가운데 말이 걸린 것의 자리(최종 고침 T17 m5) */
  readonly infoHitSlots: readonly LeafSlot[];
  /** 이 앱이 이번에 써넣은 메모 가운데 말이 걸린 것(과제 11 — D18 N8: annot 곳에 넣지 않는다. 주석 출처를 훑지 않았으면 NO_NOTES) */
  readonly notes: NoteScan;
  /** 바깥 목적지(GoToR·GoToE /D)에 걸린 곳 — 늘 남음(과제 13 판정 5) */
  readonly externalDests: RemnantSourceCount;
}

/** 훑지 않은 출처의 결과 */
export const EMPTY_SCAN: SourceScan = Object.freeze({ places: Object.freeze([]), hits: 0, limited: false, unreadable: 0 });
/** 모든 출처 */
export const ALL_SOURCES: ReadonlySet<RemnantDocSource> = new Set(REMNANT_DOC_SOURCES);
/** 쪽 미리보기의 걸이가 쓰는 출처(D25 ⑤ — 화소를 바꾸는 것만) */
export const PIXEL_SOURCES: ReadonlySet<RemnantDocSource> = new Set<RemnantDocSource>(["annot", "field"]);

/** 걸음 하나: 그 걸음의 출처 가운데 하나라도 고른 것이 있으면 훑고, 고르지 않은 출처는 비운다 */
function pick<K extends RemnantDocSource>(keys: readonly K[], sources: ReadonlySet<RemnantDocSource>, run: () => Record<K, SourceScan>): Record<K, SourceScan> {
  const wanted = keys.some((k) => sources.has(k));
  const got = wanted ? run() : undefined;
  return Object.fromEntries(keys.map((k) => [k, got !== undefined && sources.has(k) ? got[k] : EMPTY_SCAN])) as Record<K, SourceScan>;
}

/** 문서 수준 출처를 모두 훑는다(출처 걸음 넷 + 첨부·JS 세기) */
export async function searchDocSources(
  pdf: PDFDocument, kept: readonly PDFRef[], index: TermIndex, step: () => Promise<void>, sources: ReadonlySet<RemnantDocSource> = ALL_SOURCES,
): Promise<DocScan> {
  let notes: NoteScan = NO_NOTES;
  const af = pick(["annot", "field"], sources, () => {
    const r = scanAnnotsAndFields(pdf, kept, index);
    notes = r.notes;
    return r;
  });
  await step();
  const names = pick(["outline", "dest", "label", "layer"], sources, () => scanNames(pdf, index));
  await step();
  let catalogXmpOwners: readonly PDFDict[] = [], infoHitRefs: readonly PDFRef[] = [], infoHitSlots: readonly LeafSlot[] = [];
  const meta = pick(["info", "xmp"], sources, () => {
    const m = scanMeta(pdf, index);
    catalogXmpOwners = m.catalogXmpOwners;
    infoHitRefs = m.infoHitRefs;
    infoHitSlots = m.infoHitSlots;
    return m;
  });
  await step();
  const { alt } = pick(["alt"], sources, () => ({ alt: scanStructAlt(pdf, index) }));
  await step();
  const pixelOnly = [...sources].every((s) => PIXEL_SOURCES.has(s));
  const { attachments, scripts, remote } = countAttachments(pdf, kept, pixelOnly);
  const externalDests = sources.has("dest") ? remoteHits(pdf, remote.dicts, index, remote.limited) : NO_EXTERNAL;
  return { scans: { ...af, ...names, ...meta, alt, marked: EMPTY_SCAN }, attachments, scripts, altKept: 0, catalogXmpOwners, infoHitRefs, infoHitSlots, notes, externalDests };
}

const NO_EXTERNAL: RemnantSourceCount = Object.freeze({ hits: 0, limited: false, unreadable: 0 });

/** 바깥 목적지 동작들의 /D 에 걸린 곳 수(곳은 싣지 않는다 — 지우지 않으므로) */
function remoteHits(pdf: PDFDocument, remote: readonly PDFDict[], index: TermIndex, limited: boolean): RemnantSourceCount {
  const t = new SourceTally("dest", index);
  for (const d of remote) t.add({ source: "dest", owner: d, key: "D" }, textOf(pdf.context, d.get(N("D"))));
  if (limited) t.limit();
  const r = t.result();
  return { hits: r.hits, limited: r.limited, unreadable: r.unreadable };
}
