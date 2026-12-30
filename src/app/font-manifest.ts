// 보유 글꼴 다섯 개의 목록(3단계 과제 15, 계획 설계 결정 24·덧붙임 A1 S2). 값은 docs/fonts.md 의 「목록」 표 그대로다 —
// font-manifest.test.ts 가 그 표와 public/fonts/ 의 실제 파일 크기를 견준다. 새 판으로 바꾸는 법은 docs/fonts.md 「새 판으로 바꾸는 법」.
// 파일은 같은 출처(public/fonts/ → /fonts/)에서만 받는다(CSP connect-src 'self'). 이름에 sha256 앞 8자리가 있어 판이 바뀌면 캐시 열쇠도 바뀐다.
import type { FontKey } from "../core/objects.ts";
import { OWNED_FONT_NAMES } from "../core/owned-font-names.ts";

export interface FontFile {
  readonly key: FontKey;
  /** 화면 이름표(속성 패널 글꼴 고르기) */
  readonly label: string;
  /** CSS 글꼴 이름 `MP {이름표}`(useFontFaces 가 등록하고 입력 칸·덧그리기가 쓴다) */
  readonly family: string;
  /** 같은 출처 경로 */
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
  /** 문서에 부분 글꼴로만 넣는다(다섯 모두 — 통째 넣기는 규격 밖, docs/fonts.md) */
  readonly subset: boolean;
  /** 파일 안 name 표의 이름(4단계 C D16 — 조각 이름과 접어 견준다. 값은 core/owned-font-names.ts, 실제 파일과의 대조는 font-inspect.test.ts) */
  readonly psName: string;
  readonly fullName: string;
  readonly familyNames: readonly string[];
}

/** Cache API 의 캐시 이름(판이 바뀌면 파일 이름이 바뀌므로 이 이름은 그대로 둔다) */
export const FONT_CACHE_NAME = "modifypdf-fonts-v1";

const file = (key: FontKey, label: string, name: string, bytes: number, sha256: string): FontFile =>
  Object.freeze({ key, label, family: `MP ${label}`, path: `/fonts/${name}`, bytes, sha256, subset: true, ...OWNED_FONT_NAMES[key] });

export const FONT_FILES: Readonly<Record<FontKey, FontFile>> = Object.freeze({
  "sans-400": file("sans-400", "본고딕 보통", "noto-sans-kr-400.69975a0a.otf", 4_644_748, "69975a0ac8472717870aefeab0a4d52739308d90856b9955313b2ad5e0148d68"),
  "sans-700": file("sans-700", "본고딕 굵게", "noto-sans-kr-700.5a6ceb28.otf", 4_816_044, "5a6ceb287ed2fc6cfc6213144ebea68cbd94b20fc9eb873d8486493bf02d9bda"),
  "serif-400": file("serif-400", "본명조 보통", "noto-serif-kr-400.5ea012e1.otf", 7_669_020, "5ea012e15cb7eacc1f680aee1703f3b164791b1443ea3e52b65080cca5d179cf"),
  "serif-700": file("serif-700", "본명조 굵게", "noto-serif-kr-700.26340860.otf", 7_910_236, "263408609ef416d597718ea91055379867d3e7086fa32f049996995d4e715e55"),
  "pen-400": file("pen-400", "나눔펜글씨", "nanum-pen-script-400.6f0d1ab2.ttf", 3_201_664, "6f0d1ab29c7894010dc88831fb7a0a51edb79136e450344183de5b1a8b52bd43"),
});

/** 받기 전·받는 중 입력 칸이 쓰는 기본 글꼴(sans-400 — 텍스트 도구를 켜면 먼저 받는다, 설계 결정 17) */
export const FALLBACK_FAMILY = FONT_FILES["sans-400"].family;
