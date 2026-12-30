// 색 칸(ColorField — 3단계 과제 13)의 순수 부분: 직접 입력한 16진 색 읽기, 견본 선택지, 견본 묶음의 화살표 이동(roving).
import type { Color } from "../core/objects.ts";
import { SWATCHES } from "./tool-defaults.ts";

/** 전각 숫자·영문·# → 반각(한국어 입력기의 전각 모드) */
const toHalfWidth = (t: string): string => t.replace(/[０-９Ａ-Ｚａ-ｚ＃]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));

/** "#RRGGBB"(# 은 없어도 된다, 대소문자 무관, 앞뒤 공백 무시) → 소문자 "#rrggbb". 그 밖은 null */
export function parseHexColor(text: string): Color | null {
  const t = toHalfWidth(text.trim()).replace(/^#/, "");
  return /^[0-9a-fA-F]{6}$/.test(t) ? `#${t.toLowerCase()}` : null;
}

export interface ColorChoice {
  /** null = 없음(선 없음·채움 없음) */
  readonly color: Color | null;
  readonly label: string;
}

/** 견본 묶음의 선택지: 없음(있으면 맨 앞) + 견본 6개 */
export function colorChoices(noneLabel: string | undefined): readonly ColorChoice[] {
  return noneLabel === undefined ? SWATCHES : [{ color: null, label: noneLabel }, ...SWATCHES];
}

/**
 * 견본 묶음의 키: 옮겨 갈 자리와 고를지. 기본(confirm 아님)은 radio 관례대로 옮기며 고른다. confirm 이면 화살표는 포커스만 옮기고 고르기는
 * 단추 기본 동작(Space·Enter·누르기 → click)에 맡긴다 — 고를 때마다 판정·이력 한 칸이 생기는 곳(줄 서식 — 4단계 B 과제 10 수정 1, D21)
 */
export function swatchKey(key: string, index: number, count: number, confirm: boolean): { readonly focus: number; readonly pick: boolean } | null {
  const t = rovingTarget(key, index, count);
  return t === null ? null : { focus: t, pick: !confirm };
}

/** 견본 묶음에서 키가 옮겨 갈 자리(radio 묶음 관례: ←↑ 앞, →↓ 뒤, 끝에서 돌아감, Home·End). 해당 없는 키는 null */
export function rovingTarget(key: string, index: number, count: number): number | null {
  if (count === 0) return null;
  const from = index < 0 ? -1 : index;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      return (from + 1) % count;
    case "ArrowLeft":
    case "ArrowUp":
      return from <= 0 ? count - 1 : from - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
