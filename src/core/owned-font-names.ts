// 보유 글꼴 다섯의 파일 안 이름(name 표). 시험(font-inspect.test.ts)이 public/fonts/ 의 실제 파일을 읽어 이 값과 대조한다.
// 이름 접기(font-name-fold.ts)가 "조각의 글꼴이 보유 글꼴인가"를 가릴 때 쓴다 — core 는 app 을 가져오지 않으므로 여기에 둔다.
import type { FontKey } from "./objects.ts";

export interface OwnedFontNames {
  readonly psName: string;
  readonly fullName: string;
  readonly familyNames: readonly string[];
}

const names = (psName: string, fullName: string, family: string): OwnedFontNames =>
  Object.freeze({ psName, fullName, familyNames: Object.freeze([family]) });

export const OWNED_FONT_NAMES: Readonly<Record<FontKey, OwnedFontNames>> = Object.freeze({
  "sans-400": names("NotoSansKR-Regular", "Noto Sans KR", "Noto Sans KR"),
  "sans-700": names("NotoSansKR-Bold", "Noto Sans KR Bold", "Noto Sans KR"),
  "serif-400": names("NotoSerifKR-Regular", "Noto Serif KR", "Noto Serif KR"),
  "serif-700": names("NotoSerifKR-Bold", "Noto Serif KR Bold", "Noto Serif KR"),
  "pen-400": names("NanumPen-Regular", "Nanum Pen Regular", "Nanum Pen"),
});
