// 줄 서식(4단계 B — 스펙 4·5.4, 계획 D1·D2): 줄 전체의 색·크기 배율·흉내 굵게. 편집 값(LineEdit.format)의 선택 필드다.
// 정규형: 바꾸지 않는 필드는 두지 않는다(빈 객체·scale 1·bold false 금지) — 값으로 견주는 곳(sameLineEdit·내용 판·검사 6)이 기대는 약속.
// 화면·흐름은 서식 값을 반드시 normalFormat 으로 만든다.
// scale 의 기준은 원본 줄 첫 글자의 유효 크기다(D2 — 앞선 배율이 곱으로 쌓이지 않게). LINE_SCALE_RANGE 는 값 검사용이고
// 화면의 받는 범위(pt)는 fontSizeRangePt 가 정한다.
import { isColor, type Color } from "./objects.ts";
import { LINE_SCALE_RANGE } from "./limits.ts";
import { hasExactKeys } from "./own-keys.ts";

/** 줄 서식. 필드가 없으면 그 서식은 바꾸지 않는다 */
export interface LineFormat { readonly color?: Color; readonly scale?: number; readonly bold?: true }

const KEYS: readonly string[] = Object.freeze(["color", "scale", "bold"]);

/** 정규형 서식의 꼴: 키는 color·scale·bold 의 비어 있지 않은 부분 집합, color 는 소문자 #rrggbb, scale 은 범위 안·1 아님, bold 는 true 만 */
export function isLineFormat(v: unknown): v is LineFormat {
  if (!hasExactKeys(v, [], KEYS) || Object.keys(v).length === 0) return false;
  if (Object.hasOwn(v, "color") && !isColor(v["color"])) return false;
  if (Object.hasOwn(v, "scale")) {
    const s = v["scale"];
    if (typeof s !== "number" || !Number.isFinite(s) || s === 1 || s < LINE_SCALE_RANGE[0] || s > LINE_SCALE_RANGE[1]) return false;
  }
  return !Object.hasOwn(v, "bold") || v["bold"] === true;
}

/** 화면의 서식 값 → 정규형(D1). color null·undefined, scale null·undefined·1, bold 거짓은 뺀다. 남는 것이 없으면 undefined */
export function normalFormat(f: { color?: Color | null; scale?: number | null; bold?: boolean } | undefined): LineFormat | undefined {
  if (f === undefined) return undefined;
  const out: { color?: Color; scale?: number; bold?: true } = {};
  if (f.color !== undefined && f.color !== null) out.color = f.color;
  if (f.scale !== undefined && f.scale !== null && f.scale !== 1) out.scale = f.scale;
  if (f.bold === true) out.bold = true;
  return Object.keys(out).length === 0 ? undefined : out;
}

/** 두 서식이 같은가(정규형끼리 — 필드 집합과 값. 키 차례는 보지 않는다) */
export function sameFormat(a: LineFormat | undefined, b: LineFormat | undefined): boolean {
  return a?.color === b?.color && a?.scale === b?.scale && a?.bold === b?.bold;
}

/** 바꾸는 서식이 없는가(정규형에서 빈 서식은 undefined 뿐이다) */
export const formatEmpty = (f: LineFormat | undefined): boolean => f === undefined;

/** "#rrggbb" → [r, g, b](각 0~1) */
export function colorToRgb01(c: Color): readonly [number, number, number] {
  const n = (i: number) => parseInt(c.slice(i, i + 2), 16) / 255;
  return [n(1), n(3), n(5)];
}
