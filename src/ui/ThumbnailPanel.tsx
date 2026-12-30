import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties } from "react";
import type { InsertState } from "../app/app-store.ts";
import type { PageId } from "../core/doc-state.ts";
import { FALLBACK_GEOMETRY, isUsableGeometry } from "../core/page-layout.ts";
import { thumbBoxSize, thumbDpr, thumbScale } from "../core/thumbnails.ts";
import { redactedView, type ViewPage } from "../core/view-pages.ts";
import type { PageRenderer, ResolveDraw } from "../viewer/page-renderer.ts";
import type { PreviewStore } from "../viewer/preview-store.ts";
import type { ThumbnailRenderer } from "../viewer/thumbnail-renderer.ts";
import { pictureWaiting } from "../viewer/redact-view.ts";
import { noSubscribe } from "./no-subscribe.ts";
import type { Platform } from "../app/shortcuts.ts";
import type { Selection } from "../core/selection.ts";
import { DragBadge, DropLine } from "./DropLine.tsx";
import { InsertRow, InsertSlot } from "./InsertRow.tsx";
import type { PanelDropDeps } from "./panel-file-drop.ts";
import { usePanelFileDrop } from "./usePanelFileDrop.ts";
import { ThumbnailItem, type ActivateModifiers } from "./ThumbnailItem.tsx";
import type { NotesSource } from "./thumb-notes.ts";
import { useDevicePixelRatio } from "./useDevicePixelRatio.ts";
import { useFreshOr } from "./useFreshOr.ts";
import type { Geometries } from "./usePageGeometries.ts";
import { usePanelFollow } from "./usePanelFollow.ts";
import { useStagedMount } from "./useStagedMount.ts";
import { useThumbFocusRestore } from "./useThumbFocusRestore.ts";
import { useThumbDrag } from "./useThumbDrag.ts";
import { useThumbKeys, type ThumbSelectActions } from "./useThumbKeys.ts";
import { useThumbnailRenderer } from "./useThumbnailRenderer.ts";
import { useThumbVisibility } from "./useThumbVisibility.ts";
import "./ThumbnailPanel.css";

interface Props {
  /** 편집 순서의 그릴 쪽 — 목록의 항목 하나 = 쪽 하나(key 는 쪽 번호라 순서를 바꿔도 항목을 다시 만들지 않는다) */
  pages: readonly ViewPage[];
  /** 자리(0부터)로 잡은 쪽 크기 */
  geo: Geometries;
  /** 쪽 번호 → 그릴 곳(문서가 열려 있는 동안 그대로) */
  resolve: ResolveDraw;
  /** 현재 쪽(목록 순번) */
  currentPos: number;
  /** 문서 영역의 그리기 관리자. 조용할 때만 썸네일을 그린다 */
  gate: PageRenderer | null;
  onGoTo: (pos: number) => void;
  /** 썸네일 선택(앱 상태 — 이력에 넣지 않는다) */
  selection: Selection;
  platform: Platform;
  /** 선택·삭제 동작(usePageEdit) */
  actions: ThumbSelectActions;
  /** 끼워 넣는 중(과제 12) — 넣을 자리에 진행 줄을 연다 */
  insert: InsertState | null;
  onCancelInsert: () => void;
  /** 패널에 파일을 놓아 끼워 넣기(과제 12): 막힌 이유·놓인 파일·막혔을 때 */
  fileDrop: Pick<PanelDropDeps, "blocked" | "onFiles" | "onBlocked">;
  /** 미리보기 저장소(3단계 과제 9): 썸네일도 같은 미리보기로 그린다 */
  previews: PreviewStore;
  /** 그려 둘 썸네일의 쪽을 알린다(미리보기 요청) */
  onWanted: (ids: readonly PageId[]) => void;
  /** 그 판의 메모 아이콘(과제 16 — 미리보기는 메모를 빼고 그린다). 없으면 그리지 않는다 */
  notes?: NotesSource | null;
}

/** 넣을 자리(목록 순번): afterId 의 다음. null 은 맨 앞, 지금 순서에 없으면 맨 뒤 */
function insertPos(views: readonly ViewPage[], afterId: PageId | null): number {
  if (afterId === null) return 0;
  const at = views.findIndex((p) => p.id === afterId);
  return at < 0 ? views.length : at + 1;
}

