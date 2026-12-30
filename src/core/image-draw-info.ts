// 기존 그림 목록의 값(5단계 A — 계획 D6·D9·D11, 개정 1 D6′·D9′). 엔진의 그림 목록(image-draws)·판정(image-judge)과 화면이 함께 쓰는 타입이다.
// 행렬·상자는 사용자 공간이다. 쪽 공간 꼭짓점은 화면이 quadOf(placeInPage(effectiveMatrix(...), box)) 로 셈한다(image-matrix.ts).

import type { Box, Matrix } from "./coords.ts";

/** 그림을 그릴 때의 클립(D7): 없음 / 사용자 공간 사각 상자 / 그 밖의 모양 */
export type ImageClip =
  | { readonly kind: "none" }
  | { readonly kind: "rect"; readonly box: Box }
  | { readonly kind: "complex" };

/**
 * 할 수 없는 까닭(D6·D6′): degenerate = 퇴화 행렬, complex-clip = 모양이 있는 클립, soft-mask = ExtGState 소프트 마스크,
 * skew = 기울인 그림(옮기기만), image-mask = `/ImageMask`(갈 수 없음), partial-clip = 원래 사각형이 사각 클립 상자 안이 아님(잘린 그림),
 * in-text = `BT…ET` 안의 `Do`(옮기기·갈기 안 됨, 지우기만 — 과제 3 조정자 판정),
 * redacted = 지금 자리(그림 편집을 넣은 결과 행렬)가 **적용된** 가리기 영역에 걸친 원래 그림(5단계 B1 과제 8 — 계획 D28: 옮겨서 가리기 밖으로 되살리는
 * 길을 막는다. 아무것도 할 수 없다 — 그림 목록 요청이 적용 영역을 실어 올 때만 엔진 redact-draws.ts 가 덮어쓴다)
 */
export type ImageBlockReason = "degenerate" | "complex-clip" | "soft-mask" | "skew" | "image-mask" | "partial-clip" | "in-text" | "redacted";

/** 그리기마다 할 수 있는 일(D6). remove 는 redacted(D28) 일 때만 거짓 */
export interface ImageAbilities {
  readonly transform: "free" | "inside-clip" | "move-only" | "none";
  readonly remove: boolean;
  readonly replace: boolean;
  readonly why?: ImageBlockReason;
}

/** 판정·저장의 거절 까닭(D11). 문구는 앱의 image-edit-text.ts */
export type ImageRefusal = "print" | "transform" | "outside-clip" | "replace" | "line-overlap" | "too-many";

/** 목록의 그리기 하나(D9′) */
export interface ImageDrawInfo {
  /** 그 쪽 원래 내용에서 그림 XObject `Do` 의 순번(0 부터 — D2) */
  readonly draw: number;
  /** 자원 이름(`/` 없이) */
  readonly name: string;
  /** 그리기 지문(16진 16자 — D2) */
  readonly print: string;
  /** 그릴 때의 CTM(단위 정사각형 → 사용자 공간) */
  readonly ctm: Matrix;
  readonly clip: ImageClip;
  readonly abilities: ImageAbilities;
  /** 그림 픽셀 크기 */
  readonly width: number;
  readonly height: number;
  /** 간접 객체면 "N G", 직접이면 null */
  readonly ref: string | null;
  /** `/ImageMask` 참 → image-mask, 그 밖 `/SMask` → smask, `/Mask` → mask, 없으면 none */
  readonly mask: "none" | "image-mask" | "smask" | "mask";
  /** 그림 스트림의 `/Filter`(없으면 null — 여럿일 때의 꼴은 목록을 내는 엔진이 정한다) */
  readonly filter: string | null;
}

/** 쪽 하나의 그림 목록(D9). block 이 있으면 그 쪽은 고를 수 없다 */
export interface ImageDrawList {
  readonly draws: readonly ImageDrawInfo[];
  readonly block?: "unreadable" | "duplicate-page" | "too-many";
}
