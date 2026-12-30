// 양식 채우기의 파이프라인 끝(5단계 C 과제 10 — D29·D31, 개정 2 N1): 새 개체 쓰기 뒤에 돈다. report 모드(확인 창 셈·찾아서 가리기)에서는 부르지 않는다.
//  1. 지우기 뒤 판정·/DA 되돌림(form-finish-judge.ts) — 문서 읽기와 /DA 되돌림뿐.
//  2. 이 저장이 넣은 글꼴도 굳히기도 없으면 여기서 끝(flush 를 부르지 않는다 — GC16 ①. 단추만 채운 저장도 여기서 끝난다).
//  3. await pdf.flush() — 채우기 글꼴(embedFont)이 이때 ctx 객체가 된다. 이미 flush 했어도 다시 불러 안전하다(설치본 PDFDocument.flush = embedAll,
//     PDFFont.embed 는 이미 넣었으면 건너뜀). 이 flush 없이 /DR 에서 빼면 저장의 flush 가 고아 글꼴을 넣는다.
//  4. 굳히기(flatten 일 때 — form-flatten.ts, 과제 11). 새 개체를 쓴 뒤라 가리기 없는 갈래도 굳힌 칸이 개체 위에 온다(I8).
//  5. 남은 위젯이 가리키지 않는 채우기 글꼴을 /DR 에서 뺀다(던진 칸이 넣은 글꼴도 등록 목록에 있어 함께 빠진다).
//  6. 뺀 것이 있거나 굳힌 위젯이 있으면 sweepWithReach 한 번(M7).
//     굳히기만 고른 저장도 flush 뒤에 쓴다 — flush 전 쓸기는 두지 않는다(build.ts 머리 주석).
// 던진 칸이 쓰기 단계 전에 등록한 /AP 스트림은 채우기 뒤의 첫 쓸기(build.ts discardRemoved)가 치운다(과제 10 넘김 1 — 시험).
import type { PDFDocument } from "@cantoo/pdf-lib";
import type { PageRebuild } from "./build-pages.ts";
import { sweepWithReach } from "./build-sweep.ts";
import { pruneFillFonts } from "./form-dr.ts";
import type { FormFillReport } from "./form-fill.ts";
import { judgeFilled } from "./form-finish-judge.ts";
import { flattenBaseForms, NO_FLATTEN, type FormFlattenReport } from "./form-flatten.ts";

export interface FormFinishReport {
  readonly scrubbed: number; readonly fontsPruned: number;
  /** 지우기로 값이 빠진 칸을 채운 셈에서 뺄 수(D31) */
  readonly subtracted: { readonly filled: number; readonly substitute: number };
  readonly flatten: FormFlattenReport;
}

export const NO_FINISH: FormFinishReport = Object.freeze({ scrubbed: 0, fontsPruned: 0, subtracted: Object.freeze({ filled: 0, substitute: 0 }), flatten: NO_FLATTEN });

/** flatten = 내려받을 때 칸 굳히기를 골랐는가(D15) */
export async function finishForms(pdf: PDFDocument, rebuilt: PageRebuild, fill: FormFillReport, flatten: boolean): Promise<FormFinishReport> {
  const judged = judgeFilled(pdf, fill, rebuilt.kept);
  if (fill.registered.size === 0 && !flatten) return { ...judged, fontsPruned: 0, flatten: NO_FLATTEN };
  await pdf.flush();
  const flat = flatten ? flattenBaseForms(pdf, rebuilt) : NO_FLATTEN;
  const fontsPruned = fill.acroForm === null ? 0 : pruneFillFonts(pdf, fill.acroForm, fill.registered, rebuilt.kept);
  if (fontsPruned > 0 || flat.flattened + flat.lost > 0) sweepWithReach(pdf);
  return { ...judged, fontsPruned, flatten: flat };
}
