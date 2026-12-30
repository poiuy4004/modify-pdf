// 가리기의 주석 판정(5단계 B1 과제 5 — 계획 D12, 개정 1 M7): 쪽 /Annots 의 항목마다 겹침을 판정할 상자들(사용자 공간)을 낸다.
// /Rect 를 읽지 못하면 모든 곳(겹친 것으로 보고 뺀다). NoRotate(/F 의 16) 주석은 쪽을 돌려 보여도 똑바로 서도록 /Rect 의 왼쪽 위 꼭짓점을
// 축으로 돌아 보이므로, 그 돌린 상자도 넣는다 — 돌리는 방향을 따지지 않고 +R·−R 둘 다(넓힐수록 안전). 회전을 모르면 90·180·270 모두.
import { PDFDict, PDFName, PDFNumber, PDFRef, type PDFArray, type PDFContext } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { boundsOf, EVERYWHERE } from "../core/redact-geometry.ts";
import { rectOf } from "./line-shelf.ts";

/** 주석 하나: ref 가 null 이면 직접 사전(/Annots 에서 ref 로 뺄 수 없다 — 겹치면 부르는 쪽이 그 영역을 막는다) */
export interface AnnotEntry {
  readonly ref: PDFRef | null;
  readonly boxes: readonly Box[];
}

const NO_ROTATE = 16;
/** 90°의 배수 회전(반시계)의 cos·sin — 부동소수 오차 없이 */
const TURN: Readonly<Record<number, readonly [number, number]>> = { 90: [0, 1], 180: [-1, 0], 270: [0, -1] };

/** 넣을 회전들: 0 이면 없음, 90 의 배수면 ±R, 모르거나 배수가 아니면 셋 모두 */
function turnsOf(rotation: number | undefined): readonly number[] {
  if (rotation === undefined || !Number.isFinite(rotation) || rotation % 90 !== 0) return [90, 180, 270];
  const r = ((rotation % 360) + 360) % 360;
  return r === 0 ? [] : [...new Set([r, 360 - r])];
}

/** rect 를 왼쪽 위 꼭짓점 (x0, y1) 둘레로 deg 만큼 돌린 경계 상자 */
function turned(rect: Box, deg: number): Box {
  const [c, s] = TURN[deg]!;
  const [x0, y0, x1, y1] = rect;
  const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]] as const;
  return boundsOf(corners.map(([x, y]) => ({ x: x0 + (x - x0) * c - (y - y1) * s, y: y1 + (x - x0) * s + (y - y1) * c })));
}

/** 주석 사전의 판정 상자들 */
function boxesOf(dict: PDFDict, rotation: number | undefined): Box[] {
  const rect = rectOf(dict);
  if (rect === null) return [EVERYWHERE];
  const flags = dict.lookup(PDFName.of("F"));
  const noRotate = flags instanceof PDFNumber && (Math.trunc(flags.asNumber()) & NO_ROTATE) !== 0;
  return noRotate ? [rect, ...turnsOf(rotation).map((d) => turned(rect, d))] : [rect];
}

/**
 * 쪽 /Annots 의 항목들(차례 그대로). 사전이 아닌 직접 값(null 등)은 그리지 않으므로 건너뛴다. ref 인데 사전으로 풀리지 않거나
 * 읽다 던지면 모든 곳(겹친 것으로 — /Annots 에서 빼도 해가 없다)
 */
export function annotEntries(ctx: PDFContext, annots: PDFArray | undefined, rotation?: number): AnnotEntry[] {
  const out: AnnotEntry[] = [];
  for (let i = 0; i < (annots?.size() ?? 0); i++) {
    const raw = annots!.get(i);
    const ref = raw instanceof PDFRef ? raw : null;
    try {
      const dict = ctx.lookup(raw);
      if (dict instanceof PDFDict) out.push({ ref, boxes: boxesOf(dict, rotation) });
      else if (ref !== null) out.push({ ref, boxes: [EVERYWHERE] });
    } catch {
      if (ref !== null) out.push({ ref, boxes: [EVERYWHERE] });
    }
  }
  return out;
}
