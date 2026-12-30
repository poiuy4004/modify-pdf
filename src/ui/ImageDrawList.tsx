// 「이 쪽의 그림」(5단계 A 과제 7 — 계획 D21): 넣기 도구 줄 오른쪽 [이 쪽의 그림](선택 도구일 때)이 여는 지금 쪽의 그림 목록 팝오버.
//  - 행마다 "그림 n · 가로×세로 px · (옮김/지움/갈아 끼움)". 누르면 그 그림을 고르고 닫은 뒤 그 그림의 막대 첫 단추로
//    포커스·스크롤. 지운 행은 고를 수 없고 [되돌리기].
//  - 네 상태(같은 자리): 목록 전 스켈레톤 행(그 쪽 그림 수를 알면 그 수, 모르면 3 — 도형은 aria-hidden, 목록 aria-busy, 숨은 상태 문구) /
//    오류 + [다시 시도] / 빈 결과 문구(고를 수 없는 쪽은 그 까닭) / 행.
//  - 열면 팝오버로 포커스, Esc 는 닫고 단추로 돌아간다. 바깥을 누르면 닫는다. 쪽을 넘기면 그 쪽 목록으로 바뀐다(읽기는 usePageImages 가 한다).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactElement, type RefObject } from "react";
import { currentPageId } from "./object-scope.ts";
import type { AppState } from "../app/app-store.ts";
import { IMAGE_BAR_TEXT, IMAGE_BLOCK_TEXT, IMAGE_TEXT } from "../app/image-edit-text.ts";
import type { PageId } from "../core/doc-state.ts";
import { placeBelow, type Place } from "./float-place.ts";
import { imageListEmptyText, imageListRows, listSkeletonCount, revertNotice, type ImageListRow } from "./image-draw-list-rows.ts";
import type { ImageDrawWiring, ObjectHost } from "./object-host.ts";
import { toolbarButtonProps } from "./toolbar-button.ts";
import { usePageImages } from "./useImageDraws.ts";
import "./Skeleton.css";
import "./ImageDrawList.css";

/** [이 쪽의 그림] 단추의 id(팝오버 자리·포커스 되돌리기) */
export const IMAGE_LIST_BUTTON_ID = "image-list-button";
const POPOVER_GAP_PX = 4;
const VIEW_MARGIN_PX = 8;

/** 목록 전 스켈레톤 행(도형은 보조기기에 숨김 — 기다림은 목록의 aria-busy 와 숨은 상태 문구가 전한다) */
export function ImageListSkeletonRows({ count }: { readonly count: number }) {
  return Array.from({ length: count }, (_, i) => (
    <li key={i} className="image-list__row image-list__row--skeleton" aria-hidden="true"><span className="skeleton image-list__skeleton" /></li>
  ));
}

/** 고른 그림으로 포커스(스크롤): 그 그림의 막대 첫 단추(키보드로 바로 지우기·갈기 — 수정 1), 막대가 없으면(막힘 등) 쪽 위 그림 요소 */
function focusPicked(page: PageId, draw: number): void {
  const el = document.querySelector<HTMLElement>(`[data-image-page="${CSS.escape(page)}"]`);
  const bar = el?.querySelector<HTMLElement>("[data-image-bar]");
  const target = bar?.querySelector<HTMLElement>("button[tabindex='0']") ?? bar?.querySelector<HTMLElement>("button") ?? el?.querySelector<HTMLElement>(`[data-image-draw="${draw}"]`) ?? null;
  target?.focus();
}

interface RowProps { readonly row: ImageListRow; readonly selected: boolean; readonly blocked: string | null; readonly onPick: (draw: number) => void; readonly onRevert: (draw: number) => void }

