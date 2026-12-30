// 두 걸음 계획(4단계 C D11 — 과제 7): ① 살피기 — 계획 경로와 분리한 함수가 편집마다 앞 검사 → 글자 차이 → 구간의 새 글자마다 A 의 두 걸음
// (+ 글꼴 선택이 있으면 셋째 걸음의 찾기만)을 묻고, 실패한 (바탕 사전, 글자)를 **끝까지** 모은다(classify 는 첫 실패에서 멈춘다 — 사전 검토 I3).
// 그 결과로 glyph-missing 의 needs(D20)와 열쇠마다의 글리프 합집합을 만든다. ② 열쇠마다 새 조각(D6 — glyphSubset)·자원 이름(D8 — newFontNames)·
// 덮개(D9 — overlayResources)를 만들어 계획용 모형에 단다. 새 글자가 없으면 같은 모형 객체를 돌려준다(A·B 의 길 그대로).
// 덮개 리더의 CMap: 새 조각은 Identity-H 라 이름으로 받을 CMap 이 없다(line-cmap.ts 가 로더 없이 만든다) — 받지 않는 로더를 준다.
// 쪽 정보(조각 열쇠의 원본 번호·쪽 번호, 쪽의 지금 /Font 이름)는 GlyphPage 로 받는다(모형에는 없다).
import type { GlyphFontKey, LineFontChoice } from "../core/glyph-font-key.ts";
import type { FontSlot, GlyphNeed } from "../core/line-info.ts";
import { registeredFont } from "./font-registry.ts";
import type { ApplyResult, PageModel } from "./line-apply.ts";
import type { CMapLoader } from "./line-cmap.ts";
import { diffUnits } from "./line-diff.ts";
import { encodeChar, type GlyphSource, type NewFont, type NewGlyphNeed, type ThirdStep } from "./line-encode.ts";
import type { LineFont } from "./line-font.ts";
import type { Glyph } from "./line-glyphs.ts";
import { overlayResources } from "./line-glyph-overlay.ts";
import { registrySource } from "./line-glyph-source.ts";
import { glyphSubset, newFontNames, type GlyphSubset } from "./line-glyph-subset.ts";
import { baseFor, precheck, touchesQuote, type EditInput } from "./line-plan.ts";

/** 쪽 정보: 사전 → 조각(slotOf 에 원본 번호·쪽 번호를 묶은 것), 그 쪽의 지금 /Font 자원 이름(상속 포함 — D8) */
export interface GlyphPage { readonly slot: (font: LineFont, resName: string) => FontSlot; readonly names: ReadonlySet<string> }

const NO_CMAP: CMapLoader = async () => null;

/** 편집 하나의 새 글자마다(구간 차례) 바탕 글자와 글자. 앞 검사·따옴표 명령에 걸리거나 바뀐 것이 없으면 빈 목록 */
function editChars(model: PageModel, edit: EditInput): { base: Glyph; char: string }[] {
  const pre = precheck(model, edit);
  if (!pre.ok || "same" in pre) return [];
  const line = pre.line;
  const segments = diffUnits(line.units.map((u) => (u.kind === "gap" ? " " : u.text)), [...edit.text]);
  if (touchesQuote(model, line, segments)) return [];
  const out: { base: Glyph; char: string }[] = [];
  for (const s of segments) s.ins.forEach((char, i) => out.push({ base: baseFor(model, line, s, i), char }));
  return out;
}

/**
 * 새 글자 모으기의 항목 하나(5단계 D — 과제 9): 열쇠(줄 편집이면 줄 번호, 문단이면 첫 줄 lines[0]), 글꼴 선택, 새 글자마다 바탕 글자와 글자,
 * 찍힌 글자 판정에 쓰는 줄 글자들
 */
export interface NeedEntry { readonly key: number; readonly font?: LineFontChoice; readonly chars: readonly { readonly base: Glyph; readonly char: string }[]; readonly lineGlyphs: readonly Glyph[] }

const entryOf = (model: PageModel, edit: EditInput): NeedEntry => {
  const line = model.lines[edit.line];
  return { key: edit.line, ...(edit.font !== undefined ? { font: edit.font } : {}), chars: editChars(model, edit), lineGlyphs: line === undefined ? [] : model.read.glyphs.slice(line.first, line.last + 1) };
};

/** 조각마다 글자를 모은 needs(처음 나온 차례, 같은 글자는 한 번) */
function groupNeeds(page: Pick<GlyphPage, "slot">, misses: readonly Glyph[], chars: readonly string[]): GlyphNeed[] {
  const bySlot = new Map<string, { slot: FontSlot; chars: string[] }>();
  misses.forEach((base, i) => {
    const slot = page.slot(base.font, base.fontName!);
    const g = bySlot.get(slot.key) ?? { slot, chars: [] };
    if (!g.chars.includes(chars[i]!)) g.chars.push(chars[i]!);
    bySlot.set(slot.key, g);
  });
  return [...bySlot.values()];
}

