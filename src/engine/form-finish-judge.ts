// 지우기 뒤 판정과 /DA 되돌림(5단계 C 과제 10 — D31, 개정 2 N2·N4). 채운 칸마다 지금 쪽 /Annots 에 남은 위젯·칸 /V·우리가 단 /AP /N ref 를 본다.
//  ① 남은 위젯이 0(B1 이 위젯째 가림 — B1 은 /V 를 지우지 않고 /Fields 에서 뺄 뿐): 채운 셈에서 뺀다(가리기 요약이 이미 센다). scrubbed 가 아니다.
//  ② 남은 위젯이 있고 칸 사전에 /V 가 없다(B3 이 값을 지움): scrubbed 로 세고 채운 셈에서 뺀다.
//  되돌림(셈과 따로): 남은 위젯 가운데 /AP /N 이 우리 ref 가 아닌 것(값 지움·목록 /Opt 항목만 지움 모두 — scrub-found.ts clearAppearances)은 /DA 를
//  원래 값으로(없던 열쇠는 지움 — M11). 남은 위젯이 모두 되돌려졌거나 0 이면 칸 사전 /DA 도. 그래야 D29 의 /DA 규칙이 지운 값의 글꼴을 붙잡지 않는다.
// 문서를 고치는 것은 /DA 되돌림뿐이다.
import { PDFDict, type PDFDocument, type PDFObject, type PDFRef } from "@cantoo/pdf-lib";
import { attachedAnnots } from "./form-dr.ts";
import type { FilledField, FormFillReport } from "./form-fill.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

export interface FinishJudgement { readonly scrubbed: number; readonly subtracted: { readonly filled: number; readonly substitute: number } }

export const NO_JUDGEMENT: FinishJudgement = Object.freeze({ scrubbed: 0, subtracted: Object.freeze({ filled: 0, substitute: 0 }) });

function restoreKey(f: FilledField, d: PDFDict): void {
  if (!f.originalDa.has(d)) return;
  const v: PDFObject | undefined = f.originalDa.get(d);
  if (v === undefined) d.delete(N("DA"));
  else d.set(N("DA"), v);
}

/** 우리 모양이 사라진 남은 위젯의 /DA 를 되돌린다(단추는 apRefs 가 비어 건드리지 않는다) */
function restoreDa(pdf: PDFDocument, f: FilledField, left: readonly PDFDict[]): void {
  if (f.apRefs.size === 0) return;
  let all = true;
  for (const w of left) {
    const n = lookupAs(pdf.context, w.get(N("AP")), PDFDict)?.get(N("N"));
    if (n !== undefined && n === f.apRefs.get(w)) { all = false; continue; }
    restoreKey(f, w);
  }
  if (all) restoreKey(f, f.dict);
}

/** 칸마다 남은 위젯(결과 쪽 pages 의 /Annots — E1)·/V·우리 /AP ref 를 보고 셈을 내고, 우리 모양이 사라진 위젯의 /DA 를 되돌린다 */
export function judgeFilled(pdf: PDFDocument, fill: FormFillReport, pages: readonly PDFRef[]): FinishJudgement {
  if (fill.fields.length === 0) return NO_JUDGEMENT;
  const attached = attachedAnnots(pdf.context, pages);
  let scrubbed = 0;
  const subtracted = { filled: 0, substitute: 0 };
  for (const f of fill.fields) {
    const left = f.widgets.filter((w) => attached.has(w));
    if (left.length === 0) subtracted[f.outcome]++;
    else if (f.valueless !== true && !f.dict.has(N("V"))) (scrubbed++, subtracted[f.outcome]++); // 값 없이 채운 칸은 /V 가 없는 것이 정상(E8)
    restoreDa(pdf, f, left);
  }
  return { scrubbed, subtracted };
}