const unusableOf = (geo: Geometries, pos: number) => {
  const g = geo.pages[pos];
  return g !== undefined && geo.known(pos) && !isUsableGeometry(g);
};

// 보이는(여유 200px) 썸네일의 그리기 요청. 크기를 아직 모르는(어림) 쪽·쓸 수 없는 쪽·빈 쪽은 그리지 않는다.
// 주소는 쪽 번호, 크기·버릴 때의 거리는 목록 자리로 잰다(center·positionOf).
// 보이는 순번을 지금 목록으로 아직 다시 재지 않았으면(fresh 가 거짓 — 편집으로 순서가 바뀐 직후 한 프레임) 옛 순번을 새 목록에
// 대지 않는다: 앞 요청을 그대로 두고 ensure 도 건너뛴다(과제 9 검토 Minor 4 — 문서 영역의 usePaneRendering 과 같은 규칙)
function useThumbRequest(views: readonly ViewPage[], geo: Geometries, near: readonly number[], fresh: boolean) {
  const dpr = thumbDpr(useDevicePixelRatio());
  const { pages, known, ensure } = geo;
  // 원본 쪽과 개체 있는 빈 쪽(미리보기로 그린다 — 3단계 과제 9)
  const wanted = useMemo(() => near.flatMap((pos) => {
    const v = views[pos];
    return v !== undefined && (v.kind === "source" || v.content !== "") ? [v.id] : [];
  }), [near, views]);
  useEffect(() => void (fresh && ensure(near)), [fresh, ensure, near]);
  const positions = useMemo(() => new Map(views.map((p, pos) => [p.id, pos] as const)), [views]);
  const next = useMemo(() => {
    const scaleOf = (id: PageId) => {
      const pos = positions.get(id);
      const g = pos === undefined ? undefined : pages[pos];
      return pos === undefined || g === undefined || !known(pos) || !isUsableGeometry(g) ? null : thumbScale(g);
    };
    const center = near[Math.floor(near.length / 2)] ?? 0;
    return { wanted, scaleOf, dpr, center, positionOf: (id: PageId) => positions.get(id) ?? 0 };
  }, [wanted, pages, known, dpr, near, positions]);
  return useFreshOr(fresh, next);
}

// 패널의 aria-busy: 패널 안에 실제로 보이는 썸네일 가운데 아직 그림이 없는 것(실패·쓸 수 없는 쪽 제외)이 있다.
// 화면 밖 항목은 차례를 기다릴 뿐이라 바쁨으로 알리지 않는다 — 다 그리면(또는 실패하면) 거짓이 된다.
// 빈 쪽은 기다릴 것이 없다. 다른 회전으로 그린 그림(돌린 직후)은 아직 없는 것으로 센다(항목도 스켈레톤을 보인다).
function usePanelBusy(renderer: ThumbnailRenderer | null, views: readonly ViewPage[], geo: Geometries, onScreen: readonly number[], previews: PreviewStore) {
  // 가린 쪽의 미리보기 실패도 기다림을 끝내므로 미리보기 저장소도 구독한다(5단계 B1 과제 10 수정 1)
  const subscribe = useCallback(
    (cb: () => void) => {
      const offRenderer = (renderer?.subscribe ?? noSubscribe)(cb);
      const offPreviews = previews.subscribe(cb);
      return () => {
        offRenderer();
        offPreviews();
      };
    },
    [renderer, previews],
  );
  return useSyncExternalStore(subscribe, () =>
    onScreen.some((pos) => {
      const p = views[pos];
      if (p === undefined || (p.kind === "blank" && p.content === "") || unusableOf(geo, pos)) return false;
      const view = renderer?.view(p.id);
      // 개체 있는 빈 쪽은 미리보기가 오기 전에도 흰 상자다(기다림으로 세지 않는다). 가린 빈 쪽은 스켈레톤이라 센다(과제 10 수정 1)
      if (p.kind === "blank" && !redactedView(p)) return false;
      // 가린 쪽은 칸에 원본 캔버스가 남아 있어도 항목이 스켈레톤이다 — 보이는 것과 같은 판정(viewer/redact-view.ts pictureWaiting)
      return view === undefined || pictureWaiting(view, { id: p.id, rotation: p.rotation, content: p.content, drawRotation: p.drawRotation, unusable: false }, previews);
    }),
  );
}