function ImageListRowView({ row, selected, blocked: editBlocked, onPick, onRevert }: RowProps) {
  const text = row.status === "그대로" ? row.label : `${row.label} · (${row.status})`;
  // 가린 그림의 [되돌리기]는 막는다(5단계 B1 D28 — 편집 막힘이 앞선다)
  const blocked = editBlocked ?? (row.redacted ? IMAGE_BLOCK_TEXT.redacted : null);
  const revert = toolbarButtonProps({ disabled: blocked !== null, onPress: () => onRevert(row.draw) });
  return (
    <li className="image-list__row" data-image-row={row.draw}>
      {row.selectable
        ? <button type="button" className="image-list__pick" aria-pressed={selected} onClick={() => onPick(row.draw)}>{text}</button>
        : <span className="image-list__label">{text}</span>}
      {row.status === "지움" && (
        <button type="button" className="btn image-list__revert" data-paragraph-block="" aria-label={blocked === null ? `${IMAGE_BAR_TEXT.revert} — ${row.label}` : `${IMAGE_BAR_TEXT.revert} — ${blocked}`}
          title={blocked ?? undefined} {...revert}>{IMAGE_BAR_TEXT.revert}</button>
      )}
    </li>
  );
}

interface BodyProps {
  readonly host: ObjectHost;
  readonly page: PageId;
  /** 쪽마다 앞서 읽은 그림 수(스켈레톤 행 수 — 팝오버를 닫아도 남는다) */
  readonly known: Map<PageId, number>;
  readonly onPick: (draw: number) => void;
  readonly onRevert: (draw: number) => void;
}

/** 목록 자리의 네 상태 */
function ImageListBody({ host, page, known, onPick, onRevert }: BodyProps) {
  const images = usePageImages(host, page, 0, true); // 지금 쪽 목록을 읽는다(이미 있으면 그대로)
  const blocked = useSyncExternalStore(host.store.subscribe, () => host.objects.blockReason());
  const entry = images?.entry ?? { state: "idle" as const };
  useEffect(() => {
    if (entry.state === "ready") known.set(page, entry.list.draws.length);
  }, [entry, known, page]);
  const rows = imageListRows(entry, images?.edits ?? []);
  if (rows === "loading") {
    return (
      <>
        <ul className="image-list__rows" aria-busy="true"><ImageListSkeletonRows count={listSkeletonCount(known.get(page))} /></ul>
        <p className="visually-hidden" role="status" aria-live="polite">{IMAGE_TEXT.listLoading}</p>
      </>
    );
  }
  if (rows === "error") {
    return (
      <div className="image-list__state">
        <p role="status" aria-live="polite">{IMAGE_TEXT.listFailed}</p>
        <button type="button" className="btn" onClick={entry.state === "error" ? entry.retry : undefined}>{IMAGE_TEXT.retry}</button>
      </div>
    );
  }
  if (rows === "empty") return <p className="image-list__state">{imageListEmptyText(entry)}</p>;
  const selected = images?.selected ?? null;
  return <ul className="image-list__rows">{rows.map((row) => <ImageListRowView key={row.draw} row={row} selected={selected === row.draw} blocked={blocked} onPick={onPick} onRevert={onRevert} />)}</ul>;
}

