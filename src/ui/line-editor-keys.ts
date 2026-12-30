// 줄 입력 칸의 키(4단계 A 과제 13, 스펙 5.1·5.2) — 순수 함수. 한 줄 칸이라 줄바꿈이 없다(Shift+Enter 도 끝내기).
//  - 한글 조합 중에는 Enter·Esc 를 조합에 넘긴다: 조합 중이라는 신호는 셋 가운데 하나라도(compositionstart~end 로 둔 ref, 사건의
//    isComposing, keyCode 229 — 3단계 TextEditor.tsx 와 같은 세 겹). 조합 중 Enter 는 조합을 확정만 하고, Esc 는 조합만 취소한다.
//  - 읽기 전용(끝낸 뒤 엔진 결과를 기다리는 중)에는 Tab(포커스 이동)·⌘/Ctrl 조합만 두고 나머지 키는 삼킨다 — settling 중의 Esc 는
//    듣지 않는다(이미 이력에 들어갔을 수 있다 — 실행 취소로 되돌린다). ⌘S 처럼 입력란 안에서도 도는 문서 단축키는 문서가 받는다(쓰는 중
//    문이 끝낸 뒤로 미룬다 — 과제 13 수정 1 Minor 3). 실행 취소 같은 글 단축키는 입력란 안이라 문서가 맡지 않는다.

export type EditorKeyAction = "finish" | "cancel" | "swallow" | null;

/**
 * 입력 칸의 키(스펙 5.2 조합 규칙): 조합 중(composing, 또는 isComposing, 또는 keyCode 229)의 Enter·Esc 는 조합에 넘긴다(null),
 * 조합이 아닐 때 Enter = 끝내기, Esc = 취소. 읽기 전용(기다리는 중)에는 Esc 만 듣고 나머지 글자 키는 삼킨다
 * (요약 시험이 기준: 읽기 전용의 Esc 도 삼킨다 — 위 머리 주석)
 */
export function lineEditorKey(
  e: {
    readonly key: string; readonly isComposing: boolean; readonly keyCode: number; readonly shiftKey: boolean;
    readonly metaKey: boolean; readonly ctrlKey: boolean;
  },
  composing: boolean,
  readOnly: boolean,
): EditorKeyAction {
  if (readOnly) return e.key === "Tab" || ((e.metaKey || e.ctrlKey) && e.key !== "Enter" && e.key !== "Escape") ? null : "swallow";
  if (composing || e.isComposing || e.keyCode === 229) return null;
  if (e.key === "Enter") return "finish";
  if (e.key === "Escape") return "cancel";
  return null;
}
