// 지우기가 화소를 바꾸는 쪽과 직접 쓴 메모의 쪽(5단계 B3 과제 11 — 계획 D25 ①·D18 N8). 쪽은 결과 쪽 kept[i] ↔ 상태 order[i] 의 PageId(D1).
//  - found: 통째로 뺄 주석(/Contents·/RC 곳)이 든 쪽 + 값을 지울 칸(/V·/DV·/Opt 곳 — 위젯 /AP 를 지움)의 위젯이 든 쪽. /T·/Subj·/TU 만 걸린 쪽은
//    화소가 바뀌지 않아 넣지 않는다(개정 3 m9). 결과 쪽 /Annots 를 kept 차례로 한 번 훑어 주석 → 쪽 표를 만든다(한 주석을 여러 쪽이 달면 모두).
//  - attachments: FileAttachment 주석이 든 쪽(과제 9 — 잎 ref 를 같은 표로).
// 브리프의 꼴(scan, kept, order)에 pdf 를 더 받는다 — 쪽 /Annots 를 읽으려면 문서 문맥이 있어야 한다(저장소를 따름).
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFRef } from "@cantoo/pdf-lib";
import type { PageId } from "../core/doc-state.ts";
import type { RemnantReport } from "../core/remnant-report.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";
import type { DocScan } from "./remnant-sources.ts";
import { NO_WIDGETS, widgetIndex, widgetsOf, type WidgetIndex } from "./scrub-fields.ts";

const FIELD_PIXEL_KEYS = new Set(["V", "DV", "RV", "Opt"]); // /RV 가 걸려도 값을 비우며 /AP 를 지운다(과제 11 고침 2)

/** 결과 쪽 ref 들을 kept 차례의 PageId 로(겹침 없이) */
function idsOf(kept: readonly PDFRef[], order: readonly PageId[], refs: ReadonlySet<PDFRef>): PageId[] {
  return kept.flatMap((ref, i) => (refs.has(ref) && order[i] !== undefined ? [order[i]] : []));
}

/** 칸 곳(값·/Opt)이 있어 위젯 표가 필요한가(remnant-plan.ts 가 표를 한 번만 만들어 넘긴다 — 최종 고침 I3) */
export const needsWidgets = (scan: DocScan): boolean => scan.scans.field.places.some((p) => FIELD_PIXEL_KEYS.has(p.key));

/** 켜면 주석·위젯이 바뀌는 쪽(found)과 FileAttachment 주석이 든 쪽(attachments). widgets = 이미 만든 위젯 표(없으면 필요할 때 만든다) */
export function scrubPagesOf(
  pdf: PDFDocument, scan: DocScan, kept: readonly PDFRef[], order: readonly PageId[], widgets?: WidgetIndex,
): RemnantReport["scrubPages"] {
  const c = pdf.context;
  const pagesOf = new Map<PDFDict, PDFRef[]>();
  for (const ref of kept) {
    for (const raw of lookupAs(c, lookupAs(c, ref, PDFDict)?.get(N("Annots")), PDFArray)?.asArray() ?? []) {
      const a = lookupAs(c, raw, PDFDict);
      if (a === undefined) continue;
      const list = pagesOf.get(a); // 제자리에 더한다(최종 고침 I3)
      if (list === undefined) pagesOf.set(a, [ref]);
      else list.push(ref);
    }
  }
  const found = new Set<PDFRef>();
  const add = (a: PDFDict): void => void pagesOf.get(a)?.forEach((r) => found.add(r));
  for (const p of scan.scans.annot.places) if (p.key === "Contents" || p.key === "RC") add(p.owner);
  const pixel = scan.scans.field.places.filter((p) => FIELD_PIXEL_KEYS.has(p.key));
  const index = pixel.length === 0 ? NO_WIDGETS : widgets ?? widgetIndex(c, kept); // /Parent 로만 닿는 위젯도(지우기와 같은 집합 — 고침 1 I2). 칸 곳이 없으면 만들지 않는다(최종 고침 I3)
  for (const p of pixel) widgetsOf(c, p.owner, index).forEach(add);
  return { found: idsOf(kept, order, found), attachments: idsOf(kept, order, new Set(scan.attachments.annots.map((a) => a.page))) };
}

/** 직접 쓴 메모의 셈과 쪽(N8 — 훑기의 쪽 ref 를 PageId 로) */
export function notesOf(scan: DocScan, kept: readonly PDFRef[], order: readonly PageId[]): RemnantReport["notes"] {
  return { hits: scan.notes.hits, pages: idsOf(kept, order, new Set(scan.notes.pages)) };
}
