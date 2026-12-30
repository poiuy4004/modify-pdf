import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import type { EditScroll, FitMode, LoadedSource, PageJump } from "../app/app-store.ts";
import { scaleForZoom, type PageGeometry } from "../core/coords.ts";
import type { PageId, SourceId } from "../core/doc-state.ts";
import type { ViewPage } from "../core/view-pages.ts";
import { zoomByWheel } from "../core/zoom.ts";
import { createFailureNotice } from "../core/page-failure-notice.ts";
import { isPageOnScreen } from "../core/page-busy.ts";
import { contentWidth, FALLBACK_GEOMETRY, isUsableGeometry, layoutPages, renderRange, type PageBox } from "../core/page-layout.ts";
import { BlankPageView } from "./BlankPageView.tsx";
import { PageView } from "./PageView.tsx";
import { useDevicePixelRatio } from "./useDevicePixelRatio.ts";
import { useFreshOr } from "./useFreshOr.ts";
import type { Geometries } from "./usePageGeometries.ts";
import { useJumpScroll } from "./useJumpScroll.ts";
import { usePageRenderer } from "./usePageRenderer.ts";
import { useSelectionPages } from "./useSelectionPages.ts";
import { releaseTextLayerCaches } from "../viewer/text-layer.ts";
import type { PageRenderer, ResolveDraw } from "../viewer/page-renderer.ts";
import type { PreviewStore } from "../viewer/preview-store.ts";
import { usePaneViewport } from "./usePaneViewport.ts";
import { usePaneSize } from "./usePaneSize.ts";
import { useFitZoom } from "./useFitZoom.ts";
import { useWheelZoom } from "./useWheelZoom.ts";
import { useZoomScroll, type ZoomAnchor } from "./useZoomScroll.ts";
import { useFindJump, useFindScrollIntent, usePageFinds, type FindView } from "./usePageFinds.ts";
import type { PageFind } from "./useFindHighlights.ts";
import { useRelayoutScroll } from "./useRelayoutScroll.ts";
import type { ObjectHost } from "./object-host.ts";
import { PreviewStatusRegion } from "./PreviewWaitNote.tsx";
import "./DocumentPane.css";

interface Props {
  /** 편집 순서의 그릴 쪽(useViewPages) */
  pages: readonly ViewPage[];
  /** 열린 원본들: 쪽마다 글자층을 만들 PDF.js 문서와 큰 그림 쪽 목록 */
  sources: ReadonlyMap<SourceId, LoadedSource>;
  /** 쪽 번호 → 그릴 곳(useDrawSources). 문서가 열려 있는 동안 그대로다 — 그리기 관리자를 다시 만들지 않는다 */
  resolve: ResolveDraw;
  /** 개체 있는 쪽의 원래 쪽 밑그림(useDrawSources — 개체가 바뀌어 새 판을 기다리는 동안 보인다, page-renderer.ts). 없으면 두지 않는다 */
  resolveBase?: ResolveDraw;
  /** 편집 뒤 스크롤 요청. seq 가 바뀌면 배치를 새로 잡은 레이아웃 단계에서 한 번 맞춘다 */
  editScroll: EditScroll | null;
  /** 자리(0부터)로 잡은 쪽 크기(보기 전용 문서는 어림 → 실제). 썸네일 패널과 함께 쓰려고 위(DocumentWorkspace)에서 받는다 */
  geo: Geometries;
  /** 쪽 이동 요청(goToPage) */
  jump: PageJump | null;
  /** 그리기 관리자가 바뀔 때 알린다. 썸네일은 이것이 조용할 때만 그린다 */
  onRenderer: (renderer: PageRenderer | null) => void;
  zoom: number;
  fit: FitMode;
  /** 사용자가 휠로 바꾼 배율 */
  onZoom: (zoom: number) => void;
  /** 맞춤이 계산한 배율 */
  onFitApplied: (zoom: number) => void;
  onCurrentPage: (pageIndex: number) => void;
  /** 앱 수준 상태 알림에 일회성 문구를 넣는다(쪽 그리기 실패) */
  onAnnounce: (text: string) => void;
  /** 찾기(과제 13). 막대가 닫혀 있으면 null */
  find: FindView | null;
  /** 미리보기 저장소(3단계 과제 9): 준비되면 다시 계획하고, 쪽이 기다림·실패를 보인다 */
  previews: PreviewStore;
  /** 그려 둘 쪽(보이는 쪽 먼저, 그다음 앞뒤)을 알린다 — 미리보기 요청(usePreviewDemand)에 쓴다 */
  onWanted: (ids: readonly PageId[]) => void;
  /** 쪽 → 보일 내용 판(끄는 동안의 중간 판 — 설계 결정 21, 과제 12). 바뀌면 그리기 관리자가 다시 계획한다 */
  override?: ReadonlyMap<PageId, string>;
  /** 개체 층(과제 12)이 앱에서 받는 것. 없으면 개체 층을 두지 않는다 */
  objectHost?: ObjectHost | null;
}

