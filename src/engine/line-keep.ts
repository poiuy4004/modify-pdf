// 원점 유지 구간의 패치(스펙 6.2 — 계획 D15): 같은 사전이면 코드 바이트만, 폭 차가 남으면 그 글자 뒤에 TJ 조정값, 다른 사전이면 그 자리에서만
// 폰트를 바꿨다 되돌린다. 바뀌지 않은 글자의 바이트는 다시 적지 않는다 — 조각을 가르는 자리에는 구분 글자만 끼워 넣고, 바꾼 글자의 코드 바이트는
// splicePiece(text-show.ts)로만 적는다. 안전하게 적을 수 없는 경우(짝지은 괄호 다시 적기가 가르는 자리를 넘는 등)는 null — 계획기가 다시 놓기로 넘긴다.
import type { PageModel } from "./line-apply.ts";
import type { Glyph, ShowOp } from "./line-glyphs.ts";
import type { Patch } from "./line-patch.ts";
import { hexString, splicePiece, type PieceEdit, type ShowPiece, type ShowString } from "./text-show.ts";
import { unitBytes } from "./line-cmap-table.ts";
import { widthDiff, type Encoded } from "./line-encode.ts";
import { WIDTH_EXACT_UNITS } from "./line-limits.ts";
import { exact, fmt } from "./content-ops.ts";
import { escapeSplitPairs, pdfName, tokenPatch } from "./line-keep-syntax.ts";

export interface KeepChange { readonly target: Glyph; readonly to: Encoded }

/** 코드 바이트만 바꾸는 패치(splicePiece 가 낸 것 — 조각의 구조를 바꾸지 않는다). 겹침 판정(applyLineEdits)이 쓴다 */
const codeOnly = new WeakSet<Patch>();
export const isCodePatch = (p: Patch): boolean => codeOnly.has(p);

const ascii = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0));
const insert = (at: number, s: string): Patch => ({ start: at, end: at, bytes: ascii(s) });

/** 바꿀 글자 하나: 조각 data 의 [first, end), 폭 차 d, 갈래(code: 바이트만, adjust: 바이트 + 조정값, switch: 다른 사전) */
interface Item { readonly change: KeepChange; readonly piece: number; readonly first: number; readonly end: number; readonly d: number; readonly kind: "code" | "adjust" | "switch" }
/** 다른 사전으로 바꾸는 이웃한 글자들(한 조각 안, 같은 새 사전) — 한 번 바꿨다 되돌린다 */
interface Run { readonly items: Item[]; readonly piece: number; readonly from: number; readonly to: number }

function itemOf(pieces: readonly ShowPiece[], change: KeepChange): Item | null {
  const g = change.target, piece = pieces[g.piece];
  if (piece === undefined || piece.kind !== "string" || g.offset + g.unit.bytes > piece.data.length) return null;
  const d = widthDiff(g, change.to);
  if (!Number.isFinite(d)) return null;
  const same = change.to.font === g.font;
  if (!same && g.fontName === null) return null; // 되돌릴 이름이 없다(폼 안 — 계획기가 먼저 막는다)
  // 요약 첫 갈래: 같은 사전·같은 코드 길이·폭 같음. 코드 길이가 다르면 둘째 갈래(그 글자 뒤에서 가르고 조정값 — 폭이 같으면 0)
  const kind = !same ? "switch" : Math.abs(d) <= WIDTH_EXACT_UNITS && change.to.unit.bytes === g.unit.bytes ? "code" : "adjust";
  return { change, piece: g.piece, first: g.offset, end: g.offset + g.unit.bytes, d, kind };
}

function runsOf(items: readonly Item[]): Run[] {
  const runs: Run[] = [];
  for (const it of items) {
    if (it.kind !== "switch") continue;
    const last = runs[runs.length - 1];
    if (last !== undefined && last.piece === it.piece && last.to === it.first && last.items[0]!.change.to.fontName === it.change.to.fontName) {
      runs[runs.length - 1] = { ...last, items: [...last.items, it], to: it.end };
    } else runs.push({ items: [it], piece: it.piece, from: it.first, to: it.end });
  }
  return runs;
}

