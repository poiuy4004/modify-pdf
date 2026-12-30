// 조각 글자표(4단계 C 과제 2)의 공통 규칙: 모을 쪽과 보이지 않는 글자 모드. 엔진(폭 표·글자 모음)과 판정 워커(PDF.js 글자표)가 같은 쪽·같은 글자를 보게 한다.
import { JUDGE_PAGES_BEFORE } from "./glyph-font-limits.ts";

/** 보이지 않게 찍는 글자 모드(Tr 3: 그리지 않음, Tr 7: 잘라내기에만 더함). mode 는 0~7 로 접혀 있다 */
export const INVISIBLE_MODES: ReadonlySet<number> = new Set([3, 7]);

/** 모을 쪽(0부터): 원본 앞 JUDGE_PAGES_BEFORE 쪽과 편집하는 쪽(오름차순, 겹치지 않게) */
export const samplePages = (index: number, total: number): number[] =>
  [...new Set([...Array.from({ length: Math.min(JUDGE_PAGES_BEFORE, total) }, (_, i) => i), index])].sort((a, b) => a - b);

/** 엔진 폭 표의 칸(코드 → 폭 표 값 1/1000em, 표에 없으면 null). 엔진이 내고 판정 워커가 읽는다 */
export interface SlotWidth { readonly code: number; readonly bytes: number; readonly width: number | null }

/**
 * 판정 워커가 PDF.js 폰트를 조각에 잇는 데 쓰는 조각 쪽 입력(엔진 line-font-sample 결과의 일부).
 * names: 꼬리표가 붙은 그대로의 이름들 — 위 사전 /BaseFont, Type0 이면 자손 /BaseFont 도(PDF.js 폰트 이름은 Type0 이면 자손의 이름이다).
 * nonEmbeddedNames: 모을 쪽에 찍힌 다른 폰트 사전 가운데 내장되지 않은 것의 이름들 — 이 이름의 PDF.js 폰트는 대체 글꼴일 수 있어 잇지 않는다.
 */
export interface SlotSide {
  readonly names: readonly string[];
  readonly nonEmbeddedNames: readonly string[];
  readonly identity: boolean;
  readonly widths: readonly SlotWidth[];
}
