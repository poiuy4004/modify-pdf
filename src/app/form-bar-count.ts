// 양식 알림 줄(FormBar)의 칸 셈(5단계 C 최종 고침 A4·A5). 남은 바탕 쪽에 위젯이 있는 칸만 센다 — 글꼴 짐(needsSansFont)·엔진 채우기와 같은 규칙.
// 첫 화면 번들에 든다: pdf-lib 을 끌고 오는 엔진 값을 가져오지 않는다.
import type { DocState } from "../core/doc-state.ts";
import { remainingBaseIndexes } from "../core/form-assets.ts";
import type { FormSummary } from "../core/form-fields.ts";
import type { OpenDocument } from "./app-store.ts";

/** flatten = 굳히기 확인란을 내놓는가: 채울 칸이 0 이고 막힌 칸이 서명 칸뿐이면 굳힐 것이 없고 다시 쓰면 서명만 깨진다(R5) */
export interface FormBarCounts { readonly fillable: number; readonly blocked: number; readonly flatten: boolean }

/** 다 읽은 요약을 받는다(다 읽지 못한 요약은 FormBar 가 먼저 따로 알린다) */
export function formBarCounts(summary: FormSummary, state: DocState): FormBarCounts {
  const pages = remainingBaseIndexes(state);
  let fillable = 0, blocked = 0, unsigned = 0;
  for (const f of summary.fields) {
    if (!f.widgets.some((w) => pages.has(w.page))) continue;
    if (f.block === null) fillable++; else blocked++;
    if (f.block !== null && f.block !== "signature") unsigned++;
  }
  return { fillable, blocked, flatten: fillable > 0 || unsigned > 0 };
}

/** 보기 전용 문서는 양식 채우기를 열지 않는다: 창고가 값을 받지 않아(commitBlocked) 넣은 값이 모두 못 보낸 값으로 남는다(R3) */
export const formFillOpen = (doc: Pick<OpenDocument, "viewOnly">): boolean => doc.viewOnly === null;
