// 가린 쪽의 화면 판정(5단계 B1 과제 10 — 약속 ⑩·계획 D24·개정 1 M18). 적용된 가리기 영역이 있는 쪽은 어떤 길로도 원본 그림·원본 글자층·
// 가리기 없는 앞 판을 보이지 않는다. 그리기 고르기(resolve-draw.ts)·쪽(PageView)·썸네일(ThumbnailItem)·판 바꿈(draw-override.ts)이 같은 규칙을 쓴다.
//  - 쓸 수 있는 그림 = 같은 적용 영역을 담은 판의 미리보기(내용 판의 가리기 구간이 같다 — content-key.ts redactPartOf). 미리보기 바이트는
//    적용된 영역이 있으면 늘 가린 것이고(과제 6d), 막히면 그 쪽 미리보기가 redact-blocked 로 실패한다(과제 6a·6d).
//  - redact-blocked 미리보기 오류의 막힌 영역·까닭을 읽는다(화면은 [다시 시도] 대신 [까닭 보기] — M18).
import { redactPartOf } from "../core/content-key.ts";
import type { Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { previewKey } from "../core/view-pages.ts";
import type { RedactBlockReason } from "../core/redact-report.ts";
import { isEngineError, type RedactFault } from "../engine/errors.ts";
import type { PreviewStore } from "./preview-store.ts";
import type { PageRenderView } from "./render-slots.ts";

/**
 * 판 content 를 보일 자리에 drawn 판(그린 그림의 판 — 그림이 없으면 null)을 보여도 되는가. 가린 쪽이 아니면(가리기 구간이 없다) 늘 참 —
 * 지금 동작 그대로. 가린 쪽은 drawn 이 같은 가리기 구간을 가진 판일 때만 참(원본 ""·가리기 없는 판·다른 영역의 판은 거짓)
 */
export function redactSafe(content: string, drawn: string | null): boolean {
  const want = redactPartOf(content);
  if (want === "") return true;
  return drawn !== null && redactPartOf(drawn) === want;
}

/** 미리보기 오류가 redact-blocked 면 그 막힌 영역(엔진이 싣지 않았으면 빈 목록), 아니면 null */
export function redactFaultOf(error: unknown): RedactFault | null {
  if (!isEngineError(error) || error.code !== "redact-blocked") return null;
  return error.redact ?? { pages: [] };
}

/** 그 쪽의 막힘 까닭(겹치지 않게, 처음 나온 차례). 오류에 그 쪽이 없으면 오류 전체의 까닭 */
export function blockedReasonsOn(fault: RedactFault, page: PageId): RedactBlockReason[] {
  const own = fault.pages.filter((p) => p.page === page);
  const pages = own.length > 0 ? own : fault.pages;
  return [...new Set(pages.flatMap((p) => p.areas.map((a) => a.reason)))];
}

/** 쪽·썸네일 칸 하나의 보일 그림 판정 입력 */
export interface PictureInput {
  readonly id: PageId;
  /** 그 쪽의 더한 회전(미리보기 열쇠) */
  readonly rotation: Rotation;
  /** 그 칸이 보일 판(끄는 동안은 중간 판) */
  readonly content: string;
  /** 지금 그리는 회전 — 다른 회전으로 그린 캔버스는 보이지 않는다(돌린 직후) */
  readonly drawRotation: Rotation;
  /** 쪽 크기를 쓸 수 없어 그리지 않는 쪽 */
  readonly unusable: boolean;
}

/**
 * 칸(PageView·ThumbnailItem)이 보일 캔버스와 가린 쪽 판정. 캔버스는 쓸 수 있는 쪽이고, 지금 회전으로 그렸고, 가린 쪽이면 같은 적용 영역을 담은
 * 판으로 그린 것일 때만 — 칸에 남은 원본·가리기 없는 앞 판의 캔버스(다시 그리는 동안 옛 캔버스를 두는 render-slots 규칙)는 null(스켈레톤).
 * previewFailed 는 가린 쪽의 지금 판 미리보기가 실패했다(스켈레톤 대신 실패 안내 — drawPending). 가린 쪽이 아니면 지금 그대로다
 */
export function shownPicture(
  view: PageRenderView,
  p: PictureInput,
  previews: Pick<PreviewStore, "get"> | null,
): { canvas: HTMLCanvasElement | null; redacted: boolean; previewFailed: boolean } {
  const redacted = !redactSafe(p.content, "");
  const canvas = p.unusable || view.rotation !== p.drawRotation || !redactSafe(p.content, view.src?.content ?? null) ? null : view.canvas;
  const previewFailed = redacted && previews !== null && previews.get(previewKey(p.id, p.rotation, p.content))?.status === "failed";
  return { canvas, redacted, previewFailed };
}

/**
 * 그 칸이 그림을 기다리는가(패널 aria-busy — ThumbnailPanel usePanelBusy, 과제 10 수정 1·검토 Minor 1): 보일 캔버스(shownPicture)가 없고 쪽
 * 그리기도 가린 쪽 미리보기도 실패하지 않았다. 가린 쪽은 칸에 원본 캔버스가 남아 있어도 스켈레톤이므로 기다림으로 센다. 가리지 않은 쪽은 지금 식 그대로
 */
export function pictureWaiting(view: PageRenderView, p: PictureInput, previews: Pick<PreviewStore, "get"> | null): boolean {
  const pic = shownPicture(view, p, previews);
  return pic.canvas === null && !view.failed && !pic.previewFailed;
}
