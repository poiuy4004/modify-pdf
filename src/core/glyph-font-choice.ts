// 한 곳(줄)의 새 글자 조각들을 글꼴 선택 하나로 푸는 규칙(4단계 C 과제 9 — D19·D23). 엔진의 바꾸기 글꼴 지도(engine/line-replace-fonts.ts)와
// 요약 둘째 걸음(app/replace-font-pass.ts — 다시 물을 쪽 고르기)이 같은 규칙을 쓴다: 조각이 모두 풀리고 그 선택들의 열쇠·이름이 모두 같을 때만 그 선택,
// 갈래는 가장 약한 것(fallback < same-name < imported).
import { weakerTag, type LineFontChoice } from "./glyph-font-key.ts";
import type { GlyphNeed } from "./line-info.ts";

/** needs 의 조각이 모두 같은 선택(열쇠·이름)으로 풀리면 그 선택(갈래는 가장 약한 것), 아니면 null. needs 가 비면 null */
export function choiceFor(needs: readonly GlyphNeed[], lookup: (slot: string) => LineFontChoice | undefined): LineFontChoice | null {
  const picks: LineFontChoice[] = [];
  for (const n of needs) {
    const c = lookup(n.slot.key);
    if (c === undefined) return null;
    picks.push(c);
  }
  const first = picks[0];
  if (first === undefined || picks.some((c) => c.key !== first.key || c.name !== first.name)) return null;
  return { key: first.key, name: first.name, tag: picks.reduce((t, c) => weakerTag(t, c.tag), first.tag) };
}
