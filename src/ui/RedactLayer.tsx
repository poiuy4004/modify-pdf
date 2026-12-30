import { useLayoutEffect, useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from "react";
import type { ToolId } from "../app/app-store.ts";
import { REDACT_AREA_TEXT } from "../app/redact-text.ts";
import { applyMatrix, type Box, type Matrix, type PageGeometry } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import type { Redaction } from "../core/redactions.ts";
import type { ObjectHost } from "./object-host.ts";
import { useAreaViews, type AreaView } from "./redact-area-view.ts";
import { redactPreview, areaElement } from "./redact-gesture.ts";
import { redactKeyCommand, runRedactKey } from "./redact-keys.ts";
import "./RedactLayer.css";

export interface RedactLayerProps {
  readonly page: PageId;
  readonly host: ObjectHost;
  /** 그 쪽의 가리기 영역(지금 상태, id 차례) */
  readonly areas: readonly Redaction[];
  /** 그 쪽의 화면 크기(그리는 회전 포함) */
  readonly geometry: PageGeometry;
  /** 쪽 공간 → 층 px(layerMatrix) */
  readonly matrix: Matrix;
  readonly tool: ToolId;
  /** 보기의 지금 쪽(영역 요소가 Tab 으로 들어온다) */
  readonly current: boolean;
}

// 가리기 영역 층(5단계 B1 과제 11b — 계획 D21·D22, 개정 1 M17). 개체 층 안, 그림 층 위에 둔다(RedactSlot — 덩어리를 받은 뒤에만).
//  - 적용 전 영역: 빗금 상자(아직 파일에 아무 영향이 없다 — D3). 적용된 영역: 테두리만(검은 상자는 가린 미리보기가 그린다 — D21, 과제 10).
//  - 막힌 영역: 오른쪽 위 작은 「!」 표시. 까닭은 title 이 아니라 영역 요소의 aria-describedby(숨은 글)와 「이 쪽의 가리기」 목록으로 읽는다.
//  - 영역 요소마다 role="button" 하나(포커스 = 고름). 가리기 도구에서만 Tab 정지점·누르기를 받는다(다른 도구에서는 보이기만 — 누르기는 밑의 개체로).
//    키는 그 요소의 keydown(redact-keys.ts — 포커스가 그 영역일 때만), 끌기는 개체 층의 도구 포인터(redact-gesture.ts — 자리 계산)가 받는다.
//  - 고른(포커스한) 적용 전 영역은 꼭짓점 손잡이 넷을 보인다(CSS :focus). 끄는 동안의 모습은 redactPreview 의 점선 상자.
//  - 포커스한 영역이 사라지면(지우기·실행 취소) 그 자리의 다음 영역, 없으면 앞 영역, 영역이 없으면 문서 영역으로 포커스를 옮긴다.
// 기다리는 데이터가 없다(상태에서 바로 그린다) — 로딩 표시 없음.

/** 쪽 공간 사각형 → 층 px 상자(쪽 회전은 90° 단위라 두 꼭짓점의 경계 상자) */
function layerBox(rect: Box, m: Matrix): { left: number; top: number; width: number; height: number } {
  const a = applyMatrix(m, { x: rect[0], y: rect[1] }), b = applyMatrix(m, { x: rect[2], y: rect[3] });
  return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
}

const CORNERS = ["nw", "ne", "se", "sw"] as const;

/** 마지막으로 포커스한 영역(id·차례)을 기억했다가 그 요소가 사라지고 포커스가 빠졌으면 이웃 영역(없으면 문서 영역)으로 */
function useAreaFocusKeeper(rootRef: RefObject<HTMLDivElement | null>, areas: readonly Redaction[]): { onFocus: (id: number) => void; onBlur: () => void } {
  const last = useRef<{ id: number; index: number } | null>(null);
  useLayoutEffect(() => {
    const l = last.current;
    if (l === null || areas.some((r) => r.id === l.id)) return;
    last.current = null;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    const next = areas[Math.min(l.index, areas.length - 1)];
    const el = next === undefined ? null : areaElement(rootRef.current, next.id);
    (el ?? rootRef.current?.closest<HTMLElement>("[data-doc-pane]"))?.focus({ preventScroll: true });
  });
  return {
    onFocus: (id) => void (last.current = { id, index: Math.max(0, areas.findIndex((r) => r.id === id)) }),
    // 포커스가 다른 곳으로 옮겨 갔다(요소는 그대로) — 기억을 놓는다. 사라지는 중이면 다음 차례에 끊겨 있어 기억이 남는다
    onBlur: () => {
      const l = last.current;
      queueMicrotask(() => {
        if (l !== null && last.current === l && areaElement(rootRef.current, l.id)?.isConnected === true) last.current = null;
      });
    },
  };
}

interface AreaProps {
  readonly view: AreaView;
  readonly matrix: Matrix;
  readonly active: boolean;
  readonly tabStop: 0 | -1;
  readonly hintId: string;
  readonly reasonId: string;
  readonly onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => void;
  readonly onFocus: () => void;
  readonly onBlur: () => void;
}

function Area({ view, matrix, active, tabStop, hintId, reasonId, onKeyDown, onFocus, onBlur }: AreaProps) {
  const { area, reason, label, reasonText } = view;
  const cls = `redact-area redact-area--${area.applied ? "applied" : "pending"}${reason === null ? "" : " redact-area--blocked"}`;
  return (
    <div className={cls} role={active ? "button" : undefined} tabIndex={active ? tabStop : undefined} aria-label={active ? label : undefined}
      aria-describedby={active ? (reason === null ? hintId : `${hintId} ${reasonId}`) : undefined} data-redact-id={area.id}
      onKeyDown={active ? onKeyDown : undefined} onFocus={onFocus} onBlur={onBlur} style={layerBox(area.rect, matrix)}>
      {reason !== null && <span className="redact-area__mark" aria-hidden="true">!</span>}
      {active && !area.applied && CORNERS.map((c) => <span key={c} className={`redact-area__handle redact-area__handle--${c}`} aria-hidden="true" />)}
      {active && reasonText !== null && <span id={reasonId} hidden>{reasonText}</span>}
    </div>
  );
}

export function RedactLayer({ page, host, areas, geometry, matrix, tool, current }: RedactLayerProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const baseId = useId();
  const active = tool === "redact";
  const [inside, setInside] = useState(false);
  const views = useAreaViews(host, page, areas);
  const preview = useSyncExternalStore(redactPreview.subscribe, () => redactPreview.get(page));
  const keeper = useAreaFocusKeeper(rootRef, areas);
  // 도구를 바꿔 영역이 키보드에서 빠지면 그 안의 포커스를 문서 영역으로(숨긴 요소에 포커스가 남지 않게)
  useEffect(() => {
    const root = rootRef.current;
    if (!active && root !== null && root.contains(document.activeElement)) root.closest<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
  }, [active]);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    const cmd = redactKeyCommand(e);
    if (cmd === null) {
      if (e.key === " ") e.preventDefault(); // 고른 영역 위 Space: 문서가 스크롤되지 않게(포커스가 곧 고름이다)
      return;
    }
    // 개체 키(문서 영역 window 듣기)·그림 키가 같은 키로 고른 개체를 옮기거나 지우지 않게 여기서 멈춘다
    if (runRedactKey(cmd, e.currentTarget, { host, geometryOf: () => geometry })) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const tabStop: 0 | -1 = active && (current || inside) ? 0 : -1;
  return (
    <div className="redact-layer" ref={rootRef} data-redact-page={page} data-active={active ? "" : undefined} aria-hidden={active ? undefined : true}
      onFocus={() => setInside(true)} onBlur={(e) => setInside(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))}>
      {views.map((v) => (
        <Area key={v.area.id} view={v} matrix={matrix} active={active} tabStop={tabStop} hintId={`${baseId}-${v.area.applied ? "ka" : "kp"}`}
          reasonId={`${baseId}-r${v.area.id}`} onKeyDown={onKeyDown} onFocus={() => keeper.onFocus(v.area.id)} onBlur={keeper.onBlur} />
      ))}
      {preview !== null && <div className="redact-area redact-area--preview" aria-hidden="true" style={layerBox(preview.rect, matrix)} />}
      {active && (
        <>
          <span id={`${baseId}-kp`} hidden>{REDACT_AREA_TEXT.keysPending}</span>
          <span id={`${baseId}-ka`} hidden>{REDACT_AREA_TEXT.keysApplied}</span>
        </>
      )}
    </div>
  );
}
