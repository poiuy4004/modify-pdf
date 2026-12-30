// 개체 층이 쪽 하나에서 쓰는 기존 그림 묶음(5단계 A 과제 6): 그 쪽의 그림 값(usePageImages — 선택 도구의 지금 쪽이면 목록을 미리 읽음),
// 그림 끌기(useImageDrawPointer), 쪽 위에 보이는 그림(imageTargets), 개체 층 누르기 맥락에 실을 값(ctx). host.drawn 이 없으면 images 가 null.
import { useMemo, type RefObject } from "react";
import type { ToolId } from "../app/app-store.ts";
import type { PageGeometry } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { imageTargets, type ImageTarget } from "./image-draw-view.ts";
import type { ImageView } from "./image-gesture.ts";
import type { GestureCtx, ImagePressCtx } from "./object-gesture.ts";
import type { ObjectHost } from "./object-host.ts";
import { usePageImages, type PageImages } from "./useImageDraws.ts";
import { useImageDrawPointer } from "./useImageDrawPointer.ts";

export interface ImageDrawing {
  readonly images: PageImages | null;
  readonly targets: readonly ImageTarget[];
  readonly view: ImageView;
  /** 개체 층 누르기 맥락(GestureCtx)에 더할 값 */
  readonly ctx: Pick<GestureCtx, "images" | "onImagePress" | "takeImagePick">;
}

const NO_TARGETS: readonly ImageTarget[] = Object.freeze([]);

export function useImageDrawing(
  host: ObjectHost, page: PageId, geometry: PageGeometry, tool: ToolId, current: boolean,
  hostRef: RefObject<HTMLElement | null>, ctxRef: RefObject<GestureCtx | null>, onFocus: (id: null) => void,
): ImageDrawing {
  const images = usePageImages(host, page, geometry.rotation, tool === "select" && current);
  const pointer = useImageDrawPointer(hostRef, ctxRef, () => onFocus(null));
  const entry = images?.entry, edits = images?.edits, rotation = images?.rotation ?? geometry.rotation, box = geometry.box;
  const list = entry?.state === "ready" && entry.list.block === undefined ? entry.list : null;
  const targets = useMemo(() => (list === null || edits === undefined ? NO_TARGETS : imageTargets(list.draws, edits, box, rotation)), [list, edits, box, rotation]);
  const busy = host.drawn?.busy;
  const ctx = useMemo<ImageDrawing["ctx"]>(() => {
    if (entry === undefined || edits === undefined || busy === undefined) return {};
    const press: ImagePressCtx = {
      entry, edits, selected: images?.selected ?? null, box, rotation,
      // 판정은 쪽을 가리지 않고 하나뿐이다 — 누르는 순간의 값을 본다
      get busy() { return busy.get() !== null; },
    };
    return { images: press, onImagePress: pointer.onImagePress, takeImagePick: pointer.takePick };
  }, [entry, edits, images?.selected, box, rotation, busy, pointer.onImagePress, pointer.takePick]);
  return { images, targets, view: pointer.view, ctx };
}