// 그릴 쪽 가운데 크기를 쓸 수 없는 쪽(실패로 보인다)과 실제로 그릴 쪽(자리 → 쪽 번호. 빈 쪽은 그리기 관리자에 보내지 않는다)
function useWantedPages(range: readonly number[], visible: Visible, views: readonly ViewPage[], pages: readonly PageGeometry[], known: (i: number) => boolean) {
  const unusable = useCallback((i: number) => known(i) && pages[i] !== undefined && !isUsableGeometry(pages[i]), [known, pages]);
  // 그릴 쪽: 원본 쪽, 그리고 개체가 있는 빈 쪽(미리보기 PDF 로 그린다 — 3단계 과제 9)
  const drawnId = useCallback((i: number): PageId[] => {
    const v = views[i];
    return v !== undefined && (v.kind === "source" || v.content !== "") ? [v.id] : [];
  }, [views]);
  const wanted = useMemo(() => range.filter((i) => known(i) && !unusable(i)).flatMap(drawnId), [range, known, unusable, drawnId]);
  const visibleIds = useMemo(() => (visible === null ? [] : range.filter((i) => i >= visible.first && i <= visible.last).flatMap(drawnId)), [range, visible, drawnId]);
  return { wanted, visibleIds, unusable };
}

type Visible = { first: number; last: number } | null;

// 쪽 그리기 실패 알림: 이 문서에서 처음 실패한 쪽만(DocumentPane 은 문서마다 새로 만들어진다). 그리기 관리자는 쪽 번호로
// 알리므로 지금 자리로 바꿔 "n쪽"으로 읽는다
function useFailureNotice(views: readonly ViewPage[], onAnnounce: (text: string) => void) {
  const notice = useMemo(() => createFailureNotice(onAnnounce), [onAnnounce]);
  const positions = useRef(new Map<PageId, number>());
  useLayoutEffect(() => {
    positions.current = new Map(views.map((p, i) => [p.id, i]));
  }, [views]);
  const onFailed = useCallback((id: PageId) => {
    const pos = positions.current.get(id);
    if (pos !== undefined) notice(pos);
  }, [notice]);
  return { notice, onFailed };
}

// 원본마다 큰 그림 상한에 걸린 원본 쪽 번호
function useLargeImages(sources: ReadonlyMap<SourceId, LoadedSource>) {
  return useMemo(() => {
    const out = new Map<SourceId, ReadonlySet<number>>();
    for (const [id, s] of sources) if (s.largeImagePages !== null && s.largeImagePages.length > 0) out.set(id, new Set(s.largeImagePages));
    return out;
  }, [sources]);
}

// Ctrl/⌘ + 휠: 포인터를 기준점으로 배율을 바꾼다. 최신 배율은 ref 로 들고(한 프레임에 두 번 와도 이어서 계산)
function useWheelZoomTo(ref: RefObject<HTMLElement | null>, zoom: number, anchorRef: RefObject<ZoomAnchor | null>, onZoom: (z: number) => void) {
  const zoomRef = useRef(zoom);
  useLayoutEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);
  const onWheel = useCallback(
    (delta: number, anchor: ZoomAnchor) => {
      const next = zoomByWheel(zoomRef.current, delta);
      if (next === zoomRef.current) return;
      zoomRef.current = next;
      anchorRef.current = anchor;
      onZoom(next);
    },
    [anchorRef, onZoom],
  );
  useWheelZoom(ref, onWheel);
}

