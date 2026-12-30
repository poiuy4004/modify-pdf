// 가리기가 지운 것(5단계 B1 과제 6c — 계획 D12, 개정 1 I4·I13/D13′·I14): 딸린 것 정리(build-dependents.ts)와 구조 정리(build-structure.ts)가
// 함께 보는 꼴. 가리기 쓰기 결과(RedactWriteResult)의 ref 를 결과 문서의 객체로 풀어 둔다. 5단계 B2 과제 8c: 폼 사본(사본을 뜬 원래 폼·MCR 바꾸기·폼 MCID)과
// 쪽마다 지운 것(goneOn — 구조 트리의 OBJR·MCR 을 그 쪽 것만 뺀다)을 더했다.
import { PDFDict, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { annotsOn } from "./build-annots.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";
import type { RedactWriteResult } from "./redact-write.ts";
import type { ObjSwap } from "./redact-write-page.ts";
import type { FormMcids } from "./redact-form-write.ts";

export interface Redacted {
  /** 쪽 /Annots 사본에서 뺀 주석 사전 */
  readonly annots: ReadonlySet<PDFDict>;
  /** 뺀 주석 가운데 위젯이 있다(XFA 를 뺀다 — I14) */
  readonly widgetGone: boolean;
  /** 그리기를 지운 그림 객체(스트림) — 그것을 가리키는 구조 트리 OBJR 을 뺀다 */
  readonly images: ReadonlySet<PDFObject>;
  /** 결과 쪽 ref → 뺀 글자·지운 그림을 감싼 MCID(그 MCID 를 아이로 가진 요소의 대체 글을 뺀다 — I13/D13′) */
  readonly mcids: ReadonlyMap<PDFRef, ReadonlySet<number>>;
  /** 구조 트리 OBJR 바꾸기와 다시 쓴 그림 사본(5단계 B2 과제 6c — build-structure-swaps.ts) */
  readonly swaps: readonly ObjSwap[];
  readonly copies: readonly PDFRef[];
  /** 사본을 뜬 원래 폼 객체(스트림) — 그것을 가리키는 MCR 이 남지 않게 한다(5단계 B2 과제 8c — D18 ①) */
  readonly forms: ReadonlySet<PDFObject>;
  /** 결과 쪽 ref → 그 쪽에서 그리기를 지운(다시 쓴) 그림과 사본을 뜬 원래 폼(구조 트리의 OBJR·MCR 을 그 쪽 것만 뺀다 — 과제 8c, 6c 재검토 N1) */
  readonly goneOn: ReadonlyMap<PDFRef, ReadonlySet<PDFObject>>;
  /** MCR /Stm 바꾸기(to null 이면 뺀다)와 폼 사본마다의 구조 재료(열쇠·손댄 MCID — 과제 8c) */
  readonly formSwaps: readonly ObjSwap[];
  readonly formMcids: readonly FormMcids[];
}

/** 아무것도 지우지 않은 값(빈 집합·빈 표) — [찾은 것 지우기]가 annots·widgetGone 만 채워 정리 사슬에 넘긴다(5단계 B3 과제 11 — D26) */
export const EMPTY_REDACTED: Redacted = Object.freeze({
  annots: new Set<PDFDict>(), widgetGone: false, images: new Set<PDFObject>(), mcids: new Map<PDFRef, ReadonlySet<number>>(), swaps: [], copies: [],
  forms: new Set<PDFObject>(), goneOn: new Map<PDFRef, ReadonlySet<PDFObject>>(), formSwaps: [], formMcids: [],
});

/** 쪽마다 그리기를 지운 그림과 사본을 뜬 원래 폼 */
function goneByPage(c: PDFContext, result: RedactWriteResult): Map<PDFRef, ReadonlySet<PDFObject>> {
  const out = new Map<PDFRef, Set<PDFObject>>();
  const add = (page: PDFRef, o: PDFObject | undefined): void => {
    if (o !== undefined) out.set(page, (out.get(page) ?? new Set()).add(o));
  };
  for (const w of result.written) for (const g of w.gone) add(w.target.ref, g.stream);
  for (const s of result.formSwaps) add(s.page, c.lookup(s.from));
  return out;
}

/**
 * 가리기 쓰기 결과를 결과 문서의 객체로 푼다. 뺀 주석은 결과 쪽(kept) /Annots 에 아직 든 것(다른 쪽이 같은 주석을 단 경우)을 빼고 센다.
 * 지운 것이 하나도 없으면 null
 */
export function redactedOf(c: PDFContext, result: RedactWriteResult | null, kept: readonly PDFRef[]): Redacted | null {
  if (result === null) return null;
  const live = annotsOn(c, kept);
  const annots = new Set(result.removedAnnots.flatMap((ref) => lookupAs(c, ref, PDFDict) ?? []).filter((a) => !live.has(a)));
  const images = new Set<PDFObject>(result.goneImages.map((g) => g.stream));
  const mcids = new Map<PDFRef, ReadonlySet<number>>();
  for (const w of result.written) if (w.plan.touchedMcids.length > 0) mcids.set(w.target.ref, new Set(w.plan.touchedMcids));
  const forms = new Set<PDFObject>(result.goneForms.map((g) => g.stream));
  if (annots.size === 0 && images.size === 0 && mcids.size === 0 && forms.size === 0) return null;
  return {
    annots, widgetGone: [...annots].some((a) => hasName(a, "Subtype", "Widget")), images, mcids, swaps: result.objSwaps, copies: result.copies,
    forms, goneOn: goneByPage(c, result), formSwaps: result.formSwaps, formMcids: result.formMcids,
  };
}

/** 지운 주석들의 /StructParent 열쇠(구조 트리 /ParentTree 에서 뺀다) */
export function redactedAnnotKeys(c: PDFContext, redacted: Redacted | null): number[] {
  if (redacted === null) return [];
  return [...redacted.annots].flatMap((a) => lookupAs(c, a.get(N("StructParent")), PDFNumber)?.asNumber() ?? []);
}
