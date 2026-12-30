// 찾아 바꾸기의 글꼴 지도(4단계 C 과제 9 — 계획 D23): line-replace 의 fonts(조각 열쇠 → 글꼴 선택)로 바꾼 줄의 새 글자 조각을 풀어 편집에 font 를 담는다.
//  - 바꾼 줄의 새 글자 조각(살피기 collectGlyphNeeds 의 needs — 판정의 needs 와 같은 함수)이 모두 같은 선택(열쇠·이름)으로 풀릴 때만 담는다. 갈래는
//    가장 약한 것(core/glyph-font-choice.ts choiceFor — 요약 둘째 걸음과 같은 규칙). 조각마다 선택이 다르거나 풀리지 않는 조각이 있으면 담지 않는다 — 그 곳은 glyph-missing 그대로(D23).
//  - 그 줄의 기존 편집에 글꼴 선택이 있으면, 그 편집이 새 글자를 넣던 조각들은 그 선택으로 푼다(지도보다 먼저 — 수정 1 m1). 그 조각들에 대한 갈래는 사용자가
//    고를 때 정해졌고, 바꾸기가 같은 조각에 더 넣는 글자도 같은 글꼴 파일이라 같은 갈래다. 다른 조각이 새로 필요하면 그 조각은 지도로만 풀린다.
//  - 담은 편집은 다른 편집과 함께 계산된다(acceptLines 그대로). 판정이 새 글자를 넣지 않으면 바뀜에서 font 를 뗀다(line-replace.ts changesOf — 정규형 D2).
import { choiceFor } from "../core/glyph-font-choice.ts";
import { isLineFontChoice, type LineFontChoice } from "../core/glyph-font-key.ts";
import { REPLACE_FONTS_MAX, REPLACE_SLOT_KEY_MAX } from "../core/glyph-font-limits.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import type { PageModel } from "./line-apply.ts";
import { collectGlyphNeeds, type GlyphPage } from "./line-glyph-plan.ts";
import { isRecord, malformed } from "./line-requests.ts";
import type { LineEditInput } from "./protocol.ts";

/** 조각 열쇠 → 글꼴 선택(Map — 요청 객체의 열쇠를 그대로 속성으로 찾지 않는다) */
export type ReplaceFonts = ReadonlyMap<string, LineFontChoice>;

/** fonts 의 모양(어긋나면 MALFORMED): 없거나, 배열 아닌 객체 — 항목 수 ≤ REPLACE_FONTS_MAX, 열쇠 길이 ≤ REPLACE_SLOT_KEY_MAX, 값마다 글꼴 선택 */
export function checkFonts(v: unknown): ReplaceFonts | undefined {
  if (v === undefined) return undefined;
  if (!isRecord(v) || Array.isArray(v)) throw malformed();
  const keys = Object.keys(v);
  if (keys.length > REPLACE_FONTS_MAX) throw malformed();
  const out = new Map<string, LineFontChoice>();
  for (const k of keys) {
    const c = v[k];
    if (k.length > REPLACE_SLOT_KEY_MAX || !isLineFontChoice(c)) throw malformed();
    out.set(k, { key: c.key, tag: c.tag, name: c.name });
  }
  return out;
}

/** 편집에서 글꼴 선택을 뗀 것(살피기가 두 걸음만 묻게) */
const plain = ({ font: _font, ...e }: LineEditInput): LineEditInput => e;

/**
 * 새 편집(wanted — 글꼴 선택이 없다)마다 새 글자 조각을 fonts 와 그 줄 기존 편집(base)의 글꼴 선택으로 풀어 font 를 담은 새 지도. 풀 것이 없으면
 * (fonts 없음·글꼴 선택이 있는 기존 편집이 바꾼 줄에 없음) wanted 그대로 — 살피기를 돌리지 않는다(B 의 길 그대로)
 */
export function attachFonts(
  model: PageModel, wanted: ReadonlyMap<number, LineEditInput>, base: readonly LineEditInput[], fonts: ReplaceFonts | undefined, page: Pick<GlyphPage, "slot">,
): ReadonlyMap<number, LineEditInput> {
  const held = new Map(base.filter((e) => e.font !== undefined && wanted.has(e.line)).map((e) => [e.line, e] as const));
  if (fonts === undefined && held.size === 0) return wanted;
  const { needs } = collectGlyphNeeds(model, [...wanted.values()].map(plain), page);
  const old = held.size === 0 ? new Map<number, readonly GlyphNeed[]>() : collectGlyphNeeds(model, [...held.values()].map(plain), page).needs;
  const out = new Map(wanted);
  for (const [line, n] of needs) {
    const before = held.get(line)?.font;
    const own = new Set((old.get(line) ?? []).map((g) => g.slot.key));
    // 수정 1 m1: 기존 편집이 새 글자를 넣던 조각은 그 선택이 먼저 — 정책의 자동 선택(지도)이 사용자가 고른 글꼴을 말없이 바꾸지 않게
    const c = choiceFor(n, (slot) => (before !== undefined && own.has(slot) ? before : fonts?.get(slot)));
    if (c !== null) out.set(line, { ...wanted.get(line)!, font: c });
  }
  return out;
}
