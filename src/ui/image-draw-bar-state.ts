// 고른 기존 그림의 막대(ImageDrawBar — 5단계 A 과제 7, 계획 D21·D22′)의 순수 부분: 단추 막힘과 까닭, 갈기 진행률, 막대 자리.
//  - 막힘의 차례: 편집이 막힘(보기 전용·끼워 넣는 중 — 두 단추 모두 그 까닭) → 판정·갈기 중(까닭 없이 즉시) → 그림의 능력(abilities).
//  - 갈기 진행률(D22′): 두 단계 그림 변환 → 확인. 값 = 끝난 단계 수(0 → 1), 둘 다 끝나면(2) 바로 닫는다(null) — max 에 머무르지 않는다.
//    값은 되돌아가지 않는다.
//  - 막대 자리(층 px): 결과 사각형 위 가운데, 위에 자리가 없으면 아래, 둘 다 없으면 그림 안 위쪽. 가로·세로는 쪽 안으로 죈다.
import { IMAGE_BLOCK_TEXT, IMAGE_REFUSAL_TEXT, IMAGE_TEXT } from "../app/image-edit-text.ts";
import type { ImageReplaceStep } from "../app/image-edit-flow.ts";
import type { Point } from "../core/coords.ts";
import type { ImageDrawInfo } from "../core/image-draw-info.ts";

export interface BarButton {
  readonly disabled: boolean;
  /** 막힌 까닭(단추 옆 문구·이름표). 판정 중처럼 까닭을 보일 필요가 없으면 null */
  readonly why: string | null;
}

const OPEN: BarButton = Object.freeze({ disabled: false, why: null });

/** 갈 수 없는 까닭 문구: 갈기를 막는 까닭(칠 모양·넓이 없음)이 먼저, 칠 모양 그림이면 그 문구, 그 밖에는 거절 문구 */
function replaceWhy(info: ImageDrawInfo): string {
  const why = info.abilities.why;
  if (why === "image-mask" || why === "degenerate") return IMAGE_BLOCK_TEXT[why];
  return info.mask === "image-mask" ? IMAGE_BLOCK_TEXT["image-mask"] : IMAGE_REFUSAL_TEXT.replace;
}

export function imageBarButtons(info: ImageDrawInfo, blocked: string | null, busy: boolean): { remove: BarButton; replace: BarButton } {
  if (blocked !== null) return { remove: { disabled: true, why: blocked }, replace: { disabled: true, why: blocked } };
  if (busy) return { remove: { disabled: true, why: null }, replace: { disabled: true, why: null } };
  // 5단계 B1(D28): 가린 그림은 아무것도 할 수 없다 — 두 단추 모두 그 까닭
  if (info.abilities.why === "redacted") return { remove: { disabled: true, why: IMAGE_BLOCK_TEXT.redacted }, replace: { disabled: true, why: IMAGE_BLOCK_TEXT.redacted } };
  const remove = info.abilities.remove ? OPEN : { disabled: true, why: IMAGE_REFUSAL_TEXT.transform };
  const replace = info.abilities.replace ? OPEN : { disabled: true, why: replaceWhy(info) };
  return { remove, replace };
}

/** 갈기 단계 수(D22′ — 그림 변환·확인) */
export const REPLACE_STEPS = 2;

export interface ReplaceProgress {
  /** 끝난 단계 수 */
  readonly value: number;
  readonly max: typeof REPLACE_STEPS;
  /** 지금 단계 이름 */
  readonly detail: string;
}

/** 흐름의 단계 알림 하나를 받아 다음 진행률. 둘 다 끝났으면 null(바를 닫는다) */
export function replaceProgressStep(prev: ReplaceProgress | null, done: ImageReplaceStep): ReplaceProgress | null {
  if (done >= REPLACE_STEPS) return null;
  if (prev !== null && done <= prev.value) return prev;
  return { value: done, max: REPLACE_STEPS, detail: done === 0 ? IMAGE_TEXT.stepConvert : IMAGE_TEXT.stepJudge };
}

export interface BarPlace {
  /** 막대 가운데(층 px) */
  readonly x: number;
  /** above 면 막대 아래 끝, below 면 막대 위 끝(층 px) */
  readonly y: number;
  readonly side: "above" | "below";
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(v, hi));

/** 막대 자리. quad = 결과 사각형 꼭짓점(층 px), 넓이 없는 그림이면 null(쪽 위 가운데). room = 막대가 차지할 높이 */
export function barPlacement(quad: readonly Point[] | null, size: { width: number; height: number }, room: number): BarPlace {
  if (quad === null || quad.length === 0) return { x: size.width / 2, y: 0, side: "below" };
  const xs = quad.map((p) => p.x), ys = quad.map((p) => p.y);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const x = clamp((Math.min(...xs) + Math.max(...xs)) / 2, 0, size.width);
  if (minY - room >= 0 && minY <= size.height) return { x, y: minY, side: "above" };
  if (maxY + room <= size.height && maxY >= 0) return { x, y: maxY, side: "below" };
  return { x, y: clamp(minY, 0, size.height), side: "below" };
}
