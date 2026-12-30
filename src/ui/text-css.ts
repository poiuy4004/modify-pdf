// 텍스트 상자를 화면에 그리는 CSS(3단계 과제 15): 입력 칸(TextEditor)과 덧그리기(sketch-text.tsx)가 같은 글꼴·크기·줄 간격·정렬·
// 자리를 쓰게 한 곳에 둔다. 줄 나눔은 엔진(core/text-wrap.ts — 공백 뒤·한중일 글자 사이, 넘치는 덩어리는 글자 단위)과 비슷하게
// word-break: normal + overflow-wrap: anywhere 로 맞춘다(조금 다를 수 있다 — 스펙 8장. 엔진 결과가 오면 캔버스가 바뀐다).
// 자리는 상자의 위 변 가운데에 고정한다(높이는 글에 맞춰 아래로 자란다 — 설계 결정 6 의 위 가장자리 고정과 같다).
import type { CSSProperties } from "react";
import { applyMatrix, type Matrix, type Rotation } from "../core/coords.ts";
import { frameMatrix } from "../core/frame-geometry.ts";
import { matrixScale, objectHitRect } from "../core/object-layer-geometry.ts";
import type { FontKey, TextObject } from "../core/objects.ts";
import { FALLBACK_FAMILY, FONT_FILES } from "../app/font-manifest.ts";

/** 고른 글꼴(받기 전이면 다음 것으로) → 본고딕 보통 → 브라우저 기본 고딕 */
export function fontStack(font: FontKey): string {
  const own = FONT_FILES[font].family;
  return own === FALLBACK_FAMILY ? `"${own}", sans-serif` : `"${own}", "${FALLBACK_FAMILY}", sans-serif`;
}

/** 층 px 의 자리: 위 변 가운데에 붙인 너비 w 의 상자(높이는 글에 맞춰) */
export function textBoxStyle(o: TextObject, m: Matrix, drawRotation: Rotation): CSSProperties {
  const k = matrixScale(m);
  const r = objectHitRect(o, m, drawRotation);
  const topMid = applyMatrix(m, applyMatrix(frameMatrix(o.frame), { x: 0, y: o.frame.h / 2 }));
  return {
    left: topMid.x - r.w / 2,
    top: topMid.y,
    width: r.w,
    transform: r.deg === 0 ? undefined : `rotate(${r.deg}deg)`,
    transformOrigin: "50% 0",
    fontFamily: fontStack(o.font),
    fontSize: o.size * k,
    lineHeight: o.lineHeight,
    color: o.color,
    textAlign: o.align,
    opacity: o.opacity,
  };
}
