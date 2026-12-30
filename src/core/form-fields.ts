// 엔진이 열 때 읽어 화면에 넘기는 양식 칸 요약 타입과 작은 도우미(5단계 C).
import type { Box } from "./coords.ts";
import type { FieldValue } from "./form-values.ts";

/** "other" = 서명·누름 단추·종류 모를 칸(늘 막힘, original null — 개정 1 I11) */
export type FormFieldKind = "text" | "check" | "radio" | "combo" | "list" | "other";
export type FormBlock =
  | "read-only" | "signature" | "push" | "password" | "file-select" | "rich-text" | "no-appearance"
  | "duplicate-name" | "no-widget" | "xfa-only" | "direct-object" | "broken-tree"
  /** /FT 없음·모르는 값 */ | "unknown-type"
  /** 풀지 못하거나 상한을 넘는 /V 스트림 — 값을 읽지 못함 */ | "unreadable-value";
export interface FormWidget { readonly page: number; readonly rect: Box; readonly onState: string | null; readonly annotIndex: number }
export interface FormOption { readonly value: string; readonly label: string }
export interface FontHint { readonly family: "helvetica" | "times" | "courier" | null; readonly bold: boolean; readonly standard: boolean }
export interface FormField {
  readonly name: string; readonly kind: FormFieldKind; readonly block: FormBlock | null;
  readonly widgets: readonly FormWidget[]; readonly options: readonly FormOption[];
  readonly maxLen: number | null; readonly multiline: boolean; readonly comb: boolean; readonly multiSelect: boolean;
  readonly required: boolean; readonly script: boolean; readonly unison: boolean;
  readonly original: FieldValue | null; readonly font: FontHint;
  /** 유효 DA 의 글자 크기(0 = 자동) · /Q 정렬(0 왼, 1 가운데, 2 오른) — 화면 입력 상자가 쓴다(개정 1 I11) */
  readonly fontSize: number; readonly align: 0 | 1 | 2;
}
export type TabsOrder = "R" | "C" | "S" | null;
export interface FormSummary {
  readonly fields: readonly FormField[]; readonly xfa: "none" | "hybrid" | "pure";
  /** 바탕 원본 쪽 번호 → /Tabs */ readonly tabs: Readonly<Record<number, TabsOrder>>;
  /** 다 읽었는가(한도·시간·오류면 거짓 — GC17) */ readonly complete: boolean;
}

/** 채울 수 있는 칸. 다 읽지 못했으면 하나도 열지 않는다 */
export const fillableFields = (s: FormSummary): FormField[] => (s.complete ? s.fields.filter((f) => f.block === null) : []);
export const valueKindOf = (k: FormFieldKind): FieldValue["kind"] | null =>
  k === "combo" || k === "list" ? "choice" : k === "other" ? null : k;
