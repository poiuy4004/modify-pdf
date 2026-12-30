// 끼워 넣은 문서의 양식(스펙 5.2, 결정 P4 — pdf-lib form.flatten 은 실패를 삼키므로 쓰지 않는다): 칸으로 가져오지 않고, 엔진이
// 위젯 모양을 쪽 내용으로 직접 굳힌다. copyPages 전에 끼워 넣는 원본의 사본(이 저장 한 번만 쓰고 버린다)에서 한다 — 위젯이 /Annots
// 에서 빠지므로 복사기가 칸(/Parent → /Kids)을 따라 다른 쪽 위젯의 모양·값을 끌고 오지 않는다.
// 함정 목록(task-1-review.md)에 따른 규칙:
//  - 쪽의 /Annots 에 든 위젯만 본다(/P 에 기대지 않는다). /Fields 에만 있는 위젯은 화면에도 없으므로 무시.
//  - 모양: /AP /N 이 스트림이면 그것, 상태별 사전이면 위젯 /AS 로 고른다(칸 /V 가 아님). /AS 가 없거나 사전에 없으면 꺼진 상태 —
//    그리지 않는다(세지 않음). /AP /N 이 없으면 그리지 않는다. 뷰어가 값이나 /MK 색으로 모양을 만들어 보였을 위젯만 센다(알림 —
//    build-flatten-shows.ts; 빈 칸은 원래도 보이던 것이 없다).
//  - 화면에 보이는 것만 굳힌다: Hidden(2)·NoView(32)는 그리지 않는다. Print(4) 플래그는 보지 않는다 — 인쇄에서 빠지던 위젯도 굳힌 뒤에는
//    인쇄되고, 인쇄 전용(NoView+Print) 위젯은 인쇄에서 빠진다(docs/stage2-notes.md). 꺼진 선택적 내용 층(/OC, 원본의 /OCProperties /D /OFF)도. 켜진 층은 BDC 로 감싼다.
//  - NoRotate(16) 위젯은 결과 쪽이 돌아 있으면 쪽과 함께 돌게 되므로 그리지 않고 센다.
//  - 좌표는 12.5.5(build-flatten-geom.ts placement). /MK /R 은 다시 적용하지 않는다(모양의 /Matrix 에 들어 있다).
//  - 기존 쪽 내용은 q…Q 로 감싸고(넘치는 Q 는 지운 사본으로·닫지 않은 q·BT 도 맞춘다) 뒤에 그린다. 내용을 읽지 못하면 그 쪽 위젯은
//    그리지 않고 센다. 모양 스트림에 /Type·/Subtype 을 채운다.
//  - 쪽 /Resources 는 얕게 복사해 이름을 넣는다(나눠 쓰는 사전에 넣지 않는다). 같은 모양 스트림은 한 이름으로 한 번만.
//  - 서명 칸도 모양만 그린다(위젯을 지우므로 서명 사전 /V 는 따라오지 않는다).
import { PDFBool, PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { filterAnnots } from "./build-links.ts";
import { defaultOffLayers } from "./build-layers.ts";
import { judge, paintDraws } from "./build-flatten-draw.ts";
import type { Draw } from "./build-flatten-draw.ts";
import { wrapAndAppend } from "./page-append.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

export interface FlattenReport {
  /** 굳히거나 지운 위젯 수 */
  touched: number;
  /** 모양이 없거나 계산할 수 없어 그리지 못한 위젯 수 */
  lost: number;
  /** 원본의 /AcroForm /NeedAppearances 가 참이고 위젯이 있었다(모양이 값과 다를 수 있다) */
  stale: boolean;
}

/**
 * 쪽 하나(leaf)의 위젯을 굳히고 /Annots 에서 뺀다. keep(위젯) 이 참이면 그 위젯은 그대로 둔다(바탕 문서의 서명 칸 — form-flatten.ts).
 * touched = 뺀 위젯 수, lost = 그리지 못한 수(lostWidgets = 그 위젯 사전 — 칸 단위 셈이 쓴다), gone = 뺀 위젯 사전(딸린 것 정리가 쓴다)
 */
export function flattenLeafWidgets(c: PDFContext, leaf: PDFDict, rotation: number, off: ReadonlySet<PDFObject>, keep: (widget: PDFDict) => boolean): { touched: number; lost: number; gone: PDFDict[]; lostWidgets: PDFDict[] } {
  const draws: Draw[] = [], drawn: PDFDict[] = [], gone: PDFDict[] = [], lostWidgets: PDFDict[] = [];
  let lost = 0;
  const touched = filterAnnots(c, leaf, (annot) => {
    if (annot === undefined || !hasName(annot, "Subtype", "Widget") || keep(annot)) return true; // 간접 이름도 풀어서(재검토 M-B)
    gone.push(annot);
    const v = judge(c, annot, rotation, off);
    if (v === "lost") { lost++; lostWidgets.push(annot); }
    else if (v !== "skip") { draws.push(v); drawn.push(annot); }
    return false;
  });
  // 쪽 내용을 읽지 못하면 아무것도 바꾸지 않으므로 그리지 못한 위젯으로 센다(쪽 내용을 원본 그대로 두는 쪽이 안전하다)
  if (draws.length > 0 && !wrapAndAppend(c, leaf, (names) => paintDraws(names, draws))) { lost += draws.length; lostWidgets.push(...drawn); }
  return { touched, lost, gone, lostWidgets };
}

/**
 * 끼워 넣는 원본 사본(src)에서 복사할 쪽(copied, 원본 쪽 번호)의 위젯을 굳히고 /Annots 에서 뺀다.
 * rotation: 원본 쪽 번호 → 결과 쪽의 회전(원본 회전 + 더한 회전)
 */
export function flattenSourceWidgets(src: PDFDocument, copied: readonly number[], rotation: ReadonlyMap<number, number>): FlattenReport {
  const c = src.context;
  const pages = src.getPages();
  const off = defaultOffLayers(c, src.catalog);
  const report: FlattenReport = { touched: 0, lost: 0, stale: false };
  for (const i of new Set(copied)) {
    const leaf = pages[i]?.node;
    if (leaf === undefined) continue;
    const r = flattenLeafWidgets(c, leaf, rotation.get(i) ?? 0, off, () => false);
    report.touched += r.touched;
    report.lost += r.lost;
  }
  const form = lookupAs(c, src.catalog.get(N("AcroForm")), PDFDict);
  const need = c.lookup(form?.get(N("NeedAppearances")));
  report.stale = report.touched > 0 && need instanceof PDFBool && need.asBoolean();
  return report;
}
