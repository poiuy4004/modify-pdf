// 지우기의 대상 모으기와 셈(5단계 B3 과제 10 — 계획 D15 N7·D16·D17): 깃발마다 지울 대상을 지우기 **전** 문서의 DocScan 에서 모은다.
// 확인 창의 "켜면 지울 셈"(scrubCountsOf — 토글과 무관하게 넷 다)과 저장의 셈(done — 처리 걸음이 이 대상을 하나씩 처리하며 센다)이 같은 대상에서 난다.
// 셈의 단위는 "지우는 자리":
//  - docInfo: /Info 의 맨 위 열쇠 하나(늘 지우는 네 열쇠 + 걸린 열쇠 — 배열·사전 안이 걸려도 맨 위 열쇠 하나), XMP 는 **스트림** 하나
//    (여러 주인이 가리켜도 하나 — 과제 8 의 hits 와 같은 단위. 주인마다 /Metadata 는 다 뺀다). 카탈로그 XMP 는 걸리지 않아도 스트림 하나로 세고
//    그 주인 전부(훑기가 실은 catalogXmpOwners)에서 뺀다.
//  - altText: 구조 요소의 열쇠 하나, 표시된 내용의 곳 하나(인라인 사전의 열쇠 · 이름 사전의 열쇠 — 그 사전을 쓰는 쪽이 여럿이어도 하나).
//  - found: 출처마다 곳 수 + 통째로 뺄 주석 수·비울 칸 수(과제 11 — scrub-found-targets.ts). attachments: 파일 명세 수(AttachPlaces.files —
//    트리·FileAttachment 주석·/AF 어디서 닿든 같은 명세는 하나, 과제 13 판정 1. 보고의 attachments 와 같은 값).
// 걸린 글·말은 대상에 담지 않는다(GC29 — 자리만).
import { PDFDict, PDFStream } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import { EMPTY_SCRUB_COUNTS, type RemnantDocSource, type ScrubCounts, type ScrubFlag } from "../core/remnant-report.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import type { AttachPlaces } from "./remnant-attach.ts";
import type { LeafSlot } from "./remnant-leaves.ts";
import type { RemnantPlace } from "./remnant-place.ts";
import type { DocScan } from "./remnant-sources.ts";
import { foundCounts, foundTargets, type FoundTargets } from "./scrub-found-targets.ts";

/** 늘 지우는 /Info 열쇠(D16 — 값이 걸리든 말든) */
export const INFO_ALWAYS = ["Title", "Author", "Subject", "Keywords"] as const;
/** [찾은 것 지우기]의 출처(D18) */
export const FOUND_SOURCES = ["annot", "field", "outline", "dest", "label", "layer"] as const satisfies readonly RemnantDocSource[];

/** XMP 스트림 하나와 그것을 가리키는 주인들(카탈로그 포함) */
export interface XmpTarget { readonly stream: PDFStream; readonly owners: readonly PDFDict[] }

export type ScrubTargets =
  | { readonly flag: "docInfo"; readonly info: PDFDict | undefined; readonly infoKeys: readonly string[]; readonly emptyRefs: readonly PDFRef[]; readonly emptySlots: readonly LeafSlot[]; readonly xmp: readonly XmpTarget[] }
  | { readonly flag: "altText"; readonly struct: readonly RemnantPlace[]; readonly inline: readonly RemnantPlace[]; readonly named: readonly RemnantPlace[] }
  | FoundTargets
  | { readonly flag: "attachments"; readonly attach: AttachPlaces };
export type TargetsOf<F extends ScrubFlag> = Extract<ScrubTargets, { flag: F }>;

/** 문서 정보: /Info 열쇠(늘 넷 + 걸린 곳의 맨 위 열쇠)와 XMP 스트림별 주인(걸린 스트림의 곳 + 카탈로그) */
function docInfoTargets(pdf: PDFDocument, scan: DocScan): TargetsOf<"docInfo"> {
  const c = pdf.context;
  const info = lookupAs(c, c.trailerInfo.Info, PDFDict);
  const keys = new Set<string>(INFO_ALWAYS.filter((k) => info?.has(N(k)) === true));
  for (const p of scan.scans.info.places) keys.add(p.key);
  const owners = new Map<PDFStream, PDFDict[]>();
  const add = (owner: PDFDict): void => {
    const s = lookupAs(c, owner.get(N("Metadata")), PDFStream);
    if (s === undefined) return;
    const list = owners.get(s);
    if (list === undefined) owners.set(s, [owner]);
    else if (!list.includes(owner)) list.push(owner);
  };
  add(pdf.catalog);
  for (const owner of scan.catalogXmpOwners) add(owner); // 카탈로그 스트림은 걸리든 말든 모든 주인에서(고침 1 I1)
  for (const p of scan.scans.xmp.places) add(p.owner);
  return { flag: "docInfo", info, infoKeys: [...keys], emptyRefs: scan.infoHitRefs, emptySlots: scan.infoHitSlots, xmp: [...owners].map(([stream, o]) => ({ stream, owners: o })) };
}

/** 깃발마다 지울 대상(D15 N7) — 지우기 전 문서의 DocScan 에서만 모은다. 지우는 동안 다시 찾지 않는다 */
export function collectTargets<F extends ScrubFlag>(pdf: PDFDocument, scan: DocScan, flag: F): TargetsOf<F>;
export function collectTargets(pdf: PDFDocument, scan: DocScan, flag: ScrubFlag): ScrubTargets {
  const s = scan.scans;
  switch (flag) {
    case "docInfo":
      return docInfoTargets(pdf, scan);
    case "altText":
      return { flag, struct: s.alt.places, inline: s.marked.places.filter((p) => p.index !== undefined), named: s.marked.places.filter((p) => p.index === undefined) };
    case "found":
      return foundTargets(pdf, scan, FOUND_SOURCES);
    case "attachments":
      return { flag, attach: scan.attachments };
  }
}

/** 출처별 셈만 있는 ScrubCounts */
export function sourceCounts(by: Partial<Record<RemnantDocSource, number>>, extra: Partial<Omit<ScrubCounts, "bySource">> = {}): ScrubCounts {
  return { ...EMPTY_SCRUB_COUNTS, ...extra, bySource: { ...EMPTY_SCRUB_COUNTS.bySource, ...by } };
}

/** 모은 대상의 셈(지우는 자리 수) */
export function countTargets(t: ScrubTargets): ScrubCounts {
  switch (t.flag) {
    case "docInfo":
      return sourceCounts({ info: t.infoKeys.length, xmp: t.xmp.length });
    case "altText":
      return sourceCounts({ alt: t.struct.length, marked: t.inline.length + t.named.length });
    case "found": {
      const f = foundCounts(t);
      return sourceCounts(f.by, f.extra);
    }
    case "attachments":
      return sourceCounts({}, { attachments: t.attach.files });
  }
}

/** 그 깃발을 켜면 지울 셈(D15) = countTargets(collectTargets(…)) — 토글과 무관. 계획(remnantStep)이 부른다 */
export const scrubCountsOf = (pdf: PDFDocument, scan: DocScan, flag: ScrubFlag): ScrubCounts => countTargets(collectTargets(pdf, scan, flag));
