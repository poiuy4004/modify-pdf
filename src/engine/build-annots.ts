// 주석 짝(스펙 5.2 "답글·팝업처럼 서로 가리키는 주석은 같은 쪽 안에서 짝을 유지한다", 과제 6 검토 "과제 7 로 넘길 것"):
// 남는 쪽의 주석이 /IRT(답글)·/Popup·팝업의 /Parent 로 남는 쪽에 없는 주석(지운 쪽·복사하지 않은 쪽의 것)을 가리키면 그 짝만 끊는다 —
// 그러지 않으면 지운 쪽 메모의 /Contents·모양 스트림이 답글을 따라 결과에 남는다. /P 가 남는 쪽이 아니면 그 주석을 담은 쪽으로 고친다.
// 같은 쪽 안·남는 쪽끼리의 짝은 그대로다. 위젯의 /Parent(칸)는 건드리지 않는다(양식 정리 build-forms.ts 몫).
import { PDFArray, PDFDict, PDFRef } from "@cantoo/pdf-lib";
import type { PDFContext } from "@cantoo/pdf-lib";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

/** 쪽(ref → 잎)들의 /Annots 에 든 주석 사전 */
export function annotsOn(c: PDFContext, pages: readonly PDFRef[]): Map<PDFDict, PDFRef> {
  const out = new Map<PDFDict, PDFRef>();
  for (const ref of pages) {
    for (const raw of lookupAs(c, lookupAs(c, ref, PDFDict)?.get(N("Annots")), PDFArray)?.asArray() ?? []) {
      const a = lookupAs(c, raw, PDFDict);
      if (a !== undefined && !out.has(a)) out.set(a, ref);
    }
  }
  return out;
}

/**
 * pages 의 주석들 사이 짝을 정리한다. 끊은 짝 수.
 * gone 을 주면(쪽 지우기 없이 가리기만 주석을 뺐을 때 — 5단계 B1 과제 6c, 계획 D12) 그 주석을 가리키는 짝만 끊고 /P 는 고치지 않는다 —
 * 원래부터 /Annots 밖에 있던 팝업 등 가리기와 무관한 짝은 그대로 둔다
 */
export function settleAnnotPairs(c: PDFContext, pages: readonly PDFRef[], gone?: ReadonlySet<PDFDict>): number {
  const live = annotsOn(c, pages);
  const pageSet = new Set(pages);
  let cut = 0;
  const dangling = (a: PDFDict, key: string): boolean => {
    const v = a.get(N(key));
    if (v === undefined) return false;
    const target = lookupAs(c, v, PDFDict);
    if (gone !== undefined) return target !== undefined && gone.has(target);
    return target === undefined || !live.has(target);
  };
  for (const [a, page] of live) {
    if (dangling(a, "IRT")) {
      a.delete(N("IRT"));
      a.delete(N("RT"));
      cut++;
    }
    if (dangling(a, "Popup")) {
      a.delete(N("Popup"));
      cut++;
    }
    if (hasName(a, "Subtype", "Popup") && dangling(a, "Parent")) {
      a.delete(N("Parent"));
      cut++;
    }
    const p = a.get(N("P"));
    if (gone === undefined && p !== undefined && !(p instanceof PDFRef && pageSet.has(p))) a.set(N("P"), page);
  }
  return cut;
}
