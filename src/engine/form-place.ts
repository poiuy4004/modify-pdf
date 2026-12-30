// 위젯이 어느 쪽 /Annots 의 몇 번째에 달렸는지(5단계 C 과제 5, 개정 1 I13·I14).
// 열 때 FormField.widgets 와 채울 때가 이 파일의 두 함수만 써서 같은 차례를 만든다.
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFRef } from "@cantoo/pdf-lib";
import type { PlacedWidget, WalkedField } from "./form-walk.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** 위젯 사전 → 원본 쪽 번호·그 쪽 /Annots 차례 */
export type Placement = ReadonlyMap<PDFDict, { page: number; annotIndex: number }>;

/** 쪽 목록은 받는다: 열 때는 getPages() 의 ref, 채울 때는 다시 짜기 전 원본 쪽 ref 차례(getPages() 는 다시 짠 뒤 옛 캐시라 쓰지 않는다) */
export function placements(ctx: PDFContext, pageRefs: readonly PDFRef[]): Placement {
  const out = new Map<PDFDict, { page: number; annotIndex: number }>();
  pageRefs.forEach((ref, page) => {
    const annots = lookupAs(ctx, lookupAs(ctx, ref, PDFDict)?.get(N("Annots")), PDFArray)?.asArray() ?? [];
    annots.forEach((raw, annotIndex) => {
      const d = lookupAs(ctx, raw, PDFDict);
      if (d !== undefined && !out.has(d)) out.set(d, { page, annotIndex });
    });
  });
  return out;
}

/** 쪽에 달린 위젯만, 번호 = 그 안의 차례(D3) */
export const placedWidgets = (walked: WalkedField, place: Placement): PlacedWidget[] =>
  walked.widgets.filter((w) => place.has(w.dict)).map((w, index) => ({ w, index }));
