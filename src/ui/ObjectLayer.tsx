// 개체 층(3단계 과제 12): 쪽 상자 위에 정확히 겹치는 층 하나(쪽 상자 정수 px — 캔버스·글자층과 같은 늘림, object-layer-geometry.ts).
// 아래에서 위로: 덧그리기(ObjectSketch — 보이는 그림에 없는 개체·끄는 중인 개체) → 개체 요소(ObjectElements — 누르기·포커스·이름) →
// 테두리·손잡이(ObjectHandles) → 영역 고르기 사각형. 층 자체는 포인터를 받지 않고(글자층 글자 고르기가 그대로 된다), 개체 요소·손잡이만 받는다.
// 누르기·끌기는 쪽 요소 전체에서 듣는다(useObjectPointer — 빈 곳·글자층 위의 영역 고르기 포함).
// 넣기 도구(과제 13·15·16)는 useObjectPointer 의 도구 자리(onDown 의 tool !== "select")에서 손을 뗀 누르기를 같은 쪽 요소에서
// tool-pointer.ts(useToolPointer)가 받아 도구 처리기(INSERT_TOOLS)에 넘긴다. 끄는 중 모습은 host.draft 로 덧그리기 층에 더한다.
// 과제 14: 쪽에 끌어 놓은 그림 파일(useImageDrop)과, 그림을 읽는 동안 놓일 자리의 스켈레톤(ImagePlaceholder — 덧그리기 바로 위).
// 과제 15: 텍스트 도구(text-tool.ts)와, 이 쪽에서 쓰는 중인 상자의 입력 칸(TextEditor — 맨 위). 고치는 상자는 덧그리지 않는다(입력 칸이 보인다).
// 과제 16: 글자 표시 도구(mark-tool.ts — 영역 칠하기; 글자 위 누르기는 mark-select.ts 가 글 선택으로)와 메모 도구(note-tool.ts).
// 4단계 A(과제 12): 두 번 누르기에서 텍스트 상자·다른 개체가 없으면 쪽의 글 줄 고치기(useLineDoubleClick)와 누른 자리의 기다림 스피너(LineHitWait).
// 메모 아이콘은 덧그리기(쪽 공간)가 아니라 NoteIcons 가 화면에 똑바로 그린다(덧붙임 A7 — 화면 미리보기에서는 메모를 뺀다). 이 쪽의 메모 창
// (NotePopover)은 문서 영역에 옮겨 그린다. 선택 도구에서 고른 메모를 누르면 연다(useNoteClick).
// 5단계 A 과제 6: 기존 그림 — 키보드 요소(ImageDrawElements — 개체 요소 뒤)와 그림 층(ImageDrawLayer — 개체 손잡이 위: 고친 그림 모서리 표시·
// 고른 그림 윤곽·손잡이·판정 중 스피너), 목록을 기다리는 누른 자리 스피너·실패 문구. 누르기는 개체 층 누르기 차례에 끼워 그림 끌기 훅이 받는다(useImageDrawing).
// 과제 7: 고른 그림의 막대([지우기]·[갈아 끼우기] — ImageBarSlot). Tab 차례를 위해 그림 요소 층 안, 고른 그림 요소 바로 뒤에 둔다(수정 1).
// 5단계 B1 과제 11b: 그림 층 위에 가리기 영역 층(RedactSlot — 늦게 불러온 덩어리의 RedactLayer). 가리기 도구의 누르기는 대리 처리기(redactToolProxy)가
// 덩어리의 redactTool 로 넘긴다. 적용된 영역에 걸친 메모 아이콘은 흐리게 + 취소선(M17 — NoteIcons).
import { memo, useCallback, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { pageBoxSize } from "../core/page-layout.ts";
import { sketchTargets } from "../core/object-drag.ts";
import { layerMatrix } from "../core/object-layer-geometry.ts";
import type { ObjectId } from "../core/objects.ts";
import type { PageGeometry, Point, Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { GestureCtx } from "./object-gesture.ts";
import { usePageDraft, usePageItems, usePageSelection, useHostTool, type ObjectHost, type PageItem } from "./object-host.ts";
import { ObjectElements, focusQuietly } from "./ObjectElements.tsx";
import { ObjectHandles } from "./ObjectHandles.tsx";
import { ObjectSketch } from "./ObjectSketch.tsx";
import { useObjectPointer, type PointerView } from "./useObjectPointer.ts";
import { inkTool } from "./ink-tool.ts";
import { shapeTool } from "./shape-tool.ts";
import { textTool } from "./text-tool.ts";
import { useTextSession } from "./text-session.ts";
import { TextEditor } from "./TextEditor.tsx";
import { useLineDoubleClick } from "./useLineDoubleClick.ts";
import { LineHitWait } from "./LineHitWait.tsx";
import { useFocusAfterWriting } from "./text-focus.ts";
import { useToolPointer, type ToolHandler } from "./tool-pointer.ts";
import { ImagePlaceholder } from "./ImagePlaceholder.tsx";
import { useImageDrop } from "./useImageTool.ts";
import { markTool } from "./mark-tool.ts";
import { useMarkPage } from "./useMarkPage.ts";
import { noteTool } from "./note-tool.ts";
import { useNoteLayer } from "./useNoteLayer.ts";
import { NoteIcons } from "./NoteIcons.tsx";
import { NotePopover } from "./NotePopover.tsx";
import { useNoteClick } from "./useNoteClick.ts";
import { ImageDrawElements } from "./ImageDrawElements.tsx";
import { ImageDrawOverlay } from "./ImageDrawLayer.tsx";
import { ImageBarSlot } from "./ImageDrawBar.tsx";
import { useImageDrawing } from "./useImageDrawing.ts";
import type { PageObject } from "../core/objects.ts";
import { redactToolProxy } from "./redact-chunk.ts";
import { FormSlot } from "./FormSlot.tsx";
import { RedactSlot } from "./RedactSlot.tsx";
import "./ObjectLayer.css";

interface Props {
  readonly page: PageId;
  /** 그 쪽의 화면 크기(PageView 의 geometry — 캔버스·글자층과 같은 값, 그리는 회전 포함) */
  readonly geometry: PageGeometry;
  readonly drawRotation: Rotation;
  readonly scale: number;
  /** 보이는 캔버스 그림의 내용 판(PageRenderView.src.content). 그림이 없는데 스켈레톤이면 null(덧그리지 않는다), 흰 빈 쪽이면 "" */
  readonly drawnContent: string | null;
  readonly host: ObjectHost;
  /** 지금 쪽(개체 요소에 Tab 으로 들어온다) */
  readonly current: boolean;
}

/** 넣기 도구의 포인터 처리기(과제 13: 도형·선·그리기, 과제 15: 텍스트, 과제 16: 글자 표시·메모, 5단계 B1 과제 11b: 가리기 — 덩어리의 처리기로 넘기는 대리) */
const INSERT_TOOLS: readonly ToolHandler[] = [shapeTool, inkTool, textTool, markTool, noteTool, redactToolProxy];

/** 덧그릴 개체: 보이는 그림에 없는 것과 끄는 중인 것(끄는 모습으로) — 그리는 순서대로 */
function sketchItems(items: readonly PageItem[], drawnContent: string | null, preview: PointerView["preview"]): readonly PageItem[] {
  if (drawnContent === null) return [];
  const missing = new Set(sketchTargets(items, drawnContent));
  const out: PageItem[] = [];
  for (const it of items) {
    if (it.obj.kind === "note") continue; // 메모는 NoteIcons
    const moved = preview?.[it.id];
    if (moved !== undefined) out.push({ id: it.id, obj: moved });
    else if (missing.has(it.id)) out.push(it);
  }
  return out;
}

/** 고른 개체(끄는 중이면 끄는 모습) */
function selectedItems(items: readonly PageItem[], selected: readonly ObjectId[], preview: PointerView["preview"]): readonly PageItem[] {
  return items.filter((it) => selected.includes(it.id)).map((it) => (preview?.[it.id] === undefined ? it : { id: it.id, obj: preview[it.id]! }));
}

/** 덧그리기(아직 넣지 않은 개체 모습 포함)와 고른 개체(끄는 중이면 끄는 모습) */
function useLayerSketch(items: readonly PageItem[], drawnContent: string | null, preview: PointerView["preview"], draft: PageObject | null, editing: ObjectId | null, selected: readonly ObjectId[]) {
  const sketch = useMemo(() => {
    const out = sketchItems(items, drawnContent, preview).filter((it) => it.id !== editing);
    return draft === null ? out : [...out, { id: "draft", obj: draft }];
  }, [items, drawnContent, preview, draft, editing]);
  const chosen = useMemo(() => selectedItems(items, selected, preview), [items, selected, preview]);
  return { sketch, chosen };
}

/** 개체 요소(번호) 또는 문서 영역(null)에 조용히 포커스(고름을 바꾸지 않고, 스크롤하지 않는다) */
function useLayerFocus(rootRef: RefObject<HTMLDivElement | null>, quietFocus: RefObject<boolean>): (id: ObjectId | null) => void {
  return useCallback((id: ObjectId | null) => {
    const root = rootRef.current;
    if (id !== null) return focusQuietly(root?.querySelector<HTMLElement>(`[data-object-id="${CSS.escape(id)}"]`) ?? null, quietFocus, true);
    const pane = root?.closest<HTMLElement>("[data-doc-pane]");
    if (pane != null && !pane.contains(document.activeElement)) pane.focus({ preventScroll: true });
    else if (document.activeElement instanceof HTMLElement && document.activeElement.matches(".object-el")) pane?.focus({ preventScroll: true });
  }, [rootRef, quietFocus]);
}

/** 쪽 요소에서 듣는 도구·끌어 놓기·두 번 누르기·글자 표시·메모 누르기(차례 그대로). 글 줄을 기다리는 누른 자리를 돌려준다 */
function useLayerGestures(hostRef: RefObject<HTMLElement | null>, ctxRef: RefObject<GestureCtx | null>, host: ObjectHost): Point | null {
  useToolPointer(hostRef, ctxRef, INSERT_TOOLS);
  useImageDrop(hostRef, ctxRef); // 그림 파일을 이 쪽에 끌어 놓기(과제 14)
  const lineWait = useLineDoubleClick(hostRef, ctxRef, host); // 텍스트 상자 두 번 누르기로 고치기(과제 15), 없으면 쪽의 글 줄(4단계 A 과제 12)
  useMarkPage(hostRef, ctxRef); // 글자 표시 도구로 글자를 골라 칠하기(과제 16)
  useNoteClick(hostRef, ctxRef, host); // 고른 메모 누르기로 열기(과제 16)
  return lineWait;
}

function ObjectLayerImpl({ page, geometry, drawRotation, scale, drawnContent, host, current }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const items = usePageItems(host, page);
  const selected = usePageSelection(host, page);
  const tool = useHostTool(host);
  const matrix = useMemo(() => layerMatrix(geometry, scale), [geometry, scale]);
  const size = pageBoxSize(geometry, scale);
  const quietFocus = useRef(false);
  // 포인터를 받는 곳은 쪽 요소(이 층의 부모) — 글자층·빈 곳을 모두 덮는다
  const hostRef = useMemo(() => ({ get current() { return rootRef.current?.parentElement ?? null; } }), []);
  const ctxRef = useRef<GestureCtx | null>(null);
  const onFocus = useLayerFocus(rootRef, quietFocus);
  const img = useImageDrawing(host, page, geometry, tool, current, hostRef, ctxRef, onFocus); // 기존 그림(5단계 A 과제 6)
  useLayoutEffect(() => {
    ctxRef.current = rootRef.current === null ? null : { host, page, geometry, scale, layer: rootRef.current, items, selected, ...img.ctx };
  });
  const view = useObjectPointer(hostRef, ctxRef, onFocus);
  const lineWait = useLayerGestures(hostRef, ctxRef, host);
  const draft = usePageDraft(host, page);
  const session = useTextSession(host.text?.session);
  const writing = session !== null && session.draft.page === page ? session : null;
  const editing = writing?.draft.id ?? null;
  const { icons, noting, anchor: noteAnchor } = useNoteLayer(host, page, items, drawnContent, view.preview, drawRotation);
  useFocusAfterWriting(writing !== null || noting !== null, selected, onFocus); // 입력 칸·메모 창이 닫혀 포커스를 잃으면 고른 개체로
  const { sketch, chosen } = useLayerSketch(items, drawnContent, view.preview, draft, editing, selected);
  return (
    <div className="object-layer" ref={rootRef} data-tool={tool} data-dragging={view.preview !== null || view.marquee !== null ? "" : undefined}>
      <ObjectSketch width={size.width} height={size.height} matrix={matrix} drawRotation={drawRotation} items={sketch} assets={host.assets} />
      <NoteIcons width={size.width} height={size.height} matrix={matrix} icons={icons} />
      {host.images !== undefined && <ImagePlaceholder page={page} progress={host.images.progress} matrix={matrix} drawRotation={drawRotation} />}
      <ObjectElements host={host} page={page} items={items} selected={selected} matrix={matrix} drawRotation={drawRotation} geometry={geometry}
        current={current} quietFocus={quietFocus} tool={tool} />
      {img.images !== null && <ImageDrawElements host={host} page={page} targets={img.targets} selected={img.images.selected} matrix={matrix} drawRotation={drawRotation}
        current={current} quietFocus={quietFocus} tool={tool}
        bar={<ImageBarSlot host={host} page={page} img={img} width={size.width} height={size.height} matrix={matrix} box={geometry.box} />} />}
      <ObjectHandles width={size.width} height={size.height} matrix={matrix} selected={chosen} drawRotation={drawRotation} />
      <ImageDrawOverlay img={img} width={size.width} height={size.height} matrix={matrix} box={geometry.box} />
      <RedactSlot page={page} host={host} geometry={geometry} matrix={matrix} tool={tool} current={current} />
      <FormSlot page={page} host={host} geometry={geometry} scale={scale} />
      {view.marquee !== null && <div className="object-marquee" aria-hidden="true" style={{ left: view.marquee.x, top: view.marquee.y, width: view.marquee.w, height: view.marquee.h }} />}
      {noting !== null && noteAnchor !== null && (
        <NotePopover key={noting.id ?? `new:${noting.at.x},${noting.at.y}`} host={host} draft={noting} at={noteAnchor} matrix={matrix} layer={rootRef.current} />
      )}
      {host.lines !== undefined && <LineHitWait at={lineWait} />}
      {writing !== null && <TextEditor key={writing.draft.id ?? "new"} host={host} session={writing} items={items} matrix={matrix} drawRotation={drawRotation} />}
    </div>
  );
}

export const ObjectLayer = memo(ObjectLayerImpl);
