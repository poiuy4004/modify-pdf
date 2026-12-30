// 줄 지문(계획 D7): 원본 줄의 글 + 첫 글자 원점(0.01pt 반올림)의 해시. 보안 용도가 아니다(암호 해시가 아니다) — 편집이 가리키는 줄이 그 줄인지 알아챈다.
// 그림 그리기 지문(5단계 A 계획 D2)도 같은 해시 꼴로 여기 둔다.
import type { Matrix } from "../core/coords.ts";
import { IMAGE_PRINT_GRID } from "../core/image-edit-limits.ts";
import { PRINT_GRID } from "./line-limits.ts";
// 해시는 core/fnv1a.ts(5단계 B3 과제 3 — 가리기 미리보기 열쇠와 함께 쓴다. 값은 옮기기 전과 같다)
import { fnv1aHex16 } from "../core/fnv1a.ts";

/** 반올림한 값(-0 은 0 으로) */
const grid = (v: number): number => Math.round(v * PRINT_GRID) + 0;

/** 줄 지문(D7): 글 + 첫 글자 원점(0.01pt 반올림) */
export function linePrint(text: string, x: number, y: number): string {
  const input = `${text}|${grid(x)},${grid(y)}`;
  return fnv1aHex16(input);
}

/** 그리기 지문(5단계 A D2): `"<이름>|<그림 객체 'N G' 또는 direct>|<CTM 여섯 성분 0.01 격자>"` 의 해시 16자 */
export function imagePrint(name: string, ref: string, ctm: Matrix): string {
  const input = `${name}|${ref}|${ctm.map((v) => Math.round(v * IMAGE_PRINT_GRID) + 0).join(",")}`;
  return fnv1aHex16(input);
}
