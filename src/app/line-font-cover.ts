// 고른 글꼴이 견준 적 없는 조각(4단계 C 과제 11 수정 2 I2 — D19 의 앱 쪽 방어). 판정 답의 addedSlots(새 글자를 넣은 바탕 조각)가 고를 때의
// 조각 열쇠 밖이면 그 조각들에는 imported·same-name 을 말할 근거가 없다 — 화면은 고르기를 그 조각들까지로 다시 하고(line-font-view.ts coverChoice),
// 끝내기는 가장 약한 갈래(fallback — 어느 조각에나 참)로 낮춘다(line-flow.ts). 엔진은 갈래를 다시 셀 수 없다(D2·G8 한계).
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import type { GlyphNeed, LineJudgement } from "../core/line-info.ts";

/** 새 글자를 넣었는데 고를 때의 조각(fontSlots — 없으면 모름 = 빈 목록) 밖인 조각들. 대체 갈래·선택 없음·거절·addedSlots 없음이면 null */
export function uncoveredSlots(j: LineJudgement, font: LineFontChoice | undefined, fontSlots: readonly string[] | undefined): readonly GlyphNeed[] | null {
  if (font === undefined || font.tag === "fallback" || !j.ok || j.addedSlots === undefined) return null;
  const known = new Set(fontSlots ?? []);
  const out = j.addedSlots.filter((n) => !known.has(n.slot.key));
  return out.length > 0 ? out : null;
}
