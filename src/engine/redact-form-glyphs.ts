// 폼 안 글자의 판정 상자(5단계 B2 과제 8a — 계획 D33, 개정 1 I13): 쪽 읽기에서 행렬을 모르던 폼 안 글자(inForm)를 폼 호출 읽기(redact-form-read.ts)의
// 같은 글자와 짝지어, 호출 읽기의 행렬로 셈한 판정(redact-glyphs.ts judgeOf — 가리기 계획이 쓰는 바로 그 판정)을 낸다. 줄 정보(redact-lines.ts)가
// 폼 안 글자의 걸침을 계획과 같게 보려고 쓴다.
// 짝짓기: 폼을 펼친 글자는 읽는 쪽의 글자 목록에 이어진 한 덩어리로 들고(읽기가 차례대로 펼친다), 따로 읽은 호출의 글자 목록(자기 글자 + 안쪽 폼 글자)과
// 수·차례가 같다(과제 7 의 맞춤 확인 — 자기 글자, 안쪽은 그 호출의 맞춤 확인). 그래서 읽는 쪽의 폼 안 글자들을 호출 차례로 그 호출 글자 수만큼씩 나눠 준다.
// 수가 어긋나면 null(부르는 쪽은 "판정을 얻지 못함"으로 막는다).
import type { Box } from "../core/coords.ts";
import { boundsOf } from "../core/redact-geometry.ts";
import type { Glyph, PageRead } from "./line-glyphs.ts";
import { GlyphFrames } from "./line-glyph-frames.ts";
import { judgeOf, type GlyphJudge } from "./redact-glyphs.ts";
import type { FormCall } from "./redact-form-read.ts";

/** 판정의 경계 상자(넓이 0 이면 선분의 두 끝을 감싼 상자) */
export const judgeBox = (j: GlyphJudge): Box => j.box ?? boundsOf([j.segment[0], j.segment[1]]);

const inFormOf = (g: Glyph): boolean => g.inForm || g.show < 0;

/** 호출 차례(부모가 아이보다 앞)로 부모 → 아이들 */
export function childrenOf(calls: readonly FormCall[]): Map<number, FormCall[]> {
  const out = new Map<number, FormCall[]>();
  for (const c of calls) out.set(c.parent, [...(out.get(c.parent) ?? []), c]);
  return out;
}

/** 읽는 쪽 글자 자리 at(그 쪽 차례의 쪽 글자 k)들을 아이 호출들에 나눠 주며 판정을 채운다. 수가 어긋나면 false */
function assign(at: readonly number[], kids: readonly FormCall[], children: Map<number, FormCall[]>, out: Map<number, GlyphJudge>): boolean {
  let next = 0;
  for (const call of kids) {
    const mine = at.slice(next, next + call.read.glyphs.length);
    next += call.read.glyphs.length;
    if (mine.length !== call.read.glyphs.length) return false;
    const frames = new GlyphFrames(call.read);
    const nested: number[] = [];
    call.read.glyphs.forEach((g, i) => {
      if (inFormOf(g)) nested.push(mine[i]!);
      else out.set(mine[i]!, judgeOf(g, frames.inkFrame(g)));
    });
    if (!assign(nested, children.get(call.id) ?? [], children, out)) return false;
  }
  return next === at.length;
}

/** 쪽 읽기(pageRead — 그 쪽 내용을 읽은 것)의 폼 안 글자 k → 판정. calls 는 같은 쪽의 호출 나무. 짝이 어긋나면 null */
export function formGlyphJudges(pageRead: PageRead, calls: readonly FormCall[]): ReadonlyMap<number, GlyphJudge> | null {
  const out = new Map<number, GlyphJudge>();
  const at = pageRead.glyphs.filter(inFormOf).map((g) => g.k);
  const children = childrenOf(calls);
  return assign(at, children.get(0) ?? [], children, out) ? out : null;
}