/** 팝오버 자리: 단추 아래(자리가 없으면 위), 창 안으로 죈다. 창 크기가 바뀌면 다시 */
function usePopoverPlace(ref: RefObject<HTMLDivElement | null>): Place | null {
  const [place, setPlace] = useState<Place | null>(null);
  const [, setTick] = useState(0);
  useLayoutEffect(() => {
    const pop = ref.current, button = document.getElementById(IMAGE_LIST_BUTTON_ID);
    if (pop === null || button === null) return;
    const bounds = { left: VIEW_MARGIN_PX, top: VIEW_MARGIN_PX, right: window.innerWidth - VIEW_MARGIN_PX, bottom: window.innerHeight - VIEW_MARGIN_PX };
    const next = placeBelow(button.getBoundingClientRect(), { width: pop.offsetWidth, height: pop.offsetHeight }, bounds, POPOVER_GAP_PX);
    setPlace((old) => (old !== null && old.left === next.left && old.top === next.top ? old : next));
  });
  useEffect(() => {
    const onResize = () => setTick((n) => n + 1);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return place;
}

/** 팝오버 밖(단추 빼고 — 단추는 스스로 닫는다)을 누르면 닫는다 */
function useOutsideClose(ref: RefObject<HTMLDivElement | null>, onClose: (restore: boolean) => void): void {
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target instanceof Node ? e.target : null;
      if (t === null || ref.current?.contains(t) === true || document.getElementById(IMAGE_LIST_BUTTON_ID)?.contains(t) === true) return;
      onClose(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [ref, onClose]);
}

interface PopoverProps {
  readonly host: ObjectHost;
  readonly drawn: ImageDrawWiring;
  readonly page: PageId | null;
  readonly pageNumber: number;
  readonly known: Map<PageId, number>;
  readonly onClose: (restore: boolean) => void;
}

function ImageListPopover({ host, drawn, page, pageNumber, known, onClose }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const place = usePopoverPlace(ref);
  useOutsideClose(ref, onClose);
  // 자리를 잡아 보이게 된 뒤에 포커스(숨긴 동안은 포커스를 받지 않는다)
  const shown = place !== null;
  useEffect(() => {
    if (shown) ref.current?.focus({ preventScroll: true });
  }, [shown]);
  const title = `${IMAGE_BAR_TEXT.listButton} · ${pageNumber}쪽`;
  const onPick = (draw: number) => {
    if (page === null) return;
    drawn.select({ page, draw });
    onClose(false);
    requestAnimationFrame(() => focusPicked(page, draw));
  };
  const onRevert = (draw: number) => {
    if (page === null) return;
    const r = drawn.flow.revert(page, draw);
    host.status(revertNotice(r));
    if (!r.ok) return; // 거절이면 [되돌리기]가 남는다 — 포커스를 옮기지 않는다
    // [되돌리기]가 사라진다 — 같은 행의 고르기 단추로
    requestAnimationFrame(() => ref.current?.querySelector<HTMLElement>(`[data-image-row="${draw}"] button`)?.focus());
  };
  return (
    <div ref={ref} className="image-list" role="dialog" aria-label={title} tabIndex={-1} style={place === null ? { visibility: "hidden" } : { left: place.left, top: place.top }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        onClose(true);
      }}>
      <div className="image-list__head">
        <h2 className="image-list__title">{title}</h2>
        <button type="button" className="btn image-list__close" onClick={() => onClose(true)}>{IMAGE_BAR_TEXT.close}</button>
      </div>
      {page === null ? <p className="image-list__state">{IMAGE_TEXT.listEmpty}</p> : <ImageListBody host={host} page={page} known={known} onPick={onPick} onRevert={onRevert} />}
    </div>
  );
}

export interface ImageListButtonProps {
  readonly open: boolean;
  readonly onToggle: () => void;
}

/** 넣기 도구 줄의 [이 쪽의 그림](선택 도구일 때 — InsertToolbar 가 둔다). 도구 모음 단추라 aria-disabled(toolbarButtonProps) */
export function ImageListButton({ open, onToggle, disabled }: ImageListButtonProps & { readonly disabled: boolean }) {
  return (
    <button type="button" className="toolbar__btn insert-tools__list" id={IMAGE_LIST_BUTTON_ID} aria-haspopup="dialog" aria-expanded={open}
      {...toolbarButtonProps({ disabled, onPress: onToggle })}>{IMAGE_BAR_TEXT.listButton}</button>
  );
}

/** 편집 화면이 쓰는 「이 쪽의 그림」: 단추 값(없으면 단추를 두지 않는다)과 열린 팝오버. 선택 도구가 아니게 되면 닫는다 */
export function useImageListPopover(host: ObjectHost | null, state: AppState): { button?: ImageListButtonProps; popover: ReactElement | null } {
  const [open, setOpen] = useState(false);
  const known = useRef(new Map<PageId, number>());
  const tool = state.tool;
  useEffect(() => {
    if (tool !== "select") setOpen(false);
  }, [tool]);
  const close = useCallback((restore: boolean) => {
    setOpen(false);
    if (restore) document.getElementById(IMAGE_LIST_BUTTON_ID)?.focus();
  }, []);
  const drawn = host?.drawn;
  if (host === null || drawn === undefined) return { popover: null };
  const on = open && tool === "select";
  const popover = on ? <ImageListPopover host={host} drawn={drawn} page={currentPageId(state)} pageNumber={state.view.currentPage + 1} known={known.current} onClose={close} /> : null;
  return { button: { open: on, onToggle: () => setOpen((o) => !o) }, popover };
}
