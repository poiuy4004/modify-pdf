// 양식 층의 칸 상자 계산(5단계 C 과제 15, 순수). 위젯 사각형(PDF 사용자 좌표)을 쪽 상자 안 CSS px 로 바꾸고 표시를 붙인다.
import type { PageGeometry } from "../core/coords.ts";
import type { FormField, FormSummary } from "../core/form-fields.ts";
import { displayText, fieldFont, isSubstitute } from "../core/form-font.ts";
import { currentValue, type FieldValues } from "../core/form-values.ts";
import { lineMatrix, lineRect } from "./line-hit.ts";

export type FieldMark = "required" | "substitute" | "script" | "unfilled";
export interface FieldBox {
  readonly field: FormField; readonly widget: number;
  readonly left: number; readonly top: number; readonly width: number; readonly height: number;
  readonly marks: readonly FieldMark[];
}

function marksOf(field: FormField, values: FieldValues, unfilled: ReadonlySet<string>): FieldMark[] {
  const marks: FieldMark[] = [];
  if (field.required) marks.push("required");
  // 값이 values 에 있는 칸에만 — 원래 값은 문서의 모양 그대로라 대체 글꼴로 그리지 않는다(최종 고침 A6)
  const value = Object.hasOwn(values, field.name) ? currentValue(values, field) : null;
  if (value !== null && isSubstitute(fieldFont(displayText(field, value), field.font), field.font)) marks.push("substitute");
  if (field.script) marks.push("script");
  // 값이 values 에 있는 칸에만 단다 — 원래대로 돌려 빠진 칸에 남은 이름이 있어도 달지 않는다(개정 2 m1)
  if (Object.hasOwn(values, field.name) && unfilled.has(field.name)) marks.push("unfilled");
  return marks;
}

/** unfilled = 그 쪽 미리보기가 채우지 못한 칸 이름(D30). 다 읽지 못한 요약이면 빈 목록(채우기가 열리지 않는다) */
export function fieldBoxes(
  summary: FormSummary, values: FieldValues, sourceIndex: number, geometry: PageGeometry, scale: number, unfilled: ReadonlySet<string>,
  /** 칸 이름 차례(pageFieldOrder). 주면 그 차례로 낸다 — 없는 이름(막힌 칸)은 뒤로, 같은 칸의 위젯은 원래 차례 */
  order?: readonly string[],
): FieldBox[] {
  if (!summary.complete) return [];
  const m = lineMatrix(geometry, scale);
  const out: FieldBox[] = [];
  for (const field of summary.fields) {
    const marks = marksOf(field, values, unfilled);
    field.widgets.forEach((w, widget) => {
      if (w.page === sourceIndex) out.push({ field, widget, ...lineRect(m, w.rect, 0), marks });
    });
  }
  if (order === undefined) return out;
  const rank = new Map(order.map((n, i) => [n, i] as const));
  return out.sort((a, b) => (rank.get(a.field.name) ?? Infinity) - (rank.get(b.field.name) ?? Infinity) || 0);
}

/**
 * 글 칸 입력란의 글자 크기(px): 고정 크기 칸은 그 크기, 크기 0(자동) 칸은 여러 줄이면 12pt, 한 줄이면 상자의 짧은 변 × 0.7
 * (최종 고침 A3 — 높이만 보면 돌린 쪽의 세로로 긴 칸에서 글자가 너무 커진다. 입력란을 쪽 회전만큼 돌리는 일은 하지 않는다)
 */
export const autoFontPx = (field: FormField, width: number, height: number, pxPerPt: number): number =>
  field.fontSize > 0 ? field.fontSize * pxPerPt : field.multiline ? 12 * pxPerPt : Math.min(width, height) * 0.7;
