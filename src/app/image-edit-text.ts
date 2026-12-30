// 기존 그림 편집(5단계 A — 계획 D11·D15·D22, 개정 1 D6′·D18′)의 화면 문구. 판정·저장의 거절 까닭(ImageRefusal)과 할 수 없는 까닭
// (ImageBlockReason)은 satisfies 로 빠짐없이 둔다. 내려받기 요약 한 줄(imageSummaryLine)은 download-text.ts 의 "image-edits" 알림이 쓴다.
import type { ImageBlockReason, ImageDrawList, ImageRefusal } from "../core/image-draw-info.ts";
import { formatCount as num } from "../core/format-count.ts";
import type { ImageWriteReport } from "../engine/image-edit-write.ts";

export const IMAGE_REFUSAL_TEXT = {
  print: "문서가 바뀌어 이 그림을 다시 찾지 못했습니다 — 그림을 다시 골라 주세요",
  transform: "이 그림은 그렇게 바꿀 수 없습니다",
  "outside-clip": "클립 밖으로는 옮길 수 없습니다",
  replace: "이 그림은 갈아 끼울 수 없습니다(칠 모양으로 쓰는 그림)",
  "line-overlap": "고친 줄과 겹쳐 이 그림을 고칠 수 없습니다",
  "too-many": "이 쪽에는 그림이 너무 많아 고를 수 없습니다",
} as const satisfies Record<ImageRefusal, string>;

export const IMAGE_BLOCK_TEXT = {
  degenerate: "넓이가 없는 그림이라 바꿀 수 없습니다",
  "complex-clip": "모양이 있는 클립에 걸린 그림은 옮길 수 없습니다",
  "soft-mask": "투명 마스크가 걸린 그림은 옮길 수 없습니다",
  skew: "기울어진 그림은 옮기기만 할 수 있습니다",
  "image-mask": "칠 모양으로 쓰는 그림은 갈아 끼울 수 없습니다",
  "partial-clip": "잘린 그림은 옮길 수 없습니다",
  "in-text": "글 안에 든 그림은 옮길 수 없습니다",
  redacted: "가린 그림은 고칠 수 없습니다",
} as const satisfies Record<ImageBlockReason, string>;

/** 지우거나 간 그림이 다른 곳에도 그려져 있다(판정의 sharedElsewhere — 스펙 4.4) */
export const SHARED_KEPT_TEXT = "같은 그림이 다른 곳에도 그려져 있어 그림 자료는 파일에 남습니다 — 내용을 없애려면 가리기를 쓰세요";

/** 쪽 목록을 고를 수 없는 까닭(ImageDrawList.block) */
export const IMAGE_LIST_BLOCK_TEXT = {
  unreadable: "이 쪽의 내용을 읽지 못해 그림을 고를 수 없습니다",
  "duplicate-page": "같은 쪽이 원본에 두 번 들어 있어 이 쪽의 그림은 고를 수 없습니다",
  "too-many": IMAGE_REFUSAL_TEXT["too-many"],
} as const satisfies Record<NonNullable<ImageDrawList["block"]>, string>;

/** 흐름·목록의 알림 문구(과제 5 가 정함 — 빈 결과·목록 실패는 Global Constraints 7·개정 1 D18′ 문구 그대로) */
export const IMAGE_TEXT = {
  /** 판정을 기다리는 사이 문서가 바뀌었거나 이력이 받지 않았다 */
  stale: "그 사이 문서가 바뀌어 그림을 고치지 않았습니다 — 다시 해 주세요",
  /** 엔진 오류(판정을 받지 못함) */
  failed: "그림을 고치지 못했습니다 — 다시 시도해 주세요",
  /** 갈기를 취소했다 */
  cancelled: "그림 갈아 끼우기를 취소했습니다",
  listFailed: "그림 목록을 읽지 못했습니다",
  /** 가린 영역이 있는 쪽에서 목록을 아직 읽지 않아 가린 그림인지 판단할 수 없다(5단계 B1 D28 — 되돌리기) */
  listNotReady: "그림 목록을 아직 읽지 못해 되돌리지 않았습니다 — 잠시 뒤 다시 해 주세요",
  listEmpty: "이 쪽에는 고를 수 있는 그림이 없습니다",
  stepConvert: "그림 변환",
  stepJudge: "확인",
  /** 누른 자리 스피너의 숨은 문구(과제 6 — 그림 목록을 처음 읽는 동안) */
  listLoading: "그림 목록을 읽는 중",
  /** 판정 중 스피너의 숨은 문구(과제 6 — 끌기·화살표·지우기 뒤) */
  judging: "그림 편집을 확인하는 중",
  retry: "다시 시도",
} as const;

/** 고른 그림 막대·「이 쪽의 그림」 목록의 화면 문구(과제 7 — 계획 D21·D22′) */
export const IMAGE_BAR_TEXT = {
  bar: "고른 그림",
  remove: "지우기",
  replace: "갈아 끼우기",
  /** 갈기 진행률 바 이름 */
  replacing: "그림 갈아 끼우는 중",
  /** [지우기] 단추 안 스피너의 숨은 문구 */
  removing: "그림을 지우는 중",
  cancel: "취소",
  removed: "그림을 지웠습니다",
  replaced: "그림을 갈아 끼웠습니다",
  listButton: "이 쪽의 그림",
  revert: "되돌리기",
  reverted: "그림 편집을 되돌렸습니다",
  close: "닫기",
} as const;

export function imageRefusalText(why: ImageRefusal): string {
  return IMAGE_REFUSAL_TEXT[why];
}

/**
 * 내려받기 요약의 그림 줄(D15): "그림: 옮김·크기 n, 지움 n, 갈아 끼움 n(그림 자료가 다른 곳에 남은 것 n)". 0 인 갈래는 빼고(글 요약과 같다),
 * 그림 자료가 남은 수는 0 이 아닐 때만 끝에 괄호로 붙인다. 고친 그림이 없으면 null. 마침표는 붙이지 않는다(안내 창이 붙인다)
 */
export function imageSummaryLine(report: ImageWriteReport): string | null {
  const parts = ([["옮김·크기", report.transformed], ["지움", report.removed], ["갈아 끼움", report.replaced]] as const)
    .filter(([, n]) => n > 0)
    .map(([label, n]) => `${label} ${num(n)}`);
  if (parts.length === 0) return null;
  const kept = report.dataKept > 0 ? `(그림 자료가 다른 곳에 남은 것 ${num(report.dataKept)})` : "";
  return `그림: ${parts.join(", ")}${kept}`;
}
