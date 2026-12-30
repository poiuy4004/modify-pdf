// 다시 놓기의 조각 패치(과제 8 요약 "패치 만들기"): 찍기 명령마다 고칠 것(지울 코드·넣을 코드·끼울 숫자·다른 사전 글자·지울 숫자)을 모은다.
// 조각 데이터 바이트는 splicePiece(line-keep 의 splitSplices — 맞닿지 않은 편집은 따로, 맞닿거나 넓힌 패치가 닿으면 한 번에)로만 적고,
// 숫자는 조각을 가르는 자리(`) n (`)나 조각 밖에 끼운다. 다른 사전 글자는 과제 7 의 "다른 사전" 꼴로 명령을 가른다.
// 자리 열쇠 [2×데이터 자리(+1 이면 그 바이트), 같은 자리의 차례]: 넣기 (2c, j), 바이트 c (2c+1), 숫자 "넣기 j 앞" (2c, j−½)·"바이트 c 앞" (2c, ∞).
import type { PageModel } from "./line-apply.ts";
import type { Line } from "./line-group.ts";
import type { Elem, Tail } from "./line-relayout-tail.ts";
import type { Walk } from "./line-relayout-sim.ts";
import type { Restore } from "./line-relayout-restore.ts";
import type { PieceEdit } from "./text-show.ts";
import { hexString } from "./text-show.ts";
import { unitBytes } from "./line-cmap-table.ts";
import { pdfName } from "./line-keep-syntax.ts";
import { exact } from "./content-ops.ts";
import { tjNumber } from "./line-relayout-num.ts";

export const INF = Number.POSITIVE_INFINITY;
/** 조각 안 자리 열쇠 */
export type At = readonly [number, number];
export const before = (a: At, b: At): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);

/** 조각 하나에서 할 일 */
export interface PieceWork {
  readonly edits: { readonly at: At; readonly edit: PieceEdit }[];
  /** 숫자를 끼우는 자리: 데이터 자리 c, 차례 s(−½ 등), 글 */
  readonly cuts: { readonly c: number; readonly s: number; readonly n: string }[];
  /** 다른 사전 글자 덩어리: 자리 (c, j), 바꿔 찍을 글(Tf … TJ … Tf) 가운데 부분 */
  readonly swaps: { readonly c: number; readonly j: number; readonly middle: string }[];
  dropped: boolean;
}
/** 찍기 명령 하나에서 할 일 */
export type OpWork = Map<number, PieceWork>;

const work = (ops: Map<number, OpWork>, show: number, piece: number): PieceWork => {
  let op = ops.get(show);
  if (op === undefined) ops.set(show, (op = new Map()));
  let w = op.get(piece);
  if (w === undefined) op.set(piece, (w = { edits: [], cuts: [], swaps: [], dropped: false }));
  return w;
};

/** 새 글자가 그 자리 조각의 사전으로 찍히는가(아니면 다른 사전 — 명령을 가른다) */
const sameDict = (e: Elem & { kind: "new" }): boolean => e.enc.font === e.site.at.font;

/** 다른 사전 덩어리의 가운데 글: /새 s Tf [숫자? <코드> …] TJ /원 s Tf. 이름을 적을 수 없으면 null */
function swapMiddle(group: readonly (Elem & { kind: "new" })[], numbers: readonly (string | null)[]): string | null {
  const head = group[0]!, into = pdfName(head.enc.fontName), back = head.site.at.fontName === null ? null : pdfName(head.site.at.fontName);
  if (into === null || back === null) return null;
  const size = exact(head.site.at.state.size);
  const items = group.flatMap((e, i) => [...(numbers[i] === null ? [] : [numbers[i]!]), String.fromCharCode(...hexString(unitBytes(e.enc.unit)))]);
  return `${into} ${size} Tf [${items.join(" ")}] TJ ${back} ${size} Tf`;
}

/** 꼬리의 요소·따라가기 결과 → 명령·조각마다 할 일. 다른 사전 이름을 적을 수 없으면 null */
export function collect(model: PageModel, line: Line, tail: Tail, w: Walk, restore: Restore): Map<number, OpWork> | null {
  const ops = new Map<number, OpWork>();
  const elems = tail.elems;
  for (let i = 0; i < elems.length; i++) {
    const e = elems[i]!, c = w.cuts.get(i);
    if (e.kind === "del") work(ops, e.g.show, e.g.piece).edits.push({ at: [2 * e.g.offset + 1, 0], edit: { from: e.g.offset, to: e.g.offset + e.g.unit.bytes, values: new Uint8Array(0) } });
    else if (e.kind === "keep" && c !== undefined) work(ops, e.g.show, e.g.piece).cuts.push({ c: e.g.offset, s: INF, n: tjNumber(c, e.g.unitPt) });
    else if (e.kind === "new" && sameDict(e)) {
      const pw = work(ops, e.site.at.show, e.site.at.piece);
      pw.edits.push({ at: [2 * e.site.offset, e.site.j], edit: { from: e.site.offset, to: e.site.offset, values: unitBytes(e.enc.unit) } });
      if (c !== undefined) pw.cuts.push({ c: e.site.offset, s: e.site.j - 0.5, n: tjNumber(c, e.site.at.unitPt) });
    } else if (e.kind === "new") {
      // 같은 자리·이어진 차례·같은 새 사전의 다른 사전 글자를 한 덩어리로
      const group = [e];
      for (let n = i + 1; n < elems.length; n++) {
        const f = elems[n]!;
        if (f.kind !== "new" || sameDict(f) || f.enc.font !== e.enc.font || f.site.at !== e.site.at || f.site.offset !== e.site.offset || f.site.j !== e.site.j + group.length) break;
        group.push(f);
      }
      const numbers = group.map((_, g) => (w.cuts.has(i + g) ? tjNumber(w.cuts.get(i + g)!, e.site.at.unitPt) : null));
      const middle = swapMiddle(group, numbers);
      if (middle === null) return null;
      work(ops, e.site.at.show, e.site.at.piece).swaps.push({ c: e.site.offset, j: e.site.j, middle });
      i += group.length - 1;
    }
  }
  for (const [s, p] of w.drops) work(ops, s, p).dropped = true;
  if (restore.pen) {
    const K = model.read.glyphs[line.last]!;
    work(ops, K.show, K.piece).cuts.push({ c: K.offset + K.unit.bytes, s: INF, n: tjNumber(-w.pen, K.unitPt) });
  }
  return ops;
}
