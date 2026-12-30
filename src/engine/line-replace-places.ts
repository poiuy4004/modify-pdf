// 바꾸기의 곳 찾기(4단계 B 과제 7 — 계획 D13): 쪽의 줄마다 지금 글(줄 정보의 text — 편집이 있으면 편집 글)에서 찾을 말을 찾고(core/line-find.ts),
// 곳마다 상자를 짓는다. 곳의 [시작, 끝)은 줄 글의 UTF-16 자리이고, 상자는 그 범위에 든 글자들의 상자(A 의 D9 규칙 — glyphsBox)를 합친 것이다.
// 글자는 줄 글이 아니라 Line.units 로 짚는다(line-group.ts 머리 주석 — 단위 하나가 글의 몇 UTF-16 단위인지는 단위마다 다르다: 합자 "fi" 는 둘,
// 서로게이트 쌍은 둘, 빈 대응은 0, 가상의 공백은 " " 하나).
// 편집이 받아진 줄은 편집 뒤 읽기(result.after)를 다시 묶은 줄 가운데 그 편집의 지금 범위와 꼭 맞는 줄의 units 로, 편집이 없는 줄은 원본 모형의 줄로 짚는다.
// 어느 쪽이든 units 를 이은 글이 줄 정보의 글과 같아야 짚는다 — 다르면(일어나지 않아야 한다: A 의 lineTextMismatch·B 의 D10 ⑥ 이 같음을 보장)
// 그 줄은 sure = false 로 두고 상자는 줄 상자로, 판정에서는 바꾸지 않는다(곳 자리를 확신할 수 없다 — line-replace.ts).
import type { LineInfo, LinePageInfo } from "../core/line-info.ts";
import { findInLine, type LinePlace } from "../core/line-find.ts";
import { MAX_FIND_MATCHES } from "../core/limits.ts";
import type { ApplyResult, PageModel } from "./line-apply.ts";
import { glyphsBox, UPRIGHT } from "./line-glyph-box.ts";
import type { Glyph } from "./line-glyphs.ts";
import { groupLines, type Line, type LineUnit } from "./line-group.ts";
import { nowRanges } from "./line-now-ranges.ts";
import type { LineEditInput } from "./protocol.ts";

type Box = readonly [number, number, number, number];
export interface FoundPlace { readonly line: number; readonly start: number; readonly end: number; readonly box: Box }
/** 곳이 있는 줄 하나: 줄 정보, 그 줄의 곳(앞에서부터), 곳 자리를 units 로 짚었는가 */
export interface FoundLine { readonly info: LineInfo; readonly places: readonly FoundPlace[]; readonly sure: boolean }

/** units 의 글자 단위 k 가 든 범위: 곳 [start, end) 와 겹치는 글자 단위들, 없으면(가상의 공백뿐) 그 공백 양옆 글자 */
export function placeGlyphs(units: readonly LineUnit[], start: number, end: number): number[] {
  const hit: number[] = [], beside: number[] = [];
  let pos = 0;
  for (const u of units) {
    const a = pos, len = u.kind === "gap" ? 1 : u.text.length;
    pos += len;
    // 길이가 있는 단위는 겹치면, 빈 대응(길이 0) 글자는 곳 안쪽에 있을 때만(경계의 빈 글자는 어느 곳의 것인지 모른다)
    const inside = len > 0 ? a < end && a + len > start : start < a && a < end;
    if (!inside) continue;
    if (u.kind === "glyph") hit.push(u.k);
    else beside.push(u.before - 1, u.before); // 줄의 글자는 차례가 이어진다 — 공백 앞 글자는 before − 1
  }
  return hit.length > 0 ? hit : beside;
}

/** 줄 하나를 짚는 재료: 단위·글자·바로 선 방향(돌린 줄·세로쓰기면 null — line-group.ts closeLine 과 같은 갈래) */
interface Units { readonly units: readonly LineUnit[]; readonly glyphs: readonly Glyph[]; readonly up: readonly [number, number] | null }

const upOf = (model: PageModel, line: Line): Units["up"] => (line.block === "rotated" || line.block === "vertical" ? null : UPRIGHT[model.deps.rotate]);

/** 줄 번호 → 지금 글을 짚을 units(편집이 받아진 줄은 편집 뒤 읽기의 줄, 아니면 원본 줄). 이은 글이 줄 정보의 글과 다르면 그 줄은 없다 */
function unitsByLine(model: PageModel, edits: readonly LineEditInput[], result: ApplyResult | null, info: LinePageInfo): Map<number, Units> {
  const out = new Map<number, Units>();
  for (const l of model.lines) out.set(l.n, { units: l.units, glyphs: model.read.glyphs, up: upOf(model, l) });
  if (result !== null) {
    const after = groupLines(result.after, model.deps.rotate);
    for (const { i, range } of nowRanges(model, edits, result)) {
      const n = edits[i]!.line, l = after.find((a) => a.first === range[0] && a.last === range[1]);
      if (l === undefined) out.delete(n);
      else out.set(n, { units: l.units, glyphs: result.after.glyphs, up: upOf(model, l) });
    }
  }
  for (const l of info.lines) {
    const u = out.get(l.line);
    if (u !== undefined && u.units.map((x) => (x.kind === "gap" ? " " : x.text)).join("") !== l.text) out.delete(l.line);
  }
  return out;
}

/**
 * 쪽의 곳들(줄 번호 차례, 줄 안은 앞에서부터). only 가 있으면 그 줄만 찾는다. 곳 수가 MAX_FIND_MATCHES 를 넘으면 줄 단위로 자른다 — 넘기 시작하는 줄부터
 * 버리고 truncated(한 줄의 곳은 함께 바뀌므로 줄의 일부 곳만 싣지 않는다 — D14). edits 는 줄 번호 차례(computeLines 와 같은 차례)
 */
export function findPlaces(
  model: PageModel, edits: readonly LineEditInput[], result: ApplyResult | null, info: LinePageInfo, query: string, onlyLine?: number,
): { readonly lines: FoundLine[]; readonly truncated: boolean } {
  const byLine = unitsByLine(model, edits, result, info);
  const lines: FoundLine[] = [];
  let count = 0;
  for (const l of info.lines) {
    if (onlyLine !== undefined && l.line !== onlyLine) continue;
    const found: LinePlace[] = findInLine(l.text, query);
    if (found.length === 0) continue;
    if (count + found.length > MAX_FIND_MATCHES) return { lines, truncated: true };
    count += found.length;
    const u = byLine.get(l.line);
    const boxOf = (s: number, e: number): Box => {
      const ks = u === undefined ? [] : placeGlyphs(u.units, s, e);
      return ks.length === 0 ? l.box : glyphsBox(ks.map((k) => u!.glyphs[k]!), u!.up);
    };
    lines.push({ info: l, places: found.map(([s, e]) => ({ line: l.line, start: s, end: e, box: boxOf(s, e) })), sure: u !== undefined });
  }
  return { lines, truncated: false };
}
