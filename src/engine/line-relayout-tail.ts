// 다시 놓기의 꼬리(과제 8): 첫 다시 놓기 구간부터 줄 끝까지를 내용 차례의 요소 열로 편다 — 살아남은 글자, 지운 글자, 새 글자(어느 조각의
// 어느 자리에 넣는지), 가상의 공백. 새 글자의 자리: 지우는 글자가 있는 구간은 i 번째 새 글자를 i 번째 지운 글자 자리에(남는 새 글자는 마지막 지운
// 글자 뒤에), 지우는 글자가 없는 구간은 왼쪽 글자 뒤에(줄 맨 앞이면 오른쪽 글자 앞에). 그 자리에서 실제로 찍힐 상태로 전진을 셈한다.
import type { PageModel } from "./line-apply.ts";
import type { Glyph } from "./line-glyphs.ts";
import type { Line, LineUnit } from "./line-group.ts";
import type { Segment } from "./line-diff.ts";
import type { Encoded } from "./line-encode.ts";
import { encodedKey } from "./line-plan.ts";

/** 새 글자를 넣는 자리: 글자 at 이 든 조각의 데이터 자리 offset(그 앞에 넣는다), 같은 자리의 j 번째 */
export interface Site { readonly at: Glyph; readonly offset: number; readonly j: number }
export type Elem =
  | { readonly kind: "keep"; readonly g: Glyph }
  | { readonly kind: "del"; readonly g: Glyph }
  | { readonly kind: "new"; readonly char: string; readonly enc: Encoded; readonly base: Glyph; readonly site: Site; readonly adv: number }
  /** 가상의 공백: 살아남은 것(width = 원래 틈)과 새로 친 것(width = null — 규칙이 정한다) */
  | { readonly kind: "space"; readonly width: number | null }
  /** 지운 가상의 공백 */
  | { readonly kind: "unspace" };

export interface Tail {
  readonly elems: readonly Elem[];
  /** 꼬리 앞의 마지막 원본 글자(없으면 null) */
  readonly prev: Glyph | null;
  /** 꼬리의 첫 원본 글자(없으면 null — 줄 끝에 넣기만 한 경우) */
  readonly firstK: number | null;
}

/** 새 글자가 실제로 찍힐 자리의 상태로 전진(진행 방향 pt): ((w/1000)·size + Tc + 공백이면 Tw)·Tz·행렬 배율. 셀 수 없으면 null */
export function newAdvance(at: Glyph, enc: Encoded): number | null {
  const st = at.state;
  if (!(st.size > 0 && st.hScale > 0 && at.unitPt > 0)) return null;
  const tw = enc.font.isSpace(enc.unit) ? st.tw : 0;
  return (enc.width + ((st.tc + tw) * 1000) / st.size) * at.unitPt;
}

const glyphOf = (model: PageModel, u: LineUnit | undefined): Glyph | null => (u !== undefined && u.kind === "glyph" ? model.read.glyphs[u.k]! : null);

/** 꼬리를 편다. 새 글자의 전진을 셀 수 없으면 null */
export function tailOf(model: PageModel, line: Line, segments: readonly Segment[], from: number, encoded: ReadonlyMap<string, Encoded | "gap">): Tail | null {
  const units = line.units, elems: Elem[] = [], counts = new Map<string, number>();
  const site = (at: Glyph, offset: number): Site => {
    const key = `${at.show}:${at.piece}:${offset}`, j = counts.get(key) ?? 0;
    counts.set(key, j + 1);
    return { at, offset, j };
  };
  const leftGlyph = (i: number): Glyph | null => {
    for (let n = i - 1; n >= 0; n--) if (units[n]!.kind === "glyph") return glyphOf(model, units[n]);
    return null;
  };
  // 꼬리 바로 앞의 살아남은 가상의 공백도 꼬리에 든다(보강 3): 빠뜨리면 그 틈이 사라지고 새 글자가 간격 규칙의 틈으로 붙는다
  let start = segments[from]!.at;
  while (start > 0 && units[start - 1]!.kind === "gap") start--;
  let u = start;
  for (let si = from; si <= segments.length; si++) {
    const s = segments[si];
    for (; u < (s?.at ?? units.length); u++) elems.push(units[u]!.kind === "gap" ? { kind: "space", width: (units[u] as { width: number }).width } : { kind: "keep", g: glyphOf(model, units[u])! });
    if (s === undefined) break;
    const dead = units.slice(s.at, s.at + s.del);
    const gone = dead.map((x) => glyphOf(model, x)).filter((g): g is Glyph => g !== null);
    const right = units.slice(s.at).map((x) => glyphOf(model, x)).find((g) => g !== null) ?? null;
    const left = leftGlyph(s.at);
    const base = (i: number): Glyph => (s.del === s.ins.length && gone.length === s.del ? gone[i]! : left ?? right!);
    const placeOf = (i: number): { at: Glyph; offset: number } =>
      i < gone.length ? { at: gone[i]!, offset: gone[i]!.offset } : gone.length > 0 ? { at: gone.at(-1)!, offset: gone.at(-1)!.offset + gone.at(-1)!.unit.bytes }
        : left !== null ? { at: left, offset: left.offset + left.unit.bytes } : { at: right!, offset: right!.offset };
    // 내용 차례: 지우는 단위를 차례로 — i 번째 지운 글자 앞에 i 번째 새 글자, 남는 새 글자는 끝에
    const put = (i: number): boolean => {
      const enc = encoded.get(encodedKey(si, i));
      if (enc === undefined) return false;
      if (enc === "gap") return elems.push({ kind: "space", width: null }) > 0;
      const p = placeOf(i), adv = newAdvance(p.at, enc);
      return adv !== null && elems.push({ kind: "new", char: s.ins[i]!, enc, base: base(i), site: site(p.at, p.offset), adv }) > 0;
    };
    let gi = 0;
    for (const x of dead) {
      if (x.kind === "gap") {
        elems.push({ kind: "unspace" });
        continue;
      }
      if (gi < s.ins.length && !put(gi)) return null;
      elems.push({ kind: "del", g: gone[gi++]! });
    }
    for (let i = gone.length; i < s.ins.length; i++) if (!put(i)) return null;
    u = s.at + s.del;
  }
  const first = units.slice(start).find((x) => x.kind === "glyph");
  return { elems, prev: leftGlyph(start), firstK: first !== undefined && first.kind === "glyph" ? first.k : null };
}
