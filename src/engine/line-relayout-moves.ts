// 다시 놓기의 자리 명령 패치(과제 8): 진행 방향 이동 v(pt)를 피연산자 단위로 바꿔 적는다.
// Td·TD 의 tx·ty 는 줄 시작 행렬 Tlm 의 글자 공간 → (Tlm·CTM 선형 부분)을 거쳐 사용자 공간이 되므로 (Δtx, Δty) = v·(Tlm·CTM)⁻¹.
// Tm 의 e·f 는 CTM 만 거치므로 (Δe, Δf) = v·CTM⁻¹. TD 는 TL 을 −ty 로 바꾸므로 ty 를 고쳐야 하면(바로 선 줄에서는 일어나지 않는다) 다시 놓지 않는다.
// T*·'·" 앞에는 되돌리는 `Δtx Δty Td` 를 끼운다. 숫자는 opNumber(fmt, 넘치면 exact).
import type { PageRotation } from "./line-group.ts";
import type { Patch } from "./line-patch.ts";
import type { MoveFix } from "./line-relayout-sim.ts";
import { solve, upOf } from "./line-relayout-geom.ts";
import { opNumber } from "./line-relayout-num.ts";
import { readNumberToken } from "./content-lexer.ts";
import { tokenPatch } from "./line-keep-syntax.ts";
import { RELAYOUT_EPS_PT } from "./line-limits.ts";


/** 자리 명령 하나의 패치. 적을 수 없으면(피연산자 꼴이 다름·뒤집을 수 없는 행렬·TD 의 ty 를 고쳐야 함) null */
export function movePatches(content: Uint8Array, rotate: PageRotation, fix: MoveFix, insertBefore: boolean): Patch[] | null {
  const [u0, u1] = upOf(rotate);
  const d = solve([fix.v * u0, fix.v * u1], fix.frame);
  if (d === null) return null;
  const [a, b, c, dd] = fix.frame;
  const sx = Math.hypot(a, b), sy = Math.hypot(c, dd);
  const tiny = (x: number, scale: number): boolean => Math.abs(x) * scale <= RELAYOUT_EPS_PT;
  if (insertBefore) {
    const ty = tiny(d[1], sy) ? 0 : d[1];
    return [tokenPatch(content, fix.move.start, fix.move.start, `${opNumber(d[0], sx)} ${opNumber(ty, sy)} Td`)]; // 앞뒤 낱말과 붙지 않게(tokenPatch)
  }
  const op = fix.move.op, at = fix.move.at;
  const [ix, iy] = op === "Tm" ? [4, 5] : [0, 1];
  if ((op === "Tm" ? at.length !== 6 : at.length !== 2) || (op !== "Td" && op !== "TD" && op !== "Tm")) return null;
  if (op === "TD" && !tiny(d[1], sy)) return null;
  const out: Patch[] = [];
  for (const [i, delta, scale] of [[ix, d[0], sx], [iy, d[1], sy]] as const) {
    if (tiny(delta, scale)) continue;
    const [s, e] = at[i]!, token = readNumberToken({ bytes: content, pos: s }); // 읽기와 같은 규칙(pdf.js)의 값
    if (token === null || token === "bad" || token.length !== e - s) return null;
    out.push(tokenPatch(content, s, e, opNumber(token.value + delta, scale)));
  }
  return out;
}
