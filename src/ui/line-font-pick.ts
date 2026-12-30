// 줄 입력 칸의 글꼴(4단계 A 과제 13, 스펙 5.2 "그 줄과 가장 가까운 보유 글꼴 — 새로 받지 않는다", 계획 D21) — 순수 함수.
//  - 줄의 폰트 이름이 명조 계열이면 명조, 아니면 고딕. 굵은 이름이면 굵게.
//  - 그 열쇠를 이미 받아 두었으면 그것(CSS 이름 `MP {이름표}` — font-manifest.ts), 아니면 받아 둔 다른 것(같은 계열 다른 굵기 → 다른 계열
//    같은 굵기 → 다른 계열 다른 굵기), 없으면 시스템 글꼴. 펜 글씨(손글씨)는 대신 고르지 않는다 — 본문 줄과 너무 다르다.
//  - 이 모습은 실제 결과가 아니다(칸 아래 "입력 중 모습은 실제 글꼴과 다를 수 있습니다").
import { FONT_FILES } from "../app/font-manifest.ts";
import { serifByName } from "../core/font-name-fold.ts";
import type { FontKey } from "../core/objects.ts";

export interface FontPick { readonly family: string; readonly weight: 400 | 700 }

const BOLD = /(Bold|Heavy|Black|ExtraBold|굵)/i;
const SYSTEM = "system-ui";

type Kind = "serif" | "sans";
const keyOf = (kind: Kind, weight: 400 | 700) => `${kind}-${weight}` as FontKey;
const other = (kind: Kind): Kind => (kind === "serif" ? "sans" : "serif");
const flip = (w: 400 | 700): 400 | 700 => (w === 400 ? 700 : 400);

/**
 * 줄의 폰트 이름으로 입력 모습의 글꼴을 고른다(D21). ready = 이미 받아 둔 글꼴 열쇠들. bold: 입력 중 서식의 굵게(4단계 B 과제 10 — D28) —
 * 굵은 판(…-700)을 받아 두었으면 그 얼굴, 아니면 보통 얼굴에 굵게(lineFontCss 가 font-weight 700 으로)
 */
export function pickLineFont(fontName: string, ready: readonly FontKey[], bold = false): FontPick {
  const kind: Kind = serifByName(fontName) ? "serif" : "sans";
  const weight: 400 | 700 = bold || BOLD.test(fontName) ? 700 : 400;
  const order = [keyOf(kind, weight), keyOf(kind, flip(weight)), keyOf(other(kind), weight), keyOf(other(kind), flip(weight))];
  const key = order.find((k) => ready.includes(k));
  return { family: key === undefined ? SYSTEM : FONT_FILES[key].family, weight };
}

/**
 * 고른 글꼴의 CSS. 굵은 얼굴(…-700)은 FontFace 로 굵기 지정 없이(보통) 등록되므로(useFontFaces) 굵기를 보통으로 둔다 — 굵게를 주면 브라우저가
 * 이미 굵은 얼굴을 한 번 더 굵게 흉내 낸다. 보통 얼굴밖에 없는 굵은 줄은 굵게(흉내)
 */
export function lineFontCss(pick: FontPick): { readonly fontFamily: string; readonly fontWeight: 400 | 700 } {
  if (pick.family === SYSTEM) return { fontFamily: `${SYSTEM}, sans-serif`, fontWeight: pick.weight };
  const boldFace = pick.family === FONT_FILES["sans-700"].family || pick.family === FONT_FILES["serif-700"].family;
  return { fontFamily: `"${pick.family}", ${SYSTEM}, sans-serif`, fontWeight: boldFace ? 400 : pick.weight };
}