/** 다른 사전으로 바꾸는 한 덩어리: 앞 부분을 닫고 → 새 폰트로 찍고 → 원래 폰트로 되돌리고 → 뒤 부분을 다시 연다(앞·뒤가 비면 그 찍기는 적지 않는다) */
function switchPatch(show: ShowOp, pieces: readonly ShowPiece[], run: Run, tj: boolean): Patch | null {
  const piece = pieces[run.piece] as ShowString;
  const head = run.items[0]!.change.target, size = exact(head.state.size);
  const back = pdfName(head.fontName!), into = pdfName(run.items[0]!.change.to.fontName);
  if (back === null || into === null) return null;
  const codes = run.items.map((it) => [String.fromCharCode(...hexString(unitBytes(it.change.to.unit))), ...(Math.abs(it.d) > WIDTH_EXACT_UNITS ? [fmt(it.d)] : [])].join(" "));
  const preEmpty = run.piece === 0 && run.from === 0;
  const postEmpty = run.piece === pieces.length - 1 && run.to === piece.data.length;
  const [close, open] = piece.hex ? [">", "<"] : [")", "("];
  const middle = `${into} ${size} Tf [${codes.join(" ")}] TJ ${back} ${size} Tf`;
  const text = (preEmpty ? "" : tj ? `${close}] TJ ` : `${close} Tj `) + middle + (postEmpty ? "" : tj ? ` [${open}` : ` ${open}`);
  const start = preEmpty ? show.start : piece.at[2 * run.from]!;
  const end = postEmpty ? show.end : piece.at[2 * run.to - 1]!;
  return { start, end, bytes: ascii(text) };
}

/**
 * 바이트만·조정값 글자의 코드 바이트(조정자 판정 — 수정 1): 바뀌지 않은 글자의 바이트는 다시 적지 않는다. 그래서 편집마다 splicePiece 를 따로
 * 부르고, **맞닿은 편집**(사이에 바뀌지 않은 데이터 바이트가 없음)과 **따로 낸 패치가 겹치거나 맞닿는 편집**(짝 괄호 넓히기·뒤 바이트 다시 적기)만
 * 한 번에 넘긴다 — splicePiece 는 따로 부른 맞닿은 패치를 함께 적용하면 틀릴 수 있다고 한다. 가르는 자리(cuts)를 넘어 합치지는 않는다(넘으면
 * 패치가 구분 글자와 겹쳐 disjoint 가 거절)
 */
function codePatches(pieces: readonly ShowPiece[], items: readonly Item[], cuts: ReadonlyMap<number, readonly number[]>): Patch[] {
  const groups = new Map<string, { piece: ShowString; edits: PieceEdit[] }>();
  for (const it of items) {
    if (it.kind === "switch") continue;
    const piece = pieces[it.piece] as ShowString;
    const zone = (cuts.get(it.piece) ?? []).filter((c) => c <= it.first).length;
    const key = `${it.piece}:${zone}`;
    const group = groups.get(key) ?? { piece, edits: [] };
    group.edits.push({ from: it.first, to: it.end, values: unitBytes(it.change.to.unit) });
    groups.set(key, group);
  }
  return [...groups.values()].flatMap(({ piece, edits }) => splitSplices(piece, edits));
}

/** 한 덩어리의 편집들을 맞닿음·패치 겹침으로 묶어 묶음마다 splicePiece 한 번(과제 8 의 다시 놓기도 쓴다) */
export function splitSplices(piece: ShowString, edits: readonly PieceEdit[]): Patch[] {
  const sorted = [...edits].sort((a, b) => a.from - b.from);
  let clusters: PieceEdit[][] = [];
  for (const e of sorted) {
    const last = clusters[clusters.length - 1];
    if (last !== undefined && last[last.length - 1]!.to === e.from) last.push(e);
    else clusters.push([e]);
  }
  for (;;) {
    const patches = clusters.map((c) => splicePiece(piece, c));
    const i = patches.findIndex((p, n) => n > 0 && patches[n - 1]!.end >= p.start);
    if (i < 0) {
      for (const p of patches) codeOnly.add(p);
      return patches;
    }
    clusters = [...clusters.slice(0, i - 1), [...clusters[i - 1]!, ...clusters[i]!], ...clusters.slice(i + 1)];
  }
}

/** 패치들이 겹치지 않는가(맞닿음·같은 자리의 끼워 넣기는 괜찮다 — 받은 차례로 적용된다). 과제 8 의 다시 놓기도 쓴다 */
export function disjoint(patches: readonly Patch[]): boolean {
  const sorted = [...patches].sort((a, b) => a.start - b.start || a.end - b.end);
  let last = -Infinity;
  for (const p of sorted) {
    if (p.start < last) return false;
    last = Math.max(last, p.end);
  }
  return true;
}

