// 「이 쪽의 그림」 목록(5단계 A 과제 7 — 계획 D21)의 순수 부분: 목록 칸과 그 쪽 편집에서 네 상태(로딩·오류·빈 결과·행)를 가르고 행을 만든다.
//  - 행은 목록 차례(그리는 차례) 그대로이며 번호도 그 차례(1 부터 — 쪽 위 키보드 요소 이름 「그림 n」과 같은 번호).
//  - 넓이 없는 그림(CTM 모름)은 쪽에서 고를 수 없지만 여기에는 든다(고르면 막대로 지우기, 지운 행은 [되돌리기]).
//  - 지운 행은 고를 수 없다(쪽에 없다) — [되돌리기]만.
import type { ImageDrawEntry } from "../app/image-draw-store.ts";
import { IMAGE_BAR_TEXT, IMAGE_LIST_BLOCK_TEXT, IMAGE_TEXT } from "../app/image-edit-text.ts";
import type { ImageFlowResult } from "../app/image-edit-flow.ts";
import type { ImageEdit } from "../core/image-edits.ts";

export type ImageRowStatus = "그대로" | "옮김" | "지움" | "갈아 끼움";

export interface ImageListRow {
  /** 그 쪽 원래 내용의 그리기 순번 */
  readonly draw: number;
  /** "그림 n · 가로×세로 px" */
  readonly label: string;
  readonly status: ImageRowStatus;
  readonly selectable: boolean;
  /** 가린 그림(5단계 B1 D28 — 목록이 redacted): 지운 행이어도 [되돌리기]를 막는다(되돌리면 가리기 밖으로 되살아날 수 있다) */
  readonly redacted: boolean;
}

/** 목록 칸이 쉬는 중이면 내보낼 스켈레톤 행 수(그 쪽 그림 수를 모를 때) */
export const LIST_SKELETON_DEFAULT = 3;
/** 스켈레톤 행 상한(한 화면 분량 — 그림이 많은 쪽도 화면을 넘겨 깔지 않는다) */
export const LIST_SKELETON_MAX = 8;

export function imageRowStatus(edit: ImageEdit | undefined): ImageRowStatus {
  if (edit === undefined) return "그대로";
  if (edit.removed === true) return "지움";
  return edit.replacement !== undefined ? "갈아 끼움" : "옮김";
}

export function imageListRows(entry: ImageDrawEntry, edits: readonly ImageEdit[]): ImageListRow[] | "loading" | "error" | "empty" {
  if (entry.state === "idle" || entry.state === "loading") return "loading";
  if (entry.state === "error") return "error";
  const { draws, block } = entry.list;
  if (block !== undefined || draws.length === 0) return "empty";
  return draws.map((info, i) => {
    const status = imageRowStatus(edits.find((e) => e.draw === info.draw));
    return { draw: info.draw, label: `그림 ${i + 1} · ${info.width}×${info.height} px`, status, selectable: status !== "지움", redacted: info.abilities.why === "redacted" };
  });
}

/** 빈 결과 자리의 문구: 고를 수 없는 쪽이면 그 까닭, 아니면 "이 쪽에는 고를 수 있는 그림이 없습니다" */
export function imageListEmptyText(entry: ImageDrawEntry): string {
  const block = entry.state === "ready" ? entry.list.block : undefined;
  return block === undefined ? IMAGE_TEXT.listEmpty : IMAGE_LIST_BLOCK_TEXT[block];
}

/** 스켈레톤 행 수: 그 쪽 그림 수를 알면(앞서 읽은 적이 있으면) 그 수(상한까지), 모르거나 0 이면 기본 3 */
export function listSkeletonCount(known: number | undefined): number {
  return known === undefined || known <= 0 ? LIST_SKELETON_DEFAULT : Math.min(known, LIST_SKELETON_MAX);
}

/** [되돌리기] 뒤 알림: 되돌렸으면 "되돌렸습니다", 거절이면(가린 그림 등 — 5단계 B1 D28) 그 까닭 */
export function revertNotice(r: ImageFlowResult): string {
  return r.ok ? IMAGE_BAR_TEXT.reverted : r.text;
}
