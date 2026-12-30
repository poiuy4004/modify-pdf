// 서식 줄의 앞·뒤 끼워 넣기(4단계 B 과제 3 — 계획 규칙 3·4): 줄 첫 글자가 찍기 명령의 첫 글자면 명령 앞에, 끝 글자가 명령의 끝 글자면 명령 뒤에
// 끼운다. 아니면 그 명령을 글자 경계에서 갈라 사이에 끼운다 — A 의 switchPatch(line-keep.ts)와 같은 꼴: `(앞) Tj {명령} (뒤) Tj`,
// `[… (앞)] TJ {명령} [(뒤) …] TJ`. 가르기는 문자열 구분자만 더하고 글자의 코드 바이트는 다시 적지 않는다(짝을 잃는 괄호만 `\(`·`\)` 로 —
// escapeSplitPairs, 데이터는 같다). '·" 로 찍힌 글자에서는 가르지 않는다(가르면 줄 옮김이 두 번 된다 — A 의 quote-op 와 같다).
import type { Glyph, PageRead, ShowOp } from "./line-glyphs.ts";
import type { Patch } from "./line-patch.ts";
import { escapeSplitPairs, insertText as insert, tokenPatch } from "./line-keep-syntax.ts";

/** 찍기 명령 show 의 조각 piece 를 데이터 자리 d(그 앞에서 가른다)에서 갈라 ops 를 끼우는 패치. 가를 수 없으면 null */
function cutPatch(show: ShowOp, piece: number, d: number, ops: string): Patch | null {
  const p = show.pieces[piece];
  if (p === undefined || p.kind !== "string") return null;
  const [close, open] = p.hex ? [">", "<"] : [")", "("];
  if (show.op === "Tj") return d > 0 && d < p.data.length ? insert(p.at[2 * d - 1]!, `${close} Tj ${ops} ${open}`) : null;
  if (show.op !== "TJ") return null;
  if (d === 0) return insert(p.start, `] TJ ${ops} [`);
  if (d === p.data.length) return insert(p.end, `] TJ ${ops} [`);
  return d > 0 && d < p.data.length ? insert(p.at[2 * d - 1]!, `${close}] TJ ${ops} [${open}`) : null;
}

/** 줄 앞: 첫 글자 g 앞에 head 를 끼운다(명령의 첫 글자면 명령 앞, 아니면 가른다). 가른 자리는 cuts 에 담는다 */
function before(content: Uint8Array, show: ShowOp, g: Glyph, head: string, cuts: Map<number, number[]>): Patch | null {
  if (g.k === show.first) return tokenPatch(content, show.start, show.start, `${head} `);
  const p = cutPatch(show, g.piece, g.offset, head);
  if (p !== null) cuts.set(g.piece, [...(cuts.get(g.piece) ?? []), g.offset]);
  return p;
}

/** 줄 뒤: 끝 글자 g 뒤에 back 을 끼운다(명령의 끝 글자면 명령 뒤, 아니면 가른다) */
function after(content: Uint8Array, show: ShowOp, g: Glyph, back: string, cuts: Map<number, number[]>): Patch | null {
  if (g.k === show.first + show.count - 1) return tokenPatch(content, show.end, show.end, ` ${back}`);
  const d = g.offset + g.unit.bytes;
  const p = cutPatch(show, g.piece, d, back);
  if (p !== null) cuts.set(g.piece, [...(cuts.get(g.piece) ?? []), d]);
  return p;
}

/**
 * 줄 [first, last] 의 앞에 head, 뒤에 back 을 끼우는 패치(가르기와 짝 잃은 괄호의 이스케이프 포함). 가를 수 없는 자리면 null.
 * 첫 글자와 끝 글자가 한 명령에 들면 그 명령의 가르는 자리를 함께 모아 이스케이프를 한 번에 셈한다
 */
export function edgePatches(content: Uint8Array, read: PageRead, first: number, last: number, head: string, back: string): Patch[] | null {
  const g0 = read.glyphs[first]!, g1 = read.glyphs[last]!;
  const s0 = read.shows[g0.show]!, s1 = read.shows[g1.show]!;
  const cuts0 = new Map<number, number[]>();
  const cuts1 = s1 === s0 ? cuts0 : new Map<number, number[]>();
  const a = before(content, s0, g0, head, cuts0), b = after(content, s1, g1, back, cuts1);
  if (a === null || b === null) return null;
  const escapes = [...escapeSplitPairs(content, s0.pieces, cuts0, []), ...(s1 === s0 ? [] : escapeSplitPairs(content, s1.pieces, cuts1, []))];
  return [a, ...escapes, b];
}
