// 칸 값을 그릴 글꼴 고르기(5단계 C D10): WinAnsi 로 다 쓰이면 원래 글꼴 집안의 표준 14, 아니면 Noto Sans KR 400.
import type { FontHint, FormField } from "./form-fields.ts";
import type { FieldValue } from "./form-values.ts";
import { fitsWinAnsi } from "./win-ansi.ts";

export type StandardFontName = "Helvetica" | "Helvetica-Bold" | "Times-Roman" | "Times-Bold" | "Courier" | "Courier-Bold";
export type FieldFont = { readonly kind: "standard"; readonly name: StandardFontName } | { readonly kind: "sans-400" };

const STD: Readonly<Record<"helvetica" | "times" | "courier", readonly [StandardFontName, StandardFontName]>> = {
  helvetica: ["Helvetica", "Helvetica-Bold"], times: ["Times-Roman", "Times-Bold"], courier: ["Courier", "Courier-Bold"],
};

/** 글꼴을 정할 글: 글 칸 = 값, 콤보 = 고른 라벨, 목록 = 모든 선택지 라벨(목록 공급자는 모든 선택지를 그린다 — 개정 1 I3) */
export function displayText(field: FormField, value: FieldValue): string {
  if (value.kind === "text") return value.text;
  if (value.kind !== "choice") return "";
  if (field.kind === "list") return field.options.map((o) => o.label).join("\n");
  return value.values.map((v) => field.options.find((o) => o.value === v)?.label ?? v).join("\n");
}

export function fieldFont(text: string, hint: FontHint): FieldFont {
  if (!fitsWinAnsi(text)) return { kind: "sans-400" };
  const pair = STD[hint.family ?? "helvetica"];
  return { kind: "standard", name: pair[hint.bold ? 1 : 0] };
}

/** 대체 글꼴인가: sans-400 이거나 원래 글꼴이 넣지 않은 표준 14 가 아니면 참 */
export const isSubstitute = (font: FieldFont, hint: FontHint): boolean =>
  font.kind === "sans-400" || !hint.standard || hint.family === null;
export const needsSans = (field: FormField, value: FieldValue): boolean =>
  fieldFont(displayText(field, value), field.font).kind === "sans-400";
