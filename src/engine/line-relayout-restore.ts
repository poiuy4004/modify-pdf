// 줄 끝에서 되돌리기(과제 8 — 계획 D16)와 꼬리의 명령 훑기. 줄의 마지막 글자 K 뒤에서:
// - 펜: 같은 글자 묶음에서 자리 명령 없이 다음(다른 줄) 쪽 수준 글자가 이어 찍히면, K 바로 뒤에 펜 차를 지우는 TJ 숫자를 넣는다.
// - 줄 시작 행렬: 줄 안에서 옮긴 양(carry)이 있으면, K 뒤 첫 자리 명령이 Td·TD 면 그 피연산자에서 빼고, T*·'·" 면 그 앞에 되돌리는 Td 를 끼운다.
//   Tm·ET(또는 자리 명령 없음)면 아무것도 하지 않는다.
// 꼬리와 되돌림 범위 안의 명령은 아는 것만 받는다(q·Q·cm·T*·'·"·모르는 낱말 → 다시 놓지 않는다 — 까닭은 걸린 연산자로 돌려준다).
// 글자 묶음 경계(ET…BT)는 그 사이가 BETWEEN 의 명령뿐일 때만 건넌다(과제 8 보강·보강 2).
import type { PageModel } from "./line-apply.ts";
import type { Line } from "./line-group.ts";
import type { ShowString } from "./text-show.ts";
import type { Walk, MoveFix } from "./line-relayout-sim.ts";
import { frameOfShow } from "./line-relayout-geom.ts";
import { iterateContentOps } from "./content-tokens.ts";
import { RELAYOUT_EPS_PT } from "./line-limits.ts";

export interface Restore {
  /** K 바로 뒤에 펜 차를 지우는 숫자가 필요한가 */
  readonly pen: boolean;
  /** 피연산자를 고칠 Td·TD */
  readonly move: MoveFix | null;
  /** 그 앞에 Td 를 끼울 T*·'·" */
  readonly before: MoveFix | null;
  /** 훑을 범위의 끝(바이트) */
  readonly end: number;
}

/** 줄 끝 되돌리기에 필요한 것 */
export function restoreOf(model: PageModel, line: Line, w: Walk): Restore {
  const glyphs = model.read.glyphs, shows = model.read.shows, K = glyphs[line.last]!, op = shows[K.show]!;
  const piece = op.pieces[K.piece] as ShowString;
  const kEnd = piece.at[2 * (K.offset + K.unit.bytes) - 1]!;
  const next = model.read.moves.find((m) => m.start > kEnd) ?? null;
  let N = null;
  for (let k = line.last + 1; k < glyphs.length && N === null; k++) if (!glyphs[k]!.inForm) N = glyphs[k]!;
  const nAt = N === null ? Infinity : (shows[N.show]!.pieces[N.piece] as ShowString).at[2 * N.offset]!;
  const pen = N !== null && nAt < (next?.start ?? Infinity) && shows[N.show]!.block === op.block && Math.abs(w.pen) > RELAYOUT_EPS_PT;
  const relative = next !== null && ["Td", "TD", "T*", "'", "\""].includes(next.op);
  const tlm = relative && Math.abs(w.carry) > RELAYOUT_EPS_PT;
  const fix: MoveFix | null = tlm ? { move: next!, v: -w.carry, frame: frameOfShow(op) } : null;
  const isTd = next?.op === "Td" || next?.op === "TD";
  return {
    pen,
    move: isTd ? fix : null,
    before: isTd ? null : fix,
    end: Math.max(op.end, pen ? shows[N!.show]!.start : 0, tlm ? next!.start : 0),
  };
}

/** 꼬리·되돌림 범위에 있어도 되는 명령: 찍기·Td·TD·Tm, 글자 상태, 색, 그래픽 상태 사전·선 모양, 표시 내용, Do(폼은 바깥 글자 위치를 쓰지 않는다) */
const ALLOWED: ReadonlySet<string> = new Set([
  "Tj", "TJ", "Td", "TD", "Tm", "Tf", "Tc", "Tw", "Tz", "TL", "Ts", "Tr",
  "g", "G", "rg", "RG", "k", "K", "cs", "CS", "sc", "SC", "scn", "SCN", "gs", "ri", "i", "w", "J", "j", "M", "d",
  "BMC", "BDC", "EMC", "MP", "DP", "Do",
]);
/**
 * 글자 묶음 사이(ET 뒤 ~ 다음 BT 앞, 과제 8 보강 2)에 있어도 되는 명령: q·Q·cm, 경로 만들기·칠하기·클립, 선·렌더 상태, 색, 글자 상태, 표시 내용.
 * 새 BT 뒤 첫 자리 명령의 δ 는 그 묶음에서 찍는 명령 자신의 CTM(리더가 찍는 순간에 기록한 값 — line-glyph-show.ts runShow)으로 바꾸므로
 * 사이의 CTM 변화에 기대지 않는다. 그 자리 명령과 찍기 사이에 CTM 이 바뀌면(묶음 안의 cm·q·Q) 안 되는데, 묶음 안에서는 ALLOWED 가
 * cm·q·Q 를 받지 않으므로 지켜진다. 계속 거절: Do·인라인 이미지(BI…EI)·gs·sh·모르는 명령(그리기 결과나 폰트·상태를 알 수 없다)
 */
const BETWEEN: ReadonlySet<string> = new Set([
  "q", "Q", "cm",
  "m", "l", "c", "v", "y", "h", "re", "S", "s", "f", "F", "f*", "B", "B*", "b", "b*", "n", "W", "W*",
  "w", "J", "j", "M", "d", "ri", "i",
  "Tc", "Tw", "Tz", "TL", "Tf", "Ts", "Tr",
  "g", "G", "rg", "RG", "k", "K", "cs", "CS", "sc", "SC", "scn", "SCN",
  "BMC", "BDC", "EMC", "MP", "DP",
]);
/** 범위 안 명령의 갈래: 모두 받는 것이면 null, 아니면 처음 걸린 연산자 낱말. 범위는 글자 묶음 안에서 시작한다 */
export function scanTail(content: Uint8Array, from: number, to: number): string | null {
  let text = true;
  try {
    for (const op of iterateContentOps(content.subarray(from, to))) {
      if (op.op === "BT" || op.op === "ET") {
        if (text !== (op.op === "ET")) return op.op;
        text = op.op === "BT";
      } else if (!(text ? ALLOWED : BETWEEN).has(op.op)) return op.op;
    }
  } catch {
    return "?";
  }
  return null;
}
