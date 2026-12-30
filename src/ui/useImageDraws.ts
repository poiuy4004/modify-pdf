// 쪽 하나가 읽는 기존 그림 값(5단계 A 과제 6): 그림 목록 칸·그림 편집·고른 그리기·판정 중 표시·보이는 회전 전부. 쪽마다 자기 쪽 값만
// 읽어(useSyncExternalStore) 값이 같으면 같은 객체를 돌려준다 — 다른 쪽의 그림 편집·고름이 바뀌어도 이 쪽은 다시 그리지 않는다(object-host 와 같은 규칙).
// 선택 도구에서 지금 쪽이면 목록을 미리 읽는다(개정 1 D18′ — 첫 누름의 스피너를 줄인다).
import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { ImageDrawEntry } from "../app/image-draw-store.ts";
import { docPageGeometry } from "../app/object-edit.ts";
import type { Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { imageEditsOn, type ImageEdit } from "../core/image-edits.ts";
import type { ImageBusy } from "./image-draw-busy.ts";
import type { ObjectHost } from "./object-host.ts";

export interface PageImages {
  readonly entry: ImageDrawEntry;
  readonly edits: readonly ImageEdit[];
  readonly selected: number | null;
  /** 이 쪽의 판정 중 그림(없으면 null) */
  readonly busy: ImageBusy | null;
  /** 쪽의 보이는 회전 전부(docPageGeometry — 손잡이 상자의 화면 각·키보드 옮기기 방향이 쓴다. 갈기 맞춤은 편집의 fitRotation) */
  readonly rotation: Rotation;
}

const IDLE: ImageDrawEntry = Object.freeze({ state: "idle" });
const NO_EDITS: readonly ImageEdit[] = Object.freeze([]);
const noSubscribe = () => () => {};

/** 그 쪽의 그림 값. host.drawn 이 없으면 null(기존 그림을 고르지 않는다) */
export function usePageImages(host: ObjectHost, page: PageId, fallback: Rotation, prefetch: boolean): PageImages | null {
  const drawn = host.drawn;
  // 목록 칸은 캐시와 앱 상태(쪽이 차례에 있는지) 둘에 기댄다 — 둘 다 듣는다
  const subscribeEntry = useCallback((l: () => void) => {
    if (drawn === undefined) return () => {};
    const a = drawn.draws.subscribe(l), b = host.store.subscribe(l);
    return () => (a(), b());
  }, [drawn, host]);
  const entry = useSyncExternalStore(subscribeEntry, useCallback(() => drawn?.draws.get(page) ?? IDLE, [drawn, page]));
  const edits = useSyncExternalStore(host.store.subscribe, useCallback(() => {
    const present = host.store.getState().doc?.history.present;
    return present === undefined ? NO_EDITS : imageEditsOn(present, page);
  }, [host, page]));
  const selected = useSyncExternalStore(host.store.subscribe, useCallback(() => {
    const sel = host.store.getState().imageSel;
    return sel !== null && sel.page === page ? sel.draw : null;
  }, [host, page]));
  const busy = useSyncExternalStore(drawn?.busy.subscribe ?? noSubscribe, useCallback(() => {
    const b = drawn?.busy.get() ?? null;
    return b !== null && b.page === page ? b : null;
  }, [drawn, page]));
  const rotation = useSyncExternalStore(host.store.subscribe, useCallback(() => docPageGeometry(host.store.getState(), page)?.rotation ?? fallback, [host, page, fallback]));
  useEffect(() => {
    if (prefetch && drawn !== undefined) drawn.draws.prefetch(page);
  }, [prefetch, drawn, page, entry]);
  return drawn === undefined ? null : { entry, edits, selected, busy, rotation };
}
