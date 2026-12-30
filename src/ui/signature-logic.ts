// 서명 창(3단계 과제 17)의 순수 규칙과 문구: 탭 목록 키보드(←→·Home·End), 최근 서명 단추 이름, [넣기]가 막힌 까닭, 지켜볼 글꼴.
// 따옴표 안 글자 가운데 brief 에 있는 것은 그대로이고, 나머지는 같은 어조로 이 과제가 정했다(보고서에 적음).
import type { FontState } from "../app/font-store.ts";
import type { SignatureTemplate } from "../app/recent-signatures.ts";
import type { FontKey } from "../core/objects.ts";
import { isBlankText } from "../core/text-input.ts";

export type SignatureTab = "draw" | "text" | "image";

export const SIGNATURE_TABS: readonly { readonly id: SignatureTab; readonly label: string }[] = Object.freeze([
  { id: "draw", label: "그리기" },
  { id: "text", label: "글자로" },
  { id: "image", label: "그림 올리기" },
]);

export const SIGNATURE_DIALOG_NAME = "서명 넣기";
/** 넣기 도구 줄의 [서명] 단추(창을 닫으면 포커스가 돌아간다) */
export const SIGNATURE_BUTTON_ID = "insert-tool-signature";
export const SIGNATURE_NOTICE_TEXT = "눈에 보이는 서명입니다. 전자서명(인증서)이 아닙니다";
export const SIGNATURE_KEYBOARD_HINT = "키보드로는 글자로 또는 그림 올리기를 쓸 수 있습니다";
export const SIGNATURE_RECENT_TITLE = "최근 서명";
export const SIGNATURE_PAD_LABEL = "서명 그리기 칸";
export const SIGNATURE_NAME_LABEL = "서명할 이름";
export const SIGNATURE_REMOVE_WHITE_LABEL = "흰 바탕 지우기";

// [넣기]가 막힌 까닭(단추 이름표에 붙는다)
export const SIGNATURE_DRAW_EMPTY_TEXT = "서명을 먼저 그려 주세요";
export const SIGNATURE_TEXT_EMPTY_TEXT = "서명할 이름을 먼저 써 주세요";
export const SIGNATURE_FONT_WAIT_TEXT = "글꼴을 받는 중입니다";
export const SIGNATURE_FONT_FAILED_TEXT = "글꼴을 받지 못했습니다";
export const SIGNATURE_FONT_CANCELLED_TEXT = "글꼴 받기를 취소했습니다";
export const SIGNATURE_IMAGE_EMPTY_TEXT = "서명 그림을 먼저 골라 주세요";
export const SIGNATURE_IMAGE_WAIT_TEXT = "그림을 읽는 중입니다";
export const SIGNATURE_IMAGE_FAILED_TEXT = "그림을 읽지 못했습니다 — 다른 그림을 골라 주세요";
export const SIGNATURE_NO_PAGE_TEXT = "서명을 넣을 쪽이 없습니다";
/** 글자 서명 크기를 재는 동안(단추 안 스피너와 함께) */
export const SIGNATURE_MEASURING_TEXT = "서명 크기를 재는 중입니다";

/** 탭 목록 키: ←→ 는 돌아가며 옆 탭, Home·End 는 처음·끝. 맡지 않는 키는 null */
export function tabAfterKey(tab: SignatureTab, key: string): SignatureTab | null {
  const ids = SIGNATURE_TABS.map((t) => t.id);
  const i = ids.indexOf(tab);
  const n = ids.length;
  if (key === "ArrowRight") return ids[(i + 1) % n]!;
  if (key === "ArrowLeft") return ids[(i - 1 + n) % n]!;
  if (key === "Home") return ids[0]!;
  if (key === "End") return ids[n - 1]!;
  return null;
}

/** 최근 서명 단추의 접근성 이름(n 은 1부터) */
export function recentLabel(t: SignatureTemplate, n: number): string {
  const what = t.kind === "ink" ? "그린 서명" : t.kind === "text" ? t.text : "그림";
  return `${SIGNATURE_RECENT_TITLE} ${n}: ${what}`;
}

type FontStatus = FontState["status"];

export interface InsertInput {
  readonly tab: SignatureTab;
  /** 개체 편집이 막힌 까닭(objects.blockReason) */
  readonly blocked: string | null;
  /** 넣을 쪽(지금 쪽)이 있는가 */
  readonly hasPage: boolean;
  readonly inkPoints: number;
  readonly text: string;
  /** pen: 나눔펜글씨, fallback: 대체 글꼴 본고딕 보통(엔진이 재려면 둘 다 있어야 한다) */
  readonly fonts: { readonly pen: FontStatus; readonly fallback: FontStatus };
  readonly upload: "none" | "converting" | "ready" | "error";
}

function fontReason(fonts: InsertInput["fonts"]): string | null {
  const all = [fonts.pen, fonts.fallback];
  if (all.every((s) => s === "ready")) return null;
  // 실패 > 취소(idle) > 받는 중: 하나라도 멈췄으면 다른 하나를 기다려도 넣을 수 없다(미리보기의 「취소했습니다」와 같은 말)
  if (all.includes("failed")) return SIGNATURE_FONT_FAILED_TEXT;
  if (all.includes("idle")) return SIGNATURE_FONT_CANCELLED_TEXT;
  return SIGNATURE_FONT_WAIT_TEXT;
}

const UPLOAD_REASON: Readonly<Record<InsertInput["upload"], string | null>> = {
  none: SIGNATURE_IMAGE_EMPTY_TEXT,
  converting: SIGNATURE_IMAGE_WAIT_TEXT,
  error: SIGNATURE_IMAGE_FAILED_TEXT,
  ready: null,
};

/** [넣기]가 막힌 까닭. 넣을 수 있으면 null */
export function insertBlockReason(input: InsertInput): string | null {
  if (input.blocked !== null) return input.blocked;
  if (!input.hasPage) return SIGNATURE_NO_PAGE_TEXT;
  switch (input.tab) {
    case "draw":
      return input.inkPoints > 0 ? null : SIGNATURE_DRAW_EMPTY_TEXT;
    case "text":
      return isBlankText(input.text) ? SIGNATURE_TEXT_EMPTY_TEXT : fontReason(input.fonts);
    case "image":
      return UPLOAD_REASON[input.upload];
  }
}

/** 미리보기 자리에 진행률을 보일 글꼴: 나눔펜글씨가 아직이면 그것, 다음은 대체 글꼴. 둘 다 받았으면 null */
export function fontToWatch(fonts: InsertInput["fonts"]): FontKey | null {
  if (fonts.pen !== "ready") return "pen-400";
  if (fonts.fallback !== "ready") return "sans-400";
  return null;
}
