// 가리기 도구의 포인터 처리기(5단계 B1 과제 11b — 계획 D2·D21·D22). 포인터 틀은 3단계 tool-pointer.ts 그대로다(문턱 3px·한 프레임·Esc·실행 취소·창 흐려짐
// 취소, 쪽 안으로 죈 점과 죄기 전 점). 개체 층이 늦게 불러온 덩어리의 이 처리기를 redact-chunk.ts 의 대리 처리기로 부른다.
//  - 빈 자리를 끌면 영역 하나(redact-add). 너비·높이가 1pt(REDACT_MIN_SIZE) 보다 작으면 넣지 않는다. 사각형은 쪽 공간 두 점의 경계 상자 — 돌린 쪽에서도
//    돌리기 전 쪽 공간이다(D2 — 쪽 회전은 90° 단위라 화면에서 똑바른 사각형이 쪽 공간에서도 똑바르다).
//  - 적용 전 영역을 끌면 옮기기, 꼭짓점(REDACT_HANDLE_PX 안)을 끌면 크기(redact-move). 적용된 영역은 누르면 고르기(포커스)만 — 끌면 까닭을 알린다(D21).
//  - 누른 영역은 고른다 = 그 영역 요소에 포커스(키·목록이 포커스한 영역을 다룬다). 빈 자리를 누르면 영역 고름을 푼다(문서 영역으로).
//  - 새로 그린 영역은 그려진 뒤(다음 프레임) 그 요소에 포커스 — 그린 바로 뒤 화살표·Delete 가 그 영역에 듣는다(과제 11b 수정 1차 — 검토 Minor 1).
//  - 끄는 동안의 모습은 redactPreview(쪽별 하나)에 두고 영역 층(RedactLayer)이 그린다. 놓거나 취소하면 걷는다.
import type { ToolId } from "../app/app-store.ts";
import { pageSpaceSize, type Box, type Point } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { layerMatrix, matrixScale } from "../core/object-layer-geometry.ts";
import { areaHit, draggedRect, drawnRect, type AreaHit } from "../core/redact-draw.ts";
import { redactionsOn } from "../core/redactions.ts";
import { REDACT_AREA_TEXT } from "../app/redact-text.ts";
import type { GestureCtx } from "./object-gesture.ts";
import { addArea, changeArea, type RedactTell } from "./redact-edit.ts";
import type { ToolHandler, ToolSession } from "./tool-pointer.ts";

/** 꼭짓점을 잡는 여유(층 px) — 손잡이 그림(RedactLayer.css 8px)의 절반보다 넉넉하게 */
export const REDACT_HANDLE_PX = 6;

/** 끄는 중인 영역 모습: 새 영역(id null)이거나 옮기는 영역 */
export interface RedactPreview {
  readonly id: number | null;
  readonly rect: Box;
}

/** 쪽별 끄는 모습(한 번에 한 쪽만 끈다). 영역 층이 구독한다 */
function createPreviewStore() {
  const by = new Map<PageId, RedactPreview>();
  const subs = new Set<() => void>();
  return {
    get: (page: PageId): RedactPreview | null => by.get(page) ?? null,
    set(page: PageId, v: RedactPreview | null): void {
      const old = by.get(page) ?? null;
      if (old === v || (old !== null && v !== null && old.id === v.id && old.rect.every((c, i) => c === v.rect[i]))) return;
      if (v === null) by.delete(page);
      else by.set(page, v);
      subs.forEach((f) => f());
    },
    subscribe(f: () => void): () => void {
      subs.add(f);
      return () => void subs.delete(f);
    },
  };
}

export const redactPreview = createPreviewStore();

/** 층 안의 그 영역 요소(없으면 null — 시험의 가짜 층은 querySelector 가 없다) */
export function areaElement(root: { querySelector?: unknown } | null | undefined, id: number): HTMLElement | null {
  if (root == null || typeof root.querySelector !== "function") return null;
  return (root as HTMLElement).querySelector<HTMLElement>(`[data-redact-id="${id}"]`);
}

/** 영역 요소가 그려진 뒤(다음 프레임) 그 요소에 포커스(프레임 함수가 없는 곳 — 노드 시험 — 에서는 아무것도 하지 않는다) */
export function focusAreaSoon(root: { querySelector?: unknown } | null | undefined, id: number): void {
  if (typeof globalThis.requestAnimationFrame !== "function") return;
  globalThis.requestAnimationFrame(() => areaElement(root, id)?.focus({ preventScroll: true }));
}

/** 누른 영역을 고른다(그 요소에 포커스), 빈 자리면 영역 고름을 푼다(포커스가 영역 요소면 문서 영역으로) */
function pickArea(ctx: GestureCtx, hit: AreaHit | null): void {
  const layer = ctx.layer as HTMLElement & { querySelector?: unknown };
  if (hit !== null) return void areaElement(layer, hit.id)?.focus({ preventScroll: true });
  if (typeof layer.querySelector !== "function") return;
  const active = document.activeElement as { hasAttribute?: unknown } | null;
  if (typeof active?.hasAttribute === "function" && (active as Element).hasAttribute("data-redact-id")) layer.closest<HTMLElement>("[data-doc-pane]")?.focus({ preventScroll: true });
}

function begin(ctx: GestureCtx, _tool: ToolId, at: Point): ToolSession {
  const { host, page } = ctx;
  const present = host.store.getState().doc?.history.present;
  const areas = present === undefined ? [] : redactionsOn(present, page);
  const tol = REDACT_HANDLE_PX / (matrixScale(layerMatrix(ctx.geometry, ctx.scale)) || 1);
  const hit = areaHit(areas, at, tol);
  const size = pageSpaceSize(ctx.geometry);
  const tell: RedactTell = { say: host.status, refuse: host.report };
  pickArea(ctx, hit);
  const area = hit === null ? undefined : areas.find((r) => r.id === hit.id);
  let inside = at, raw = at;
  // 지금 포인터 자리의 영역(넣을 것·바꿀 것). null 이면 아직 없음·너무 작음
  const shown = (): Box | null => {
    if (hit === null) return drawnRect(at, inside);
    if (area === undefined || area.applied) return null;
    return draggedRect(area.rect, hit.part, at, raw, size);
  };
  return {
    move(points, _shift, passed, rawPoints) {
      inside = points.at(-1) ?? inside;
      raw = rawPoints.at(-1) ?? raw;
      const rect = passed ? shown() : null;
      redactPreview.set(page, rect === null ? null : { id: hit?.id ?? null, rect });
    },
    finish(_shift, passed) {
      redactPreview.set(page, null);
      if (!passed) return;
      if (hit === null) {
        const rect = shown();
        const id = rect === null ? null : addArea(host, page, rect, tell);
        if (id !== null) focusAreaSoon(ctx.layer as { querySelector?: unknown }, id);
        return;
      }
      if (area === undefined) return;
      if (area.applied) return tell.refuse(REDACT_AREA_TEXT.appliedFixed);
      const rect = shown();
      if (rect === null) return tell.refuse(REDACT_AREA_TEXT.tooSmall);
      changeArea(host, page, area.id, rect, hit.part === "move" ? "move" : "resize", tell);
    },
    cancel() {
      redactPreview.set(page, null);
    },
  };
}

export const redactTool: ToolHandler = { tools: new Set<ToolId>(["redact"]), begin };
