// 문단 편집의 화면 문구(5단계 D — 스펙 8.2·8.3, 계획 D19·D23·D24). 문단 조각(paragraph-ui)에만 든다 — 첫 화면의 파일은 이 파일을 값으로 가져오지 않는다(D38).
// 첫 화면의 문구는 [문단으로 편집] 단추의 것(ParagraphToggle.tsx 안)과 요약 한 줄(paragraph-summary.ts)뿐이다.
import type { LineBlock } from "../core/line-info.ts";
import type { ParagraphRefusal } from "../core/paragraph-info.ts";

export const PARAGRAPH_TEXT = {
  editorLabel: "문단 글",
  note: "입력 중 모습은 실제 줄 나눔과 다를 수 있습니다. 끝내면 다시 흘린 결과를 보여 줍니다.",
  addAbove: "위 줄 더하기", addBelow: "아래 줄 더하기", dropAbove: "위 줄 빼기", dropBelow: "아래 줄 빼기",
  finish: "끝내기", cancel: "취소", revert: "원래대로", retry: "다시 시도",
  judging: "판정하는 중",
  overlap: "늘어난 줄이 아래 내용과 겹칩니다. 아래 내용은 밀려나지 않습니다.",
  overlapApply: "적용", overlapCancel: "취소",
  failed: "문단을 고치지 못했습니다.",
  markLabel: "다시 흘린 문단",
  refusedMark: "지금은 저장할 수 없는 문단 편집입니다.",
  dropEdited: "글을 고친 뒤에는 줄을 뺄 수 없습니다. 취소하고 다시 열어 주세요.",
  /** 다시 연 문단의 줄 빼기: 저장된 글이 원래 줄 글과 달라 다시 열어도 뺄 수 없다(과제 14 검토 m3) */
  dropReopened: "다시 연 문단에서는 줄을 뺄 수 없습니다. [원래대로] 로 되돌린 뒤 다시 열어 주세요.",
  /** [문단으로 편집] 의 후보 요청이 실패했다(엔진 오류 — 첫 화면 단추가 아니라 조각이 문구를 고른다, 과제 13 검토 V1) */
  openFailed: "문단을 찾지 못했습니다. 다시 눌러 주세요.",
  /** 문단 세션이 이미 열려 있는데 다른 줄에서 [문단으로 편집] 을 눌렀다(앞 세션을 말없이 바꾸지 않는다 — 과제 13 검토 c3) */
  openBusy: "고치던 문단을 끝내거나 취소한 뒤 다시 눌러 주세요.",
  closedByChange: "쪽이 바뀌어 고치던 문단을 닫았습니다.",
} as const;

/** 까닭마다 문구 하나 — Record 라서 까닭을 타입에 더하고 여기를 빠뜨리면 타입 오류다 */
const REFUSALS: Record<ParagraphRefusal, string> = {
  "print-mismatch": "문서가 바뀌어 이 문단을 다시 찾아야 합니다. 닫고 다시 열어 주세요.",
  blocked: "고칠 수 없는 줄이 들어 있어 문단으로 편집할 수 없습니다.",
  justified: "양쪽 맞춤으로 보이는 문단은 다시 흘릴 수 없습니다. 줄 단위로 고치세요.",
  mixed: "글꼴·크기·색이 섞인 문단은 다시 흘릴 수 없습니다. 줄 단위로 고치세요.",
  "unnamed-font": "이 줄의 글꼴을 다시 쓸 수 없어 문단으로 편집할 수 없습니다.",
  "too-long": "문단 글이 너무 깁니다.",
  shape: "이 줄은 문단으로 묶을 수 없습니다.",
  "no-anchor": "새 줄을 넣을 자리를 찾지 못해 문단으로 편집할 수 없습니다.",
  unpaintable: "이 글의 칠하는 방식을 그대로 다시 쓸 수 없어 문단으로 편집할 수 없습니다.",
  "erase-refused": "문단의 줄 하나를 고칠 수 없어 문단으로 편집할 수 없습니다.",
  grows: "문단이 원래 줄 수를 넘습니다. 글을 줄여 주세요.",
  "page-end": "늘어난 줄이 쪽 끝을 넘습니다. 글을 줄여 주세요.",
  collides: "늘어난 줄이 같은 높이의 다른 글과 겹쳐 한 줄로 읽힙니다. 글을 줄여 주세요.",
  overprint: "다시 나눈 줄이 옆의 다른 글과 겹칩니다. 글을 줄여 주세요.",
  clipped: "다시 나눈 줄이 이 글이 보이는 영역을 벗어납니다. 글을 줄여 주세요.",
  empty: "빈 문단은 쓸 수 없습니다. 줄을 지우려면 줄 편집을 쓰세요.",
  "in-other-paragraph": "그 줄은 이미 다른 문단 편집에 들어 있습니다.",
  taken: "문단의 줄 하나가 이미 다른 편집에 들어 있습니다.",
  conflict: "이 편집이 같은 쪽의 다른 편집과 부딪힙니다.",
  verify: "고친 결과를 확인하지 못해 적용하지 않았습니다.",
  "glyph-missing": "이 글꼴에 없는 글자가 있습니다.",
  "font-lacks": "고른 글꼴에도 없는 글자가 있습니다.",
  "glyph-type3": "이 글꼴에는 새 글자를 더할 수 없습니다.",
  "image-overlap": "고친 그림과 같은 자리를 고쳐야 해서 적용할 수 없습니다.",
  stale: "그 사이 문서가 바뀌었습니다. 다시 끝내기를 눌러 주세요.",
  formatted: "서식을 바꾼 줄이 들어 있습니다. 그 줄을 먼저 원래대로 돌려 주세요.",
};

/** 거절 까닭 문구. line 은 언제나 원본 줄 번호다(D37) — erase-refused 는 lines(문단의 줄 번호들)에서 몇째 줄인지(1 부터)를 찾아 적는다 */
export function paragraphRefusalText(reason: ParagraphRefusal, line?: number, lines?: readonly number[]): string {
  const at = line === undefined || lines === undefined ? -1 : lines.indexOf(line);
  if (reason === "erase-refused" && at >= 0) return `문단의 ${at + 1}번째 줄을 고칠 수 없어 문단으로 편집할 수 없습니다.`;
  return REFUSALS[reason];
}

/**
 * 막힌 줄 때문에 열지 못함(blocked + 후보의 줄 까닭 — 과제 12 검토 m7, 과제 13 검토 m2). 줄 입력 칸은 막힌 줄에서 열리지 않으므로 막힌 줄은 대개 누른 줄이
 * 아닌 사슬의 다른 줄이다 — 줄 문구(「가린 영역에 든 줄은 고칠 수 없습니다」)가 아니라 「…줄이 있어」로 말한다. 까닭이 중요한 둘만 가르고 그 밖은 blocked 문구
 */
export function paragraphBlockText(block: LineBlock | undefined): string {
  if (block === "redacted") return "가린 영역에 든 줄이 있어 문단으로 편집할 수 없습니다.";
  if (block === "form") return "여러 곳에서 함께 쓰는 내용 안의 글이 들어 있어 문단으로 편집할 수 없습니다.";
  return REFUSALS.blocked;
}