/** 보이는 썸네일의 그리기 관리자와 패널의 aria-busy. 처음(아직 한 번도 재지 않음 — near 가 비어 있다)은 옛 순번이 없으니 그대로 쓴다 */
function usePanelDrawing(
  views: readonly ViewPage[], geo: Geometries, seen: { near: readonly number[]; onScreen: readonly number[]; items: unknown }, resolve: ResolveDraw, gate: PageRenderer | null,
  previews: PreviewStore,
) {
  const fresh = seen.items === views || seen.items === undefined;
  const request = useThumbRequest(views, geo, seen.near, fresh);
  const renderer = useThumbnailRenderer(resolve, gate, request);
  return { renderer, busy: usePanelBusy(renderer, views, geo, seen.onScreen, previews), wanted: request.wanted };
}

/** 미리보기가 준비되면 썸네일을 다시 계획하고, 그려 둘 썸네일의 쪽을 위로 알린다(3단계 과제 9) */
function useThumbPreviews(previews: PreviewStore, renderer: ThumbnailRenderer | null, wanted: readonly PageId[], onWanted: (ids: readonly PageId[]) => void) {
  useEffect(() => (renderer === null ? undefined : previews.subscribe(() => renderer.refresh())), [previews, renderer]);
  useEffect(() => onWanted(wanted), [wanted, onWanted]);
}

// 아직 붙이지 않은 항목들의 자리(높이만). 높이 계산은 ThumbnailPanel.css 의 .thumbs__rest 가 항목 꼴에 맞춰 한다
function RestSpacer({ count, from, geo }: { count: number; from: number; geo: Geometries }) {
  const thumbs = useMemo(() => {
    let sum = 0;
    for (let pos = from; pos < count; pos++) sum += thumbBoxSize(geo.pages[pos] ?? FALLBACK_GEOMETRY).height;
    return sum;
  }, [count, from, geo.pages]);
  const n = count - from;
  if (n <= 0) return null;
  return <li className="thumbs__rest" role="presentation" aria-hidden="true" style={{ "--rest-thumbs": `${thumbs}px`, "--rest-count": n } as CSSProperties} />;
}

/**
 * 썸네일 누름(스펙 4.1): 그냥 누르면 그 쪽만 선택하고 그 쪽으로 이동(1단계 이동 유지, 실패한 그림은 다시 그린다).
 * Ctrl+누름(mac 은 ⌘ — mac 의 Ctrl+클릭은 오른쪽 클릭이라 가로채지 않는다)은 더하거나 빼기, Shift+누름은 범위(기준 쪽이 없으면
 * 지금 쪽부터) — 둘 다 이동하지 않는다
 */
function useThumbActivate(renderer: ThumbnailRenderer | null, onGoTo: (pos: number) => void, platform: Platform, actions: ThumbSelectActions) {
  return useCallback(
    (pos: number, id: PageId, failed: boolean, e: ActivateModifiers) => {
      const toggle = platform === "mac" ? e.metaKey : e.ctrlKey;
      if (e.shiftKey) return actions.select("range", id);
      if (toggle) return actions.select("toggle", id);
      if (failed) renderer?.retry(id);
      actions.select("only", id);
      onGoTo(pos);
    },
    [renderer, onGoTo, platform, actions],
  );
}

/** 패널의 DOM 참조: 스크롤 상자·목록·놓일 자리 줄·끄는 장수·끼워 넣을 빈 항목 */
function usePanelRefs() {
  return {
    paneRef: useRef<HTMLDivElement>(null),
    listRef: useRef<HTMLOListElement>(null),
    lineRef: useRef<HTMLDivElement>(null),
    badgeRef: useRef<HTMLDivElement>(null),
    slotRef: useRef<HTMLLIElement>(null),
  };
}

