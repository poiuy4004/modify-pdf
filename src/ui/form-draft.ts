// 편집 중인 글의 자르기 시점(5단계 C 과제 15, 개정 1 I10). 조합 중에 글을 자르면 IME 가 깨진다.
import { fitText } from "../core/form-input.ts";
import type { FormField } from "../core/form-fields.ts";

/** 조합 중이면 글을 그대로 두고, 조합이 끝났거나(compositionend) 조합이 아니면 fitText 로 자른다 */
export function draftText(field: FormField, text: string, composing: boolean): { readonly text: string; readonly clipped: boolean } {
  return composing ? { text, clipped: false } : fitText(field, text);
}