/** 찍기 명령 하나의 바뀌는 글자들 → 패치들. 안전하게 적을 수 없으면 null */
function showPatches(content: Uint8Array, show: ShowOp, changes: readonly KeepChange[]): Patch[] | null {
  if (show.op !== "Tj" && show.op !== "TJ") return null;
  const pieces = show.pieces;
  const items: Item[] = [];
  for (const c of [...changes].sort((a, b) => a.target.k - b.target.k)) {
    const it = itemOf(pieces, c);
    if (it === null) return null;
    items.push(it);
  }
  const tj = show.op === "TJ" || items.some((it) => it.kind === "adjust");
  const runs = runsOf(items);
  const patches: Patch[] = [];
  const cuts = new Map<number, number[]>();
  const cut = (piece: number, at: number): void => void cuts.set(piece, [...(cuts.get(piece) ?? []), at]);
  /** 낱말 패치(조정값·다른 사전 글·[ ]·TJ)는 앞뒤 낱말과 붙지 않게 적는다(과제 8 수정 1 — tokenPatch) */
  const tok = (p: Patch): Patch => tokenPatch(content, p.start, p.end, String.fromCharCode(...p.bytes));
  for (const it of items) {
    if (it.kind !== "adjust") continue;
    const piece = pieces[it.piece] as ShowString;
    if (it.end < piece.data.length) {
      cut(it.piece, it.end);
      patches.push(tok(insert(piece.at[2 * it.end - 1]!, piece.hex ? `> ${fmt(it.d)} <` : `) ${fmt(it.d)} (`)));
    } else patches.push(tok(insert(piece.end, ` ${fmt(it.d)}`)));
  }
  for (const run of runs) {
    const p = switchPatch(show, pieces, run, tj);
    if (p === null) return null;
    patches.push(tok(p));
    cut(run.piece, run.from);
    cut(run.piece, run.to);
  }
  const converted = convertPatches(content, show, pieces, runs, tj);
  if (converted === null) return null;
  patches.push(...converted.map(tok), ...escapeSplitPairs(content, pieces, cuts, runs));
  try {
    patches.push(...codePatches(pieces, items, cuts));
  } catch (e) {
    if (e instanceof RangeError) return null; // splicePiece 가 받지 않는 편집(겹침 등)
    throw e;
  }
  return disjoint(patches) ? patches : null;
}

/** Tj 를 TJ 로: 피연산자를 [ ] 로 감싸고 연산자 낱말을 바꾼다(다른 사전 덩어리가 명령의 머리·꼬리를 이미 덮으면 그 쪽은 건너뛴다) */
function convertPatches(content: Uint8Array, show: ShowOp, pieces: readonly ShowPiece[], runs: readonly Run[], tj: boolean): Patch[] | null {
  if (show.op === "TJ" || !tj) return [];
  if (content[show.end - 2] !== 0x54 || content[show.end - 1] !== 0x6a) return null; // "Tj"
  const piece = pieces[0] as ShowString;
  const coversHead = runs.some((r) => r.piece === 0 && r.from === 0);
  const coversTail = runs.some((r) => r.piece === pieces.length - 1 && r.to === piece.data.length);
  const out: Patch[] = [];
  if (!coversHead) out.push(insert(piece.start, "["));
  if (!coversTail) out.push(insert(piece.end, "]"), { start: show.end - 2, end: show.end, bytes: ascii("TJ") });
  return out;
}

/**
 * 원점 유지 구간들의 패치(쪽 수준 글자만). 바뀐 글자가 든 찍기 명령마다 한 번에 만든다. 안전하게 적을 수 없으면 null.
 * 돌려준 패치는 자리 차례(같은 자리의 끼워 넣기는 만든 차례 — 조정값이 닫는 ] 보다 앞)
 */
export function keepPatchesAll(model: PageModel, changes: readonly KeepChange[]): Patch[] | null {
  const byShow = new Map<number, KeepChange[]>();
  for (const c of changes) {
    if (c.target.show < 0 || c.target.inForm) return null;
    byShow.set(c.target.show, [...(byShow.get(c.target.show) ?? []), c]);
  }
  const out: Patch[] = [];
  for (const [s, list] of byShow) {
    const show = model.read.shows[s];
    const patches = show === undefined ? null : showPatches(model.content, show, list);
    if (patches === null) return null;
    out.push(...patches);
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

/** 원점 유지 구간의 패치: 같은 사전이면 코드 바이트, 다른 사전이면 폰트를 바꿨다 되돌림. 남는 폭 차는 조정값으로 지운다(D15). 적을 수 없으면 RangeError */
export function keepPatches(model: PageModel, target: Glyph, to: Encoded): Patch[] {
  const patches = keepPatchesAll(model, [{ target, to }]);
  if (patches === null) throw new RangeError("이 글자는 원점을 지키며 바꿔 적을 수 없습니다");
  return patches;
}
