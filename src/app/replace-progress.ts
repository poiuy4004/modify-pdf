// [모두 바꾸기] 요약의 진행률(4단계 C 과제 9 — 계획 D23a, 전역 규칙의 진행률 막대 기준): 두 단계 고정 가중으로 전체 비율 하나를 센다.
//  단계 1 "쪽 판정"(가중 REPLACE_PAGES_WEIGHT — 쪽 n/N), 단계 2 "글꼴 확인"(나머지 — 그 안에서 조각 판정 n/M 다음 쪽 다시 묻기 n/K, 수정 1 m4).
//  단계 2 의 띠 안 비율(band)은 부르는 쪽(replace-font-pass.ts)이 처음에 정한 일의 양으로 센다 — 첫 걸음이 끝난 뒤 일이 생겨도 되돌아가지 않는다.
//  둘째 단계가 없으면 그 몫은 건너뛴다(요약이 곧바로 끝난다). 실제 수치로만 채우고, 값은 앞 값보다 작아지지 않으며(단조), 띠를 다 채우면 정확히 1 이다
import { REPLACE_PAGES_WEIGHT } from "../core/glyph-font-limits.ts";

/** pages = 쪽 판정, font-slots = 글꼴 확인의 조각 판정(n/M), font-pages = 글꼴 확인의 쪽 다시 묻기(n/K) */
export type ReplaceStage = "pages" | "font-slots" | "font-pages";

export interface ReplaceProgress {
  readonly stage: ReplaceStage;
  /** 그 걸음의 n/N(조각 걸음의 n 은 끝난 조각 수) */
  readonly done: number;
  readonly total: number;
  /** 전체 비율 0..1(단조 증가) */
  readonly ratio: number;
}

export interface ProgressTracker {
  pages(done: number, total: number): void;
  /** 글꼴 확인: band = 둘째 단계 띠 안의 비율 0..1 */
  fonts(stage: Exclude<ReplaceStage, "pages">, done: number, total: number, band: number): void;
}

export function progressTracker(emit: (p: ReplaceProgress) => void): ProgressTracker {
  let last = 0;
  // 유한한 값만 받는다(수정 2 n1 — NaN 이 max 로 들어가면 뒤의 모든 값이 NaN 이 되어 막대가 1 에 닿지 않는다)
  const send = (stage: ReplaceStage, done: number, total: number, ratio: number) => {
    if (!Number.isFinite(ratio)) return;
    last = Math.max(last, Math.min(1, ratio));
    emit({ stage, done, total, ratio: last });
  };
  return {
    pages: (done, total) => send("pages", done, total, total > 0 ? REPLACE_PAGES_WEIGHT * (done / total) : 0),
    fonts: (stage, done, total, band) => void (Number.isFinite(band) && send(stage, done, total, band >= 1 ? 1 : REPLACE_PAGES_WEIGHT + (1 - REPLACE_PAGES_WEIGHT) * Math.max(0, band))),
  };
}
