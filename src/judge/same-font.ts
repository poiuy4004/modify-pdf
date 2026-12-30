// 같은 글꼴 판정(스펙 7.2, 선행 측정의 R2 규칙). 조각 안 글자(폭·윤곽)와 후보 얼굴을 정해진 대응으로 견준다.
// 차례(D15): 대응 못 정함 비율 → 없는 글자 → 비교 글자 수 → 폭·윤곽(윤곽이 어긋난 글자는 구제를 먼저 시도).
import type { EmPath } from "../core/em-path.ts";
import { JUDGE_MAX_UNREADABLE, JUDGE_MIN_COMPARED } from "../core/glyph-font-limits.ts";
import type { Aborter } from "./face-index.ts";
import { compareAll, mapAll, rescueAll, type JudgeStats } from "./same-font-steps.ts";

export interface SampleGlyph {
  readonly code: number;
  readonly bytes: number;
  readonly text: string | null; // 공백류·모르는 글자는 null
  readonly width: number | null; // 폭 표의 값(1/1000em), 모르면 null
  readonly path: EmPath | null; // 윤곽(그리는 것이 없으면 []), 읽지 못했으면 null
  readonly cid?: number;
}
export interface FontSample {
  readonly glyphs: readonly SampleGlyph[];
  readonly identity: boolean; // Identity CID 폰트인가
}
export interface JudgeFace {
  readonly unitsPerEm: number;
  readonly numGlyphs: number;
  glyphForCodePoint(cp: number): { id: number } | null;
  advance(id: number): number; // 글리프 단위
  path(id: number): EmPath | null; // em 단위
}
export type JudgeVerdict = "accept" | "reject" | "unknown";
export interface JudgeResult {
  readonly verdict: JudgeVerdict;
  readonly why: string;
  readonly compared: number;
  readonly missing: number;
  readonly unreadable: number;
  readonly rescued: number;
  readonly widthMax: number;
  readonly outlineMax: number;
}
export interface JudgeStep {
  readonly at: 1 | 2 | 3;
  readonly done: number;
  readonly total: number;
}

const result = (verdict: JudgeVerdict, why: string, s: JudgeStats): JudgeResult => ({ verdict, why, ...s });

function rejectWhy(widthFails: number, outlineFails: number): string {
  const parts: string[] = [];
  if (widthFails > 0) parts.push(`폭 불일치 ${widthFails}`);
  if (outlineFails > 0) parts.push(`윤곽 불일치 ${outlineFails}`);
  return parts.join(", ");
}

export function judgeSameFont(
  sample: FontSample, face: JudgeFace, onStep: (s: JudgeStep) => void, signal?: Aborter,
): JudgeResult {
  const stats: JudgeStats = { compared: 0, missing: 0, unreadable: 0, rescued: 0, widthMax: 0, outlineMax: 0 };
  const cancelled = (): JudgeResult => result("unknown", "취소", stats);
  if (!Number.isFinite(face.unitsPerEm) || face.unitsPerEm <= 0) return result("unknown", "글꼴 단위 수를 읽지 못함", stats);
  const total = sample.glyphs.length;

  // 1 읽기 — 이른 판정은 D15 의 차례: 대응 못 정함 → 없는 글자 → 비교 글자 수
  const pairs = mapAll(sample, face, stats, onStep, signal);
  if (!pairs) return cancelled();
  if (total > 0 && stats.unreadable / total > JUDGE_MAX_UNREADABLE) {
    return result("unknown", `대응 못 정한 글자 ${stats.unreadable}/${total}`, stats);
  }
  if (stats.missing > 0) return result("reject", `없는 글자 ${stats.missing}`, stats);
  if (stats.compared < JUDGE_MIN_COMPARED) return result("unknown", `비교 글자 ${JUDGE_MIN_COMPARED} 미만`, stats);

  // 2 견주기 → 3 전체 견주기(윤곽이 어긋난 글자가 있을 때만)
  const cmp = compareAll(pairs, stats, onStep, signal);
  if (!cmp) return cancelled();
  if (cmp.toRescue.length > 0 && !rescueAll(cmp, face, stats, onStep, signal)) return cancelled();

  if (cmp.widthFails > 0 || cmp.outlineFails > 0) return result("reject", rejectWhy(cmp.widthFails, cmp.outlineFails), stats);
  return result("accept", "", stats);
}