/**
 * 살피기(D11 ①): 편집 줄 → 그 편집의 needs(두 걸음이 실패한 글자 — Type 3·이름 없는 사전 제외, 공백 " " 제외), 열쇠 → 새 글리프 번호 합집합
 * (오름차순 — 글꼴 선택이 있는 편집에서 셋째 걸음의 찾기가 찾은 것만). slots: 편집 줄 → 셋째 걸음이 새 글자를 찾은 바탕 조각과 그 글자(과제 11
 * 수정 2 I2 — 판정 답의 addedSlots. 화면은 고른 글꼴을 견준 적 없는 조각이 있는지 본다). source 는 시험의 이음매
 */
export function collectGlyphNeeds(
  model: PageModel, edits: readonly EditInput[], page: Pick<GlyphPage, "slot">, source: (key: GlyphFontKey) => GlyphSource = registrySource, extra: readonly NeedEntry[] = [],
): {
  readonly needs: ReadonlyMap<number, readonly GlyphNeed[]>; readonly ids: ReadonlyMap<GlyphFontKey, readonly number[]>;
  readonly slots: ReadonlyMap<number, readonly GlyphNeed[]>;
} {
  const needs = new Map<number, GlyphNeed[]>(), ids = new Map<GlyphFontKey, Set<number>>(), slots = new Map<number, GlyphNeed[]>();
  for (const entry of [...edits.map((e) => entryOf(model, e)), ...extra]) {
    const misses: Glyph[] = [], chars: string[] = [];
    const hits: Glyph[] = [], hitChars: string[] = [];
    const found: NewGlyphNeed[] = [];
    const third: ThirdStep | undefined = entry.font === undefined ? undefined : { mode: "collect", edit: entry.key, need: (n) => found.push(n), source: source(entry.font.key) };
    for (const { base, char } of entry.chars) {
      const before = found.length;
      const r = encodeChar(char, base, entry.lineGlyphs, model.deps.set, third);
      if (found.length > before && base.font.kind !== "type3" && base.fontName !== null) (hits.push(base), hitChars.push(char));
      if (r.ok || char === " " || r.reason === "readback" || r.reason === "unnamed-font") continue;
      if (base.font.kind !== "type3" && base.fontName !== null) (misses.push(base), chars.push(char));
    }
    if (misses.length > 0) needs.set(entry.key, groupNeeds(page, misses, chars));
    if (hits.length > 0) slots.set(entry.key, groupNeeds(page, hits, hitChars));
    for (const n of found) {
      const set = ids.get(entry.font!.key) ?? new Set<number>();
      ids.set(entry.font!.key, set.add(n.id));
    }
  }
  return { needs, slots, ids: new Map([...ids].map(([k, s]) => [k, [...s].sort((a, b) => a - b)] as const)) };
}

/**
 * 두 걸음 계획의 앞(D11): 살피기 → 열쇠마다 새 조각·이름 → 덮개 모형. 새 글자가 없으면 model 그대로(같은 객체)·added 빔.
 * added = 자원 이름 → 조각(과제 8 의 attachSubsets 가 받는 꼴)
 */
export async function glyphModel(model: PageModel, edits: readonly EditInput[], page: GlyphPage, extra: readonly NeedEntry[] = []):
  Promise<{
    readonly model: PageModel; readonly added: ReadonlyMap<string, GlyphSubset>; readonly needs: ReadonlyMap<number, readonly GlyphNeed[]>;
    readonly slots: ReadonlyMap<number, readonly GlyphNeed[]>;
  }> {
  const { needs, ids, slots } = collectGlyphNeeds(model, edits, page, registrySource, extra);
  if (ids.size === 0) return { model, added: new Map(), needs, slots };
  const names = newFontNames(page.names, [...ids.keys()]);
  const added = new Map<string, GlyphSubset>(), subsets = new Map<GlyphFontKey, GlyphSubset>();
  for (const [key, list] of ids) {
    const s = await glyphSubset(registeredFont(key), list);
    added.set(names.get(key)!, s);
    subsets.set(key, s);
  }
  const res = await overlayResources(model.deps.res, added, NO_CMAP);
  const fonts = new Map<GlyphFontKey, NewFont>();
  for (const [key, s] of subsets) fonts.set(key, { font: res.font(names.get(key)!)!, name: names.get(key)!, codeOf: s.codeOf });
  return { model: { ...model, deps: { ...model.deps, res }, glyph: { fonts } }, added, needs, slots };
}

/**
 * glyph-missing 판정에 그 편집의 needs 를 단다(D20). 없으면 result 그대로. 판정의 글자(char)가 needs 의 어느 조각에도 없으면 달지 않는다 —
 * 계획이 먼저 걸린 글자가 needs 에서 빠진 것(Type 3 바탕·이름 없는 사전)이면, 다른 조각의 needs 로 글꼴을 고르게 해도 다시 판정이 glyph-type3 등으로
 * 거절해 헛걸음이 되기 때문이다(과제 7 수정 1 — m4)
 */
export function withNeeds(result: ApplyResult, edits: readonly EditInput[], needs: ReadonlyMap<number, readonly GlyphNeed[]>): ApplyResult {
  if (needs.size === 0) return result;
  const outcomes = result.outcomes.map((o, i) => {
    const n = needs.get(edits[i]!.line);
    const covers = n !== undefined && !o.ok && o.char !== undefined && n.some((g) => g.chars.includes(o.char!));
    return !o.ok && o.reason === "glyph-missing" && covers ? { ...o, needs: n } : o;
  });
  return { ...result, outcomes };
}
