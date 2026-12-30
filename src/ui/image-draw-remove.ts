// 고른 기존 그림 지우기 — Delete 키(image-draw-keys)와 막대의 [지우기](useImageBarActions)가 함께 쓰는 한 길(5단계 A 과제 7 수정 1).
//  - 판정 하나는 판정 중 표시(drawn.busy)로 돌린다. 이미 다른 판정이 돌고 있으면 아무것도 하지 않고 null.
//    quiet: 표시는 막대가 한다(단추 안 스피너 — 그림 층은 가운데 스피너를 그리지 않는다).
//  - 알림 길(두 길이 같다): 거절·실패 문구와 "그림을 지웠습니다"는 낭독(say), 같은 그림이 다른 곳에도 그려져 있다는 알림(notice)은
//    보이는 알림(notice — 알림 자리에 남고 읽힌다). 받으면 고름을 풀고, 포커스가 갈 곳을 잃었으면 문서 영역(pane)으로.
import { IMAGE_BAR_TEXT } from "../app/image-edit-text.ts";
import { tellFailure, type ImageFlowResult } from "../app/image-edit-flow.ts";
import type { ImageSelection } from "../app/image-reduce.ts";
import type { ImageDrawWiring } from "./object-host.ts";

export interface RemoveChannel {
  /** 낭독만 하는 짧은 글 */
  readonly say: (text: string) => void;
  /** 보이고 읽히는 알림 */
  readonly notice: (text: string) => void;
}

/** 포커스가 갈 곳을 잃었으면(지운 그림 요소·사라진 막대에 있었음) 문서 영역으로 */
function keepFocus(pane: HTMLElement): void {
  const active = document.activeElement;
  if (active === null || active === document.body || !active.isConnected) pane.focus({ preventScroll: true });
}

export function removeImageDraw(drawn: ImageDrawWiring, sel: ImageSelection, pane: HTMLElement | null, ch: RemoveChannel, quiet = false): Promise<ImageFlowResult> | null {
  const job = drawn.busy.run({ page: sel.page, draw: sel.draw, delta: null, ...(quiet ? { quiet: true as const } : {}) }, () => drawn.flow.remove(sel.page, sel.draw));
  if (job === null) return null;
  return job.then((r) => {
    if (!r.ok) return (tellFailure(r, ch.say), r); // 문서가 바뀌어 끝냈으면(quiet) 알리지 않는다
    if (r.notice !== undefined) ch.notice(r.notice);
    else ch.say(IMAGE_BAR_TEXT.removed);
    drawn.select(null);
    if (pane !== null) requestAnimationFrame(() => keepFocus(pane));
    return r;
  });
}
