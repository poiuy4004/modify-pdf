// 표본 칸을 정보 없는 고정 값으로 채운다(5단계 B2 계획 D5). 바라는 "풀린 값"을 갈래마다 정하고 /Decode 로 날값에 거꾸로 옮긴다:
// r = round((d − Dmin)/(Dmax − Dmin)·(2^bpc − 1)) (Dmax = Dmin 이면 0), [0, 2^bpc − 1] 로 자른다.
// 반올림은 Math.round(반은 올림) — 예: Lab a 범위 [−128, 127] 8비트에서 a = 0 은 128/255·255 = 128.
import type { CellRect } from "./redact-image-cells.ts";

/** 그림 색 갈래(엔진 image-facts.ts 가 가져다 쓴다) */
export type ImageFamily = "gray" | "rgb" | "cmyk" | "lab" | "indexed" | "separation" | "devicen" | "stencil";
/** dark = 그림 색 칸(어두운 값), unpainted = 스텐실·명시적 /Mask 의 칠하지 않음, opaque = /SMask 의 불투명 */
export type FillTarget = "dark" | "unpainted" | "opaque";

/**
 * 성분 k 의 바라는 풀린 값. 위에 검은 상자를 그리므로 값은 정보만 없으면 된다.
 * 회색·RGB 0, CMYK (0,0,0,1), Lab (0,0,0), Separation·DeviceN 1(가득 칠함), Indexed 색인 0.
 * 스텐실의 dark 는 칠하지 않음과 같게 둔다(스텐실에는 색이 없고 칠하지 않음이 정보가 없다)
 */
function desired(family: ImageFamily, comps: number, k: number, target: FillTarget): number {
  if (target !== "dark" || family === "stencil") return 1;
  if (family === "cmyk") return k === comps - 1 ? 1 : 0;
  if (family === "separation" || family === "devicen") return 1;
  return 0;
}

/** 채울 날값(성분마다). decode 는 길이 2·comps(엔진이 기본값으로 채운 것) — 아니면 RangeError */
export function fillValue(family: ImageFamily, comps: number, bpc: 1 | 2 | 4 | 8, decode: readonly number[], target: FillTarget): readonly number[] {
  if (decode.length !== 2 * comps) throw new RangeError(`Decode 길이 ${decode.length} 가 성분 수 ${comps} 의 두 배가 아님`);
  const max = 2 ** bpc - 1;
  const out: number[] = [];
  for (let k = 0; k < comps; k++) {
    const lo = decode[2 * k]!, hi = decode[2 * k + 1]!;
    // Lab 처럼 바라는 값이 범위 밖이면 날값을 자르는 것으로 가까운 끝이 된다
    const r = hi === lo ? 0 : Math.round(((desired(family, comps, k, target) - lo) / (hi - lo)) * max);
    out.push(Number.isFinite(r) ? Math.min(max, Math.max(0, r)) : 0);
  }
  return out;
}

/**
 * 표본(행마다 바이트 경계로 채운 꼴)의 칸 범위를 value 로 제자리 덮는다. 열과 음수 색인은 그림 안으로 자르고 행 끝 채움 비트는 건드리지 않는다.
 * 칸이 표본에 없는 행을 요구하면(표본이 짧으면) 아무것도 바꾸지 않고 RangeError — 부르는 쪽 실수를 삼키지 않는다(검토 Minor 3)
 */
export function fillCells(samples: Uint8Array, width: number, comps: number, bpc: 1 | 2 | 4 | 8, cells: readonly CellRect[], value: readonly number[]): void {
  const rowBytes = Math.ceil((width * comps * bpc) / 8);
  const height = Math.floor(samples.length / rowBytes);
  const mask = 2 ** bpc - 1;
  const short = cells.find((c) => c.r1 >= height);
  if (short !== undefined) throw new RangeError(`칸 행 ${short.r1} 이 표본 행 수 ${height} 를 넘음(표본 ${samples.length} 바이트, 행 ${rowBytes} 바이트)`);
  for (const c of cells) {
    const c0 = Math.max(0, c.c0), c1 = Math.min(width - 1, c.c1), r0 = Math.max(0, c.r0), r1 = Math.min(height - 1, c.r1);
    for (let r = r0; r <= r1; r++) {
      const base = r * rowBytes;
      for (let x = c0; x <= c1; x++) {
        for (let k = 0; k < comps; k++) {
          const v = value[k]! & mask;
          const idx = x * comps + k;
          if (bpc === 8) { samples[base + idx] = v; continue; }
          const bit = idx * bpc, at = base + (bit >> 3), shift = 8 - bpc - (bit & 7);
          samples[at] = (samples[at]! & ~(mask << shift)) | (v << shift);
        }
      }
    }
  }
}

/**
 * 칸 범위의 표본이 모두 이미 value 인가(fillCells 가 아무 표본도 바꾸지 않는가 — 과제 12 앞 고침 1 검토 I5). 같은 자르기 규칙, 칸이 없으면 참.
 * 칸이 표본에 없는 행을 요구하면(표본이 짧으면) 거짓 — 다시 쓰기 길이 RangeError 로 통째로 지운다
 */
export function cellsHold(samples: Uint8Array, width: number, comps: number, bpc: 1 | 2 | 4 | 8, cells: readonly CellRect[], value: readonly number[]): boolean {
  const rowBytes = Math.ceil((width * comps * bpc) / 8);
  const height = Math.floor(samples.length / rowBytes);
  const mask = 2 ** bpc - 1;
  if (cells.some((c) => c.r1 >= height)) return false;
  for (const c of cells) {
    const c0 = Math.max(0, c.c0), c1 = Math.min(width - 1, c.c1), r0 = Math.max(0, c.r0), r1 = Math.min(height - 1, c.r1);
    for (let r = r0; r <= r1; r++) {
      const base = r * rowBytes;
      for (let x = c0; x <= c1; x++) {
        for (let k = 0; k < comps; k++) {
          const idx = x * comps + k;
          const got = bpc === 8 ? samples[base + idx]! : (samples[base + ((idx * bpc) >> 3)]! >> (8 - bpc - ((idx * bpc) & 7))) & mask;
          if (got !== (value[k]! & mask)) return false;
        }
      }
    }
  }
  return true;
}

/** 16비트 표본(큰 끝)을 위 바이트만 남겨 8비트로 */
export function to8bit(samples16: Uint8Array): Uint8Array {
  const out = new Uint8Array(samples16.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = samples16[i * 2]!;
  return out;
}
