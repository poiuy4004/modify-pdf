// 양식 글 칸의 키(5단계 C 과제 15, D18) — 순수 함수. line-editor-keys.ts 와 같은 세 겹 조합 검사:
// 조합 ref(compositionstart~end) · 사건의 isComposing · keyCode 229(Safari 는 조합을 끝내는 Enter 에 isComposing 이 거짓).
// 조합 중에는 아무것도 가로채지 않는다 — Enter·Tab·Esc 는 IME 에 넘긴다.
export type FormKey = "commit" | "next" | "prev" | "cancel" | null;

export function formKeyOf(
  e: { readonly key: string; readonly shiftKey: boolean; readonly isComposing: boolean; readonly keyCode: number },
  composing: boolean,
  multiline: boolean,
): FormKey {
  if (composing || e.isComposing || e.keyCode === 229) return null;
  if (e.key === "Tab") return e.shiftKey ? "prev" : "next";
  if (e.key === "Escape") return "cancel";
  if (e.key === "Enter") return multiline ? null : "commit"; // 여러 줄 칸의 Enter 는 줄바꿈(기본 동작)
  return null;
}
