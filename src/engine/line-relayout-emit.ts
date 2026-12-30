// 다시 놓기의 바이트 패치 적기(과제 8): 명령·조각마다 모은 일(line-relayout-bytes.ts)을 패치로. 조각을 가르는 자리(숫자·다른 사전 덩어리)가
// 데이터 자리를 구역으로 나누고, 구역마다 splicePiece 를 따로 부른다(가르는 자리를 넘어 합치지 않는다 — 과제 7 과 같은 규칙). 가르면서 짝을
// 잃는 괄호는 escapeSplitPairs 로 이스케이프한다. 숫자를 끼우는 Tj 는 TJ 로 바꾼다. 같은 자리의 끼워 넣기는 논리 차례(열쇠)대로 늘어놓는다.
import type { ShowOp } from "./line-glyphs.ts";
import type { Patch } from "./line-patch.ts";
import type { PieceEdit, ShowString } from "./text-show.ts";
import { splitSplices } from "./line-keep.ts";
import { escapeSplitPairs, tokenPatch } from "./line-keep-syntax.ts";
import { before, INF, type OpWork, type PieceWork } from "./line-relayout-bytes.ts";

export interface Keyed { readonly patch: Patch; readonly key: readonly number[] }
/** 낱말 경계를 지켜 끼운다(tokenPatch — 과제 8 수정 1) */
const insert = (content: Uint8Array, at: number, s: string, key: readonly number[]): Keyed => ({ patch: tokenPatch(content, at, at, s), key });

/** 조각 안을 가르는 자리의 원문 자리(조각 밖이면 null): (c, s<0) 바이트 c−1 뒤, (c, ∞) 바이트 c 앞, 그 밖 넣기 자리 */
function rawOf(piece: ShowString, c: number, s: number): number | null {
  const n = piece.data.length;
  if (s < 0) return c > 0 ? piece.at[2 * c - 1]! : null;
  if (s === INF) return c < n ? piece.at[2 * c]! : null;
  return c < n ? piece.at[2 * c]! : piece.end - 1;
}

/** 16진 조각이 한 자리로 끝났는가(splicePiece 가 끝에 넣을 때 마지막 바이트를 다시 적는다 — 그 자리를 가르면 차례가 틀어진다) */
const oddHexEnd = (p: ShowString): boolean => p.hex && p.data.length > 0 && p.at[2 * p.data.length - 1]! - p.at[2 * p.data.length - 2]! === 1;

/** 문자열 조각 하나의 패치. tj = 명령이 TJ 꼴(본래 TJ 이거나 바꿈). 적을 수 없으면 null */
function stringPatches(content: Uint8Array, s: number, pi: number, piece: ShowString, pw: PieceWork, tj: boolean): { out: Keyed[]; splits: number[] } | null {
  const out: Keyed[] = [], splits: { at: readonly [number, number]; c: number }[] = [];
  const [close, open] = piece.hex ? [">", "<"] : [")", "("];
  const n = piece.data.length;
  for (const cut of pw.cuts) {
    const raw = rawOf(piece, cut.c, cut.s);
    if (raw !== null) {
      splits.push({ at: [2 * cut.c, cut.s], c: cut.c });
      out.push(insert(content, raw, `${close} ${cut.n} ${open}`, [s, pi, 2 * cut.c, cut.s]));
    } else if (cut.s < 0) out.push(insert(content, piece.start, ` ${cut.n} `, [s, pi, -INF, 0]));
    else out.push(insert(content, piece.end, ` ${cut.n}`, [s, pi, INF, 0])); // 뒤 숫자와 붙으면 tokenPatch 가 띄운다(검토 C1)
  }
  for (const sw of pw.swaps) {
    splits.push({ at: [2 * sw.c, sw.j], c: sw.c });
    const text = tj ? `${close}] TJ ${sw.middle} [${open}` : `${close} Tj ${sw.middle} ${open}`;
    out.push(insert(content, rawOf(piece, sw.c, sw.j)!, text, [s, pi, 2 * sw.c, sw.j]));
  }
  if (oddHexEnd(piece) && (splits.some((x) => x.c === n) || pw.edits.some((e) => e.edit.from === n && e.edit.to === n))) return null;
  // 구역: 가르는 자리 가운데 열쇠가 편집보다 앞선 것의 수
  const zones = new Map<number, { key: readonly number[]; edits: PieceEdit[] }>();
  for (const e of [...pw.edits].sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1])) {
    const z = splits.filter((x) => before(x.at, e.at)).length;
    const zone = zones.get(z) ?? { key: [s, pi, e.at[0], e.at[1]], edits: [] };
    zone.edits.push(e.edit);
    zones.set(z, zone);
  }
  for (const zone of zones.values()) for (const p of splitSplices(piece, zone.edits)) out.push({ patch: p, key: zone.key });
  return { out, splits: splits.map((x) => x.c).filter((c) => c > 0 && c < n) };
}

/** 찍기 명령 하나의 패치(Tj → TJ 바꿈·짝 괄호 이스케이프 포함). '·" 이거나 적을 수 없으면 null */
export function opPatches(content: Uint8Array, s: number, show: ShowOp, op: OpWork): Keyed[] | null {
  if (show.op !== "Tj" && show.op !== "TJ") return null;
  const numbers = [...op.values()].some((pw) => pw.cuts.length > 0);
  const convert = show.op === "Tj" && numbers;
  const out: Keyed[] = [], cuts = new Map<number, number[]>();
  for (const [pi, pw] of op) {
    const piece = show.pieces[pi];
    if (piece === undefined) return null;
    if (piece.kind === "number") {
      if (pw.dropped) out.push({ patch: tokenPatch(content, piece.start, piece.end, ""), key: [s, pi, 0, 0] });
      continue;
    }
    let r: ReturnType<typeof stringPatches>;
    try {
      r = stringPatches(content, s, pi, piece, pw, show.op === "TJ" || convert);
    } catch (e) {
      if (e instanceof RangeError) return null; // splicePiece 가 받지 않는 편집
      throw e;
    }
    if (r === null) return null;
    out.push(...r.out);
    if (r.splits.length > 0) cuts.set(pi, r.splits);
  }
  if (convert) {
    const piece = show.pieces[0]!;
    if (content[show.end - 2] !== 0x54 || content[show.end - 1] !== 0x6a) return null; // "Tj"
    out.push(insert(content, piece.start, "[", [s, -INF, 0, 0]), insert(content, piece.end, "]", [s, INF, 0, 0]));
    out.push({ patch: tokenPatch(content, show.end - 2, show.end, "TJ"), key: [s, INF, INF, 0] });
  }
  for (const p of escapeSplitPairs(content, show.pieces, cuts, [])) out.push({ patch: p, key: [s, 0, 0, 0] });
  return out;
}