// 보이는 쪽과 앞뒤 1쪽의 그리기: 크기를 읽어 두고(ensure), 쓸 수 없는 쪽은 실패로 알리고, 나머지를 그리기 관리자에 요청한다.
// 처음 맞춤 전(fit "initial")에는 요청하지 않는다. 보이는 범위를 지금 배치로 아직 다시 재지 않았으면(fresh 가 거짓 — 편집으로
// 순서가 바뀐 직후) 옛 자리 번호를 새 순서에 대지 않는다: 그대로 대면 엉뚱한 쪽을 범위 밖으로 놓았다가 다시 그린다. 앞 요청을
// 그대로 두고, ensure·실패 알림도 그 한 번은 건너뛴다(다시 재면 곧 새 범위로 온다)
function usePaneRendering(input: {
  views: readonly ViewPage[];
  geo: Geometries;
  visible: Visible;
  fresh: boolean;
  fit: FitMode;
  scale: number;
  dpr: number;
  resolve: ResolveDraw;
  resolveBase: ResolveDraw | undefined;
  onAnnounce: (text: string) => void;
}) {
  const { views, geo, visible, fresh, fit, scale, dpr, resolve, resolveBase, onAnnounce } = input;
  const range = useMemo(() => renderRange(visible, views.length), [visible, views.length]);
  const { known, ensure } = geo;
  const { wanted, visibleIds, unusable } = useWantedPages(range, visible, views, geo.pages, known);
  useEffect(() => void (fresh && ensure(range)), [fresh, ensure, range]);
  const failure = useFailureNotice(views, onAnnounce);
  useEffect(() => void (fresh && range.filter(unusable).forEach(failure.notice)), [fresh, range, unusable, failure.notice]);
  const next = useMemo(() => (fit === "initial" ? null : { wanted, visible: visibleIds, scale, dpr }), [fit, wanted, visibleIds, scale, dpr]);
  const request = useFreshOr(fresh, next);
  const { renderer, busy } = usePageRenderer(resolve, request, failure.onFailed, resolveBase);
  return { renderer, busy, unusable, wanted, visibleIds };
}

// 미리보기가 준비되거나 바뀌면 그리기 관리자가 마지막 요청으로 바로 다시 계획한다(그릴 곳이 바뀌었다 — 3단계 과제 9).
// 그려 둘 쪽(보이는 쪽 먼저)은 위로 알려 미리보기를 요청하게 한다
function usePaneRefreshOnPreview(previews: PreviewStore, renderer: PageRenderer | null, ids: { wanted: readonly PageId[]; visibleIds: readonly PageId[] }, onWanted: (ids: readonly PageId[]) => void, override: ReadonlyMap<PageId, string> | undefined) {
  useEffect(() => (renderer === null ? undefined : previews.subscribe(() => renderer.refresh())), [previews, renderer]);
  // 중간 판이 바뀌면(끌기 시작·걷기 — 과제 12) 이미 준비된 판이어도 저장소가 알리지 않으므로 여기서 다시 계획한다
  useEffect(() => renderer?.refresh(), [renderer, override]);
  const { wanted, visibleIds } = ids;
  useEffect(() => onWanted([...new Set([...visibleIds, ...wanted])]), [wanted, visibleIds, onWanted]);
}

/** 쪽 하나를 그릴 때 DocumentPane 에서 받는 값 */
interface SheetCtx {
  readonly views: readonly ViewPage[];
  readonly geo: Geometries;
  readonly scale: number;
  readonly objectHost: ObjectHost | null;
  readonly current: number;
  readonly override: ReadonlyMap<PageId, string> | undefined;
  readonly previews: PreviewStore;
  readonly pageCount: number;
  readonly renderer: PageRenderer | null;
  readonly unusable: (i: number) => boolean;
  readonly selectionHeld: ReadonlySet<number>;
  readonly pageFind: (i: number) => PageFind | null;
  readonly visible: Visible;
  readonly large: ReadonlyMap<SourceId, ReadonlySet<number>>;
}

/** 자리 i 의 쪽: 개체 없는 빈 쪽은 흰 쪽 상자, 그 밖은 PageView. 끄는 동안은 중간 판을 보인다(그 판의 미리보기를 기다림·실패로) */
function pageElement(i: number, box: PageBox, c: SheetCtx) {
  const p = c.views[i];
  if (p === undefined) return null;
  const geometry = c.geo.pages[i] ?? FALLBACK_GEOMETRY;
  if (p.source === null && p.content === "") {
    return <BlankPageView key={p.id} index={i} box={box} id={p.id} geometry={geometry} drawRotation={p.drawRotation} scale={c.scale} objectHost={c.objectHost} current={i === c.current} />;
  }
  return (
    <PageView key={p.id} id={p.id} blank={p.source === null} content={c.override?.get(p.id) ?? p.content} rotation={p.rotation} previews={c.previews}
      drawRotation={p.drawRotation} index={i} pageCount={c.pageCount} box={box} renderer={c.renderer} unusable={c.unusable(i)} geometry={geometry}
      objectHost={c.objectHost} current={i === c.current} scale={c.scale} holdsSelection={c.selectionHeld.has(i)} find={c.pageFind(i)}
      onScreen={isPageOnScreen(i, c.visible)} largeImage={p.source !== null && (c.large.get(p.source)?.has(p.sourceIndex) ?? false)} />
  );
}

