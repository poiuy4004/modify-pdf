// 남은 곳·찾은 곳 사각형의 자리 정하기 한 곳(5단계 B3 과제 14 고침 1 — 검토 C1·I1·M1, 조정자 판정 5·6). 계획 요청(remnant-search.ts)과 찾기 창 요청
// (redact-find-pages.ts)이 pageHits 를 거쳐 함께 쓴다. 규칙은 과제 6 의 drawBox(remnant-image-draws.ts)와 같다: 사용자 공간 합집합을 쪽 상자
// (pageGeometry — CropBox∩MediaBox)와 교집합으로 자르고, 비거나 가장자리에 닿기만 하면 null(→ unplaced). 그다음 쪽 공간(상자 원점 기준)으로 옮겨
// REDACT_MIN_SIZE 보다 얇은 변을 가운데를 두고 넓히되 쪽 상자 안으로 민다. 넓힘은 쪽 공간에서 한다 — 사용자 공간에서 넓힌 뒤 원점을 빼면 부동소수로
// 폭이 다시 1 아래가 될 수 있다(검토 M1). 결과는 늘 isNormalRect 를 지나거나 null 이다.
import type { Box } from "../core/coords.ts";
import { REDACT_MIN_SIZE } from "../core/redact-limits.ts";
import { isNormalRect } from "../core/redactions.ts";

/** v 보다 큰 바로 다음 수 쪽으로 한 걸음(1 ulp 이상) */
const up = (v: number): number => v + Math.max(Math.abs(v) * Number.EPSILON, Number.MIN_VALUE);
const down = (v: number): number => v - Math.max(Math.abs(v) * Number.EPSILON, Number.MIN_VALUE);

/** [lo, hi] 를 REDACT_MIN_SIZE 이상으로 넓혀 [0, max] 안으로 민다. 부동소수로 폭이 모자라면 한 ulp 씩 더 벌린다(쪽 상자가 더 좁으면 검사가 거른다) */
function widen(lo: number, hi: number, max: number): [number, number] {
  if (hi - lo >= REDACT_MIN_SIZE) return [lo, hi];
  const mid = (lo + hi) / 2;
  let a = Math.min(lo, mid - REDACT_MIN_SIZE / 2), b = Math.max(hi, mid + REDACT_MIN_SIZE / 2);
  if (a < 0) [a, b] = [0, Math.max(hi, REDACT_MIN_SIZE)];
  if (b > max) [a, b] = [Math.min(lo, max - REDACT_MIN_SIZE), max];
  for (let i = 0; i < 8 && b - a < REDACT_MIN_SIZE; i++) {
    if (b < max) b = up(b);
    else a = down(a);
  }
  return [a, b];
}

/** 사용자 공간 사각형 r → 쪽 공간 영역 사각형(쪽 상자 box 로 자르고 넓힘). 유한하지 않거나, 쪽 밖이거나, 정규형이 되지 않으면 null */
export function placeHitRect(r: Box, box: Box): Box | null {
  const [x0, y0, x1, y1] = r;
  if (![x0, y0, x1, y1, ...box].every(Number.isFinite)) return null;
  const cx0 = Math.max(x0, box[0]), cy0 = Math.max(y0, box[1]), cx1 = Math.min(x1, box[2]), cy1 = Math.min(y1, box[3]);
  if (cx1 < cx0 || cy1 < cy0 || (cx1 === cx0 && x1 > x0) || (cy1 === cy0 && y1 > y0)) return null; // 쪽 밖(가장자리에 닿기만 한 것 포함)
  const [a, c] = widen(cx0 - box[0], cx1 - box[0], box[2] - box[0]);
  const [b, d] = widen(cy0 - box[1], cy1 - box[1], box[3] - box[1]);
  const out: Box = [a, b, c, d];
  return isNormalRect(out) ? out : null;
}
