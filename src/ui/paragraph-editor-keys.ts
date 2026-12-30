// 문단 입력란의 키 판단(5단계 D — 계획 D22). 줄바꿈이 없는 여러 줄 입력란이다: 조합 중이 아닌 Enter 는 끝내기, 붙여 넣은 줄바꿈은 공백.
// 한글 조합 규칙은 줄 입력 칸(line-editor-keys.ts 의 lineEditorKey)과 같은 세 겹이다 — 조합 중(compositionstart~end 사이의 ref, 또는 isComposing,
// 또는 사파리의 keyCode 229)의 Enter·Escape 는 입력기의 것이다. 문단 조각에만 든다.
export type ParagraphKey = "finish" | "cancel" | "none";

/** composing = compositionstart~end 사이의 ref. 세 겹(ref·isComposing·keyCode 229) 가운데 하나라도 참이면 none(개정 1 I10) */
export function paragraphKey(e: { readonly key: string; readonly isComposing: boolean; readonly keyCode?: number }, composing: boolean): ParagraphKey {
  if (composing || e.isComposing || e.keyCode === 229) return "none";
  if (e.key === "Enter") return "finish";
  return e.key === "Escape" ? "cancel" : "none";
}

/** 줄바꿈·탭 → 공백(정리 — 공백 접기·앞뒤 공백 — 는 판정·끝내기 앞에서 흐름의 cleanParagraphText 가 한다) */
export const pasteText = (raw: string): string => raw.replace(/\r\n|[\r\n\t]/gu, " ");