// 왼쪽 쪽 목록(스펙 4.1~4.3). 모든 쪽의 자리를 실제 종횡비로 잡고, 보이는 것만 그린다(문서 영역보다 낮은 우선순위).
// 현재 쪽은 테두리(aria-current)로 표시하고 패널이 따라 스크롤한다. 누르면 그 쪽을 고르고 그 쪽으로 이동한다.
// 구조: ol(listbox, 여러 장 선택) > li(presentation, 항목 = 쪽 하나, key = 쪽 번호) > button(option). 긴 목록은 나눠 붙인다
// (useStagedMount — 첫 쪽이 먼저 뜨게). 2단계: 항목은 편집 순서대로, 빈 쪽은 흰 상자. 항목은 원시값 props 만 받아(memo) 편집·선택
// 한 번에 전체를 다시 그리지 않는다. 포커스가 놓인 썸네일이 지워지면 지금 쪽 썸네일로 포커스를 옮긴다(useThumbFocusRestore).
// 과제 11: 썸네일을 끌어 옮긴다(useThumbDrag — 놓일 자리 줄과 끄는 장수는 ref 로만 움직인다). 키보드로는 Alt+방향키(useThumbKeys).
// 과제 12: 끼워 넣는 동안 넣을 자리에 빈 항목(InsertSlot)을 열고 그 위에 진행 줄(InsertRow)을 겹친다. 파일을 패널에 끌어 놓으면
// 놓은 틈에 끼워 넣는다(usePanelFileDrop — 줄은 쪽 끌기와 같은 DropLine).
export function ThumbnailPanel(props: Props) {
  const { pages: views, geo, resolve, currentPos, gate, onGoTo, selection, platform, actions, insert, onCancelInsert, fileDrop, previews, onWanted } = props;
  const { paneRef, listRef, lineRef, badgeRef, slotRef } = usePanelRefs();
  const count = views.length;
  const { shown: mounted, reach } = useStagedMount(count, currentPos);
  const { near, onScreen, items } = useThumbVisibility(paneRef, mounted, views);
  const { renderer, busy, wanted } = usePanelDrawing(views, geo, { near, onScreen, items }, resolve, gate, previews);
  useThumbPreviews(previews, renderer, wanted, onWanted);
  usePanelFollow(paneRef, currentPos, mounted);
  const keys = useThumbKeys(views, currentPos, mounted, reach, platform, actions);
  useThumbFocusRestore(listRef, currentPos, reach);
  const onActivate = useThumbActivate(renderer, onGoTo, platform, actions);
  useThumbDrag({ paneRef, listRef, lineRef, badgeRef }, { views, geo, selection, actions });
  usePanelFileDrop({ paneRef, listRef, lineRef }, { views, geo, ...fileDrop });
  const slotAt = insert === null ? -1 : insertPos(views, insert.afterId);
  return (
    <div className="thumbs-pane" ref={paneRef} data-thumbs-pane="" data-drop-zone="insert" aria-busy={busy || undefined}>
      <ol ref={listRef} className="thumbs" role="listbox" aria-multiselectable="true" aria-label="쪽 목록" onKeyDown={keys.onKeyDown} onFocus={keys.onFocus}>
        {views.slice(0, mounted).flatMap((p, pos) => {
          const g = geo.pages[pos] ?? FALLBACK_GEOMETRY, box = thumbBoxSize(g);
          const item = (
            <ThumbnailItem
              key={p.id}
              pos={pos}
              id={p.id}
              blank={p.kind === "blank"}
              {...{ content: p.content, rotation: p.rotation, previews, geometry: g, notes: props.notes ?? null }}
              drawRotation={p.drawRotation}
              width={box.width}
              height={box.height}
              current={pos === currentPos}
              selected={selection.ids.has(p.id)}
              tabStop={pos === keys.tabStop}
              renderer={renderer}
              unusable={unusableOf(geo, pos)}
              onActivate={onActivate}
            />
          );
          return pos === slotAt ? [<InsertSlot key="insert-slot" slotRef={slotRef} />, item] : [item];
        })}
        {slotAt >= 0 && slotAt === Math.min(mounted, count) && <InsertSlot key="insert-slot" slotRef={slotRef} />}
        <RestSpacer count={count} from={mounted} geo={geo} />
      </ol>
      {insert !== null && <InsertRow insert={insert} paneRef={paneRef} slotRef={slotRef} onCancel={onCancelInsert} />}
      <DropLine lineRef={lineRef} />
      <DragBadge badgeRef={badgeRef} />
    </div>
  );
}
