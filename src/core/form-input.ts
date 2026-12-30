// 글 칸 입력 규칙(5단계 C D19): 줄바꿈·제어 문자 거르기와 MaxLen 자르기.
import type { FormField } from "./form-fields.ts";
import { FORM_TEXT_MAX } from "./form-limits.ts";

/** 글자 수 한도(UTF-16 단위). MaxLen 이 없으면 FORM_TEXT_MAX */
export const textLimit = (field: FormField): number => field.maxLen ?? FORM_TEXT_MAX;

// C0(U+0000–U+001F)·U+007F–U+009F. 줄바꿈(\n)은 여러 줄 칸에서만 남기므로 따로 처리한다
const CONTROLS = /[\u0000-\u001f\u007f-\u009f]/g;
const CONTROLS_KEEP_LF = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g;

/** 새 글을 칸 규칙에 맞춘다: 여러 줄이 아니면 줄바꿈을 빼고, 한도를 UTF-16 단위로 자른다(서로게이트 반쪽을 남기지 않는다) */
export function fitText(field: FormField, text: string): { readonly text: string; readonly clipped: boolean } {
  const unified = text.replace(/\r\n?/g, "\n");
  const clean = unified.replace(field.multiline ? CONTROLS_KEEP_LF : CONTROLS, "");
  const limit = textLimit(field);
  if (clean.length <= limit) return { text: clean, clipped: false };
  let cut = clean.slice(0, limit);
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return { text: cut, clipped: true };
}
