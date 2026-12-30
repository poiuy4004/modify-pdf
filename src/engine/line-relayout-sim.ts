// 다시 놓기의 내용 따라가기(과제 8): 꼬리를 내용 바이트 차례(찍기 명령 → 조각 → 데이터 자리, 사이의 자리 명령)로 걸으며, 고친 내용이 찍을
// 자리와 목표 자리의 차(D = 새 펜 − 원래 펜, 진행 방향 pt)를 따라간다. 차가 생기면 그 요소 바로 앞에서 지운다 — 앞에 아직 쓰이지 않은 자리
// 명령(Td·TD·Tm)이 있으면 그것을 옮기고(줄 시작 행렬에 쌓인 양 carry), 아니면 TJ 숫자를 끼운다. 지운 글자·지운 숫자는 펜을 덜 옮긴다.
// 지울 숫자(요약): 지운 글자 바로 뒤, 지운 가상의 공백 자리의 숫자 — 줄의 마지막 글자 뒤 숫자는 줄 밖이라 둔다.
import type { PageModel } from "./line-apply.ts";
import type { Glyph, MoveOp } from "./line-glyphs.ts";
import type { Line } from "./line-group.ts";
import type { Elem, Tail } from "./line-relayout-tail.ts";
import type { Placement } from "./line-relayout-place.ts";
import { advOf, alongOf, ctmLinear, frameOfShow, posOf, type Linear } from "./line-relayout-geom.ts";
import { RELAYOUT_EPS_PT } from "./line-limits.ts";

/** 자리 명령 하나에 더할 사용자 공간 이동(진행 방향 pt v)과 그것을 피연산자 단위로 바꿀 선형(Td·TD: Tlm·CTM, Tm: CTM) */
export interface MoveFix { readonly move: MoveOp; readonly v: number; readonly frame: Linear }
export interface Walk {
  /** 요소 i(tail.elems 색인) 바로 앞에 끼울 이동(pt) */
  readonly cuts: ReadonlyMap<number, number>;
  /** 지울 숫자 조각: 찍기 명령 색인·조각 색인 */
  readonly drops: readonly (readonly [number, number])[];
  readonly moves: readonly MoveFix[];
  /** 줄 끝의 펜 차(D)와 줄 시작 행렬 차(carry) */
  readonly pen: number;
  readonly carry: number;
}

type Key = readonly [number, number, number, number];
type Ev = { readonly key: Key; readonly elem?: number; readonly num?: readonly [number, number, number]; readonly move?: MoveOp };
const cmp = (a: Key, b: Key): number => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3];

/** 요소의 내용 자리 열쇠: [명령, 조각, 2×데이터 자리(+1 이면 그 바이트), 같은 자리의 차례] */
export function elemKey(e: Elem): Key | null {
  if (e.kind === "keep" || e.kind === "del") return [e.g.show, e.g.piece, 2 * e.g.offset + 1, 0];
  if (e.kind === "new") return [e.site.at.show, e.site.at.piece, 2 * e.site.offset, e.site.j];
  return null;
}

/** 꼬리의 사건들(요소·숫자·자리 명령)을 내용 차례로. 지울 숫자 판정에 쓰는 글자 집합도 받는다 */
function events(model: PageModel, line: Line, tail: Tail, gone: ReadonlySet<number>, gapGone: ReadonlySet<number>): { evs: Ev[]; drops: [number, number][] } | null {
  const shows = model.read.shows, glyphs = model.read.glyphs, K = glyphs[line.last]!;
  const evs: Ev[] = [];
  tail.elems.forEach((e, i) => {
    const key = elemKey(e);
    if (key !== null) evs.push({ key, elem: i });
  });
  if (evs.length === 0) return { evs, drops: [] };
  const first = evs.reduce((a, b) => (cmp(a.key, b.key) <= 0 ? a : b)).key;
  const drops: [number, number][] = [];
  for (let s = first[0]; s <= K.show; s++) {
    const op = shows[s]!;
    op.pieces.forEach((p, pi) => {
      if (p.kind !== "number" || (s === first[0] && pi < first[1]) || (s === K.show && pi > K.piece)) return;
      let a: Glyph | null = null;
      for (let k = op.first; k < op.first + op.count && glyphs[k]!.piece < pi; k++) a = glyphs[k]!;
      const drop = a !== null && a.k >= line.first && a.k < line.last && (gone.has(a.k) || gapGone.has(a.k));
      if (drop) drops.push([s, pi]);
      evs.push({ key: [s, pi, -1, 0], num: [s, p.value, drop ? 1 : 0] });
    });
  }
  for (const m of model.read.moves) {
    if (m.start <= shows[first[0]]!.start || m.start >= shows[K.show]!.start) continue;
    const after = shows.findIndex((op) => op.start > m.start);
    evs.push({ key: [after - 0.5, 0, 0, 0], move: m });
  }
  evs.sort((a, b) => cmp(a.key, b.key));
  return { evs, drops };
}