// 가운데 문서 영역: 모든 쪽의 자리를 실제 크기로 잡고, 보이는 쪽과 앞뒤 1쪽만 그린다(스펙 4.3).
// 키보드로 스크롤할 수 있는 이름 붙은 영역이다(PageUp·PageDown·Home·End·화살표는 브라우저 기본 동작).
// 배율이 바뀌면 이미 그린 캔버스를 새 크기로 늘려 보이다가 새 그림이 오면 바꾼다(page-renderer). 스켈레톤으로 돌아가지 않는다.
// 처음 맞춤을 적용하기 전(fit "initial")에는 그리지 않는다(배율 1 로 그렸다 버리지 않게).
// 2단계(과제 9): 쪽은 편집 순서대로 놓고(React key 는 쪽 번호 — 순서만 바뀐 쪽은 그림·글자층을 그대로 쓴다), 그리기는 쪽
// 번호로 요청한다. 빈 쪽은 흰 쪽 상자(BlankPageView).
// 3단계(과제 9): 개체 있는 쪽은 미리보기 PDF 로 그린다(resolve — useDrawSources). 개체 있는 빈 쪽도 PageView 로 그린다.
export function DocumentPane(props: Props) {
  const { pages: views, sources, resolve, editScroll, geo, jump, onRenderer, zoom, fit, onZoom, onFitApplied, onCurrentPage, onAnnounce, find, previews, onWanted } = props;
  const { override, objectHost = null, resolveBase } = props;
  const ref = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<ZoomAnchor | null>(null);
  const dpr = useDevicePixelRatio();
  const size = usePaneSize(ref);
  const paneWidth = size.width;
  const layout = useMemo(() => layoutPages(geo.pages, zoom, paneWidth), [geo.pages, zoom, paneWidth]);
  const relayout = useMemo(() => ({ zoom, pages: geo.pages }), [zoom, geo.pages]);
  const order = useMemo(() => views.map((p) => p.id), [views]);
  useRelayoutScroll(ref, layout, relayout, useMemo(() => ({ scroll: editScroll, order }), [editScroll, order]));
  useZoomScroll(ref, layout, zoom, anchorRef);
  const { visible, current, pin, layout: measured } = usePaneViewport(ref, layout);
  useJumpScroll(ref, layout, jump, pin, editScroll?.seq ?? 0);
  useFindScrollIntent(ref, jump, find);
  useFindJump(ref, layout, find, pin);
  const pageFind = usePageFinds(find);
  useFitZoom({ fit, pane: size.metrics, pages: geo.pages, currentPage: current, zoom }, anchorRef, onFitApplied);
  useWheelZoomTo(ref, zoom, anchorRef, onZoom);
  const pageCount = layout.boxes.length;
  const scale = scaleForZoom(zoom);
  const { renderer, busy, unusable, wanted, visibleIds } = usePaneRendering({ views, geo, visible, fresh: measured === layout, fit, scale, dpr, resolve, resolveBase, onAnnounce });
  usePaneRefreshOnPreview(previews, renderer, { wanted, visibleIds }, onWanted, override);
  const large = useLargeImages(sources);
  useEffect(() => onCurrentPage(current), [onCurrentPage, current]);
  useEffect(() => onRenderer(renderer), [onRenderer, renderer]);
  const selectionHeld = useSelectionPages(ref);
  useEffect(() => releaseTextLayerCaches, []); // 문서를 닫으면 글자층 글꼴 측정 캐시를 놓는다(DocumentPane 은 문서마다 새로)

  const sheet: SheetCtx = { views, geo, scale, objectHost, current, override, previews, pageCount, renderer, unusable, selectionHeld, pageFind, visible, large };
  return (
    <div ref={ref} className="doc-pane" data-doc-pane="" role="region" aria-label="문서" tabIndex={0} aria-busy={busy || undefined}>
      <div className="doc-pane__sheet" style={{ width: contentWidth(layout, paneWidth), height: layout.totalHeight }}>
        {layout.boxes.map((box, i) => pageElement(i, box, sheet))}
      </div>
      <PreviewStatusRegion />
    </div>
  );
}
