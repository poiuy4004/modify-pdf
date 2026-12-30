// 줄 입력 칸의 가리개 색(4단계 A 과제 13, 스펙 5.2, 계획 D19) — 순수 함수. 화면 전용이다(파일에 들어가지 않는다).
// 쪽 캔버스에서 줄 상자 둘레 띠의 화소를 읽어(LineEditor — useCoverColor) 채널별 중앙값을 가리개 색으로 쓴다. 둘레가 고르지 않으면
// (채널 어느 하나라도 90백분위 − 10백분위 > 24) 반투명 흰 — 원래 글자가 조금 비칠 수 있다.

export type Rgba = readonly [number, number, number, number];

/** 둘레가 고르지 않거나 캔버스를 읽지 못했을 때 */
export const COVER_FALLBACK = "rgba(255, 255, 255, 0.85)";
/** 고름의 문턱(0~255 — 계획 D19) */
const SPREAD_LIMIT = 24;

/** 정렬된 값에서 p(0~1) 백분위(가장 가까운 순위) */
const at = (sorted: readonly number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;

/** 띠 화소(RGBA 가 이어진 배열)에서 가리개 색을 정한다(D19) */
export function coverColor(ring: Uint8ClampedArray): string {
  const n = Math.floor(ring.length / 4);
  if (n === 0) return COVER_FALLBACK;
  const mid: number[] = [];
  for (let c = 0; c < 3; c++) {
    const values = Array.from({ length: n }, (_, i) => ring[i * 4 + c]!).sort((a, b) => a - b);
    if (at(values, 0.9) - at(values, 0.1) > SPREAD_LIMIT) return COVER_FALLBACK;
    mid.push(at(values, 0.5));
  }
  return `rgb(${mid[0]}, ${mid[1]}, ${mid[2]})`;
}

export interface PixelRect { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

/**
 * w×h 화소(RGBA, 행 차례) 가운데 inner 사각형 밖의 화소만 모은다 — 바깥 사각형(상자 + 띠)을 한 번에 읽어(getImageData 한 번) 띠만
 * 남긴다. inner 는 바깥 기준 좌표이고 바깥을 넘으면 넘는 만큼 잘라 셈한다(캔버스 가장자리에서 띠가 안쪽으로 잘린 꼴)
 */
export function ringOf(data: Uint8ClampedArray, w: number, h: number, inner: PixelRect): Uint8ClampedArray {
  const out: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (x >= inner.x && x < inner.x + inner.w && y >= inner.y && y < inner.y + inner.h) continue;
      const i = (y * w + x) * 4;
      out.push(data[i]!, data[i + 1]!, data[i + 2]!, data[i + 3]!);
    }
  }
  return new Uint8ClampedArray(out);
}
