// 시험용 글꼴 자리: 늘 null(글꼴 짐이 필요 없는 상태의 짐 만들기·미리보기 시험). 글꼴이 필요한 상태면 짐을 만들지 못해
// MissingAssetError 가 된다(최종 검토 A.m9 — 전에는 engine-payload.ts 가 앱 코드로 내보냈으나 시험만 썼다)
import type { FontSource } from "../engine-payload.ts";

export const NO_FONTS: FontSource = Object.freeze({ bytes: () => null });