/** 걷는 동안의 상태: 펜 차 D, 줄 시작 행렬 차 carry, 아직 쓰이지 않은 자리 명령(op = 그 뒤 처음 찍는 명령) */
interface State {
  D: number;
  carry: number;
  pending: { move: MoveOp; v: number; op: number } | null;
  /** 글자 묶음 안인가, 새 묶음(BT) 뒤 아직 자리 명령을 못 봤는가 */
  text: boolean;
  needMove: boolean;
  readonly cuts: Map<number, number>;
  readonly moves: MoveFix[];
}
/** 쓰이지 않은 자리 명령을 닫는다(옮길 양이 있으면 MoveFix 로) */
function close(st: State, shows: PageModel["read"]["shows"]): void {
  const p = st.pending;
  if (p !== null && Math.abs(p.v) > RELAYOUT_EPS_PT) {
    const op = shows[p.op]!;
    st.moves.push({ move: p.move, v: p.v, frame: p.move.op === "Tm" ? ctmLinear(op) : frameOfShow(op) });
  }
  st.pending = null;
}
/** 요소 i 앞의 자리 차 c 를 지운다: 쓰이지 않은 자리 명령이 있으면 그것을, 아니면 숫자 */
function fix(st: State, c: number, i: number, op: number): void {
  if (Math.abs(c) <= RELAYOUT_EPS_PT) return;
  if (st.pending !== null) {
    st.pending.v += c;
    st.pending.op = op;
    st.carry += c;
  } else st.cuts.set(i, c);
}

/**
 * 자리 명령 사건. 묶음 경계(과제 8 보강): ET 에서 묶음을 닫고, BT 는 Tm·Tlm 을 단위 행렬로 되돌리므로 그 뒤 첫 자리 명령(Td·TD·Tm)은
 * CTM 만 거친 절대 자리다 — 펜 차·행렬 차를 0 으로 놓고 그 명령이 다음 글자의 차를 흡수한다. 다시 놓을 수 없으면 까닭
 */
function moveEvent(st: State, move: MoveOp, shows: PageModel["read"]["shows"]): string | null {
  if (move.op === "ET" || move.op === "BT") {
    if (st.text !== (move.op === "ET")) return move.op;
    close(st, shows);
    st.text = move.op === "BT";
    st.needMove = st.text;
    st.D = 0;
    st.carry = 0;
    return null;
  }
  if (!st.text || (move.op !== "Td" && move.op !== "TD" && move.op !== "Tm")) return move.op;
  close(st, shows);
  if (move.op === "Tm") st.carry = 0;
  st.D = st.carry;
  st.pending = { move, v: 0, op: -1 };
  st.needMove = false;
  return null;
}

/** 꼬리를 걸어 고칠 것을 모은다. 다시 놓을 수 없는 꼴(꼬리 안의 T*·'·", 자리 명령 없이 찍는 새 묶음, 셀 수 없는 숫자)이면 그 까닭(글) */
export function walk(model: PageModel, line: Line, tail: Tail, placed: Placement, gone: ReadonlySet<number>, gapGone: ReadonlySet<number>): Walk | string {
  const along = alongOf(model.deps.rotate), shows = model.read.shows;
  const pos = (g: Glyph): number => posOf(along, g), adv = (g: Glyph): number => advOf(along, g);
  const built = events(model, line, tail, gone, gapGone);
  if (built === null) return "events";
  const st: State = { D: 0, carry: 0, pending: null, text: true, needMove: false, cuts: new Map(), moves: [] };
  for (const ev of built.evs) {
    if (ev.move !== undefined) {
      const why = moveEvent(st, ev.move, shows);
      if (why !== null) return why;
    } else if (st.needMove) return "BT-show"; // 새 묶음이 자리 명령 없이 찍는다(원점 = CTM 원점) — 옮길 명령이 없다
    else if (ev.num !== undefined) {
      const [s, value, drop] = ev.num, unit = shows[s]!.count > 0 ? model.read.glyphs[shows[s]!.first]!.unitPt : NaN;
      if (drop === 1) st.D += value * unit;
      if (!Number.isFinite(st.D)) return "number";
    } else {
      const i = ev.elem!, e = tail.elems[i]!, x = placed.xs[i]!;
      if (e.kind === "del") st.D -= adv(e.g);
      else if (e.kind === "keep" || e.kind === "new") {
        const at = e.kind === "keep" ? e.g : e.site.at;
        const P = e.kind === "keep" || e.site.offset === at.offset ? pos(at) : pos(at) + adv(at);
        const c = x - (P + st.D);
        fix(st, c, i, at.show);
        st.D = e.kind === "keep" ? x - P : st.D + (Math.abs(c) > RELAYOUT_EPS_PT ? c : 0) + e.adv;
        close(st, shows);
      }
    }
  }
  close(st, shows);
  return { cuts: st.cuts, drops: built.drops, moves: st.moves, pen: st.D, carry: st.carry };
}
