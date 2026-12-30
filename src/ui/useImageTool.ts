// 이미지 도구(3단계 스펙 4.3, 과제 14)의 화면 길:
//  - 넣기 도구 줄의 [이미지]: 파일 창(accept="image/*", 여러 개)을 열고 고른 그림을 지금 쪽 가운데에 넣는다(도구를 켜 두지 않는다 —
//    누르면 바로 파일 창이다. 파일 창은 누르기라는 사용자 동작 안에서 열어야 브라우저가 허락한다).
//  - 쪽 위에 그림 파일만 끌어 놓으면 놓은 점이 가운데(useImageDrop — 쪽 요소에서 받고 사건을 맡는다: 창 전체 놓기(열기)가 받지 않게).
//    PDF 가 섞이면 맡지 않는다(2단계 길 그대로). 쪽 밖(문서 영역의 빈 곳)에 놓은 그림은 App 의 창 놓기가 지금 쪽 가운데에 넣는다.
//  - 넣는 동안: 넣기 단추는 즉시 aria-disabled, 크기를 모르는 그림이면 단추 안 스피너(200ms 뒤·300ms 유지 — InsertToolbar),
//    10초가 넘으면 문구와 [취소](ImageWaitNote), Esc·실행 취소·다시 실행(키·단추)으로도 멈춘다(image-busy.ts — 글 입력 중·창이 열림·IME 조합
//    중은 빼고). 편집기 전체는 잠그지 않는다.
import { useCallback, useEffect, useRef, useSyncExternalStore, type RefObject } from "react";
import type { ImageInsert } from "../app/image-insert.ts";
import { IDLE_PROGRESS, type ImageProgressState } from "../app/image-progress.ts";
import { allImageFiles, draggedImagesOnly, filesFromTransfer } from "../app/drop-files.ts";
import type { PageId } from "../core/doc-state.ts";
import { dialogOpen } from "./dialog-open.ts";
import { claimFileDrop, hasDraggedFiles } from "./file-drop-claim.ts";
import { clientToPage, type GestureCtx } from "./object-gesture.ts";
import { onImageBusyKey } from "./image-busy.ts";
import { noSubscribe } from "./no-subscribe.ts";

/** 파일 창이 고르게 하는 형식 */
export const IMAGE_ACCEPT = "image/*";

const idle = () => IDLE_PROGRESS;

/** 그림 넣기 진행 상태(없으면 늘 쉬는 상태) */
export function useImageProgress(images: Pick<ImageInsert, "progress"> | null | undefined): ImageProgressState {
  const p = images?.progress;
  return useSyncExternalStore(p?.subscribe ?? noSubscribe, p?.get ?? idle);
}

/**
 * 숨은 파일 입력으로 그림 파일 창을 연다(문서에 붙이지 않는다 — 고르면 onFiles). 누르기 처리기 안에서 불러야 브라우저가 연다.
 * multiple = false 면 하나만(5단계 A 과제 7 — 기존 그림 갈아 끼우기)
 */
export function chooseFiles(onFiles: (files: File[]) => void, multiple = true): void {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = IMAGE_ACCEPT;
  input.multiple = multiple;
  input.addEventListener("change", () => {
    const files = [...(input.files ?? [])];
    if (files.length > 0) onFiles(files);
  }, { once: true });
  input.click();
}

/**
 * [이미지] 단추가 부르는 함수: 넣는 중이 아니면 파일 창을 열고 고른 그림을 지금 쪽(currentPage() — 고를 때의 쪽) 가운데에 넣는다
 */
export function useImagePicker(images: Pick<ImageInsert, "run" | "progress"> | null, currentPage: () => PageId | null): () => void {
  const latest = useRef({ images, currentPage });
  useEffect(() => {
    latest.current = { images, currentPage };
  });
  return useCallback(() => {
    const { images: im } = latest.current;
    // 넣는 중이면 단추가 aria-disabled 라 여기 오지 않는다(이중 안전: 열지 않는다)
    if (im === null || im.progress.get().busy) return;
    chooseFiles((files) => {
      const page = latest.current.currentPage();
      if (page !== null) void latest.current.images?.run(files, { page, at: null });
    });
  }, []);
}

/**
 * 넣는 동안 Esc·실행 취소·다시 실행 키로 멈춘다(image-busy.ts — 과제 14 검토 I2: 이력은 그대로, 키는 먹는다. 글 입력 중·창이 열림·
 * IME 조합 중·다른 곳이 이미 처리한 키는 빼고)
 */
export function useImageCancelKey(images: Pick<ImageInsert, "cancel"> | null, busy: boolean): void {
  useEffect(() => {
    if (images === null || !busy) return;
    const onKey = (e: KeyboardEvent) => void onImageBusyKey(e, images, true, dialogOpen());
    // 도구 Esc(선택 도구로·고름 풀기)와 전역 단축키(실행 취소)보다 먼저 받는다 — 넣는 중의 이 키들은 넣기를 멈추는 뜻
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [images, busy]);
}

/** 쪽 요소에 그림 끌어 놓기를 건다. 돌려준 함수로 뗀다 */
export function listenImageDrop(el: HTMLElement, ctx: () => GestureCtx | null): () => void {
  const over = (e: DragEvent) => {
    const c = ctx();
    if (!hasDraggedFiles(e) || c?.host.images === undefined || !draggedImagesOnly(e.dataTransfer)) return;
    claimFileDrop(e);
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = c.host.objects.blockReason() === null && el.closest("[inert]") === null ? "copy" : "none";
  };
  const drop = (e: DragEvent) => {
    const c = ctx();
    if (!hasDraggedFiles(e) || c === null || c.host.images === undefined || e.dataTransfer === null || el.closest("[inert]") !== null) return;
    const { files, folders } = filesFromTransfer(e.dataTransfer); // 사건 안에서 동기로
    if (folders > 0 || !allImageFiles(files)) return; // PDF 가 섞이거나 폴더면 2단계 길
    claimFileDrop(e);
    e.preventDefault();
    void c.host.images.run(files, { page: c.page, at: clientToPage(c, { x: e.clientX, y: e.clientY }) });
  };
  el.addEventListener("dragover", over);
  el.addEventListener("drop", drop);
  return () => {
    el.removeEventListener("dragover", over);
    el.removeEventListener("drop", drop);
  };
}

/** hostRef: 쪽 요소. ctxRef: 개체 층의 지금 값 */
export function useImageDrop(hostRef: RefObject<HTMLElement | null>, ctxRef: RefObject<GestureCtx | null>): void {
  useEffect(() => {
    const el = hostRef.current;
    if (el === null) return;
    return listenImageDrop(el, () => ctxRef.current);
  }, [hostRef, ctxRef]);
}
