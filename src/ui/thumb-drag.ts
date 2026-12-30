// 썸네일 끌어 옮기기의 사건 처리(과제 11, 계획 설계 결정 13 — HTML5 끌어 놓기가 아니라 포인터 이벤트로 직접).
// 사건을 상태 기계(core/drag-machine.ts) 입력으로 바꾸는 것은 thumb-drag-input.ts, 나온 효과대로 표시(drag-view.ts)를 켜고 끄고
// 편집을 보내는 것은 여기. React 밖의 평범한 객체다: useThumbDrag 가 붙이고 뗀다.
import type { PageId } from "../core/doc-state.ts";
import { DRAG_IDLE, dragTransition, type DragInput, type DragPhase } from "../core/drag-machine.ts";
import { draggedPages, isNoopDrop, slotBefore } from "../core/drag-plan.ts";
import type { Selection } from "../core/selection.ts";
import type { ViewPage } from "../core/view-pages.ts";
import { dragBadgeText } from "../app/edit-text.ts";
import { ClickSwallow } from "./click-swallow.ts";
import { DragView, type DropResult } from "./drag-view.ts";
import { thumbButtonOf } from "./thumb-focus.ts";
import { listenDragInput, type DragInputSink } from "./thumb-drag-input.ts";
import { revealInPane } from "./usePanelFollow.ts";
import type { Geometries } from "./usePageGeometries.ts";
import type { ThumbSelectActions } from "./useThumbKeys.ts";

/** 끌기가 쓰는 최신 값(그릴 때마다 바뀐다) */
export interface DragDeps {
  views: readonly ViewPage[];
  geo: Geometries;
  selection: Selection;
  actions: ThumbSelectActions;
}

export interface DragElements {
  pane: HTMLElement;
  list: HTMLElement;
  line: HTMLElement;
  badge: HTMLElement;
}

/** 누른 항목(li)과 그 쪽 번호·자리 */
interface Pressed {
  id: PageId;
  pos: number;
  item: HTMLElement;
}

function pressedOf(list: HTMLElement, target: EventTarget | null): Pressed | null {
  if (!(target instanceof Element)) return null;
  const item = target.closest<HTMLElement>("[data-thumb-id]");
  const id = item?.dataset.thumbId;
  if (item === null || id === undefined || !list.contains(item)) return null;
  return { id, pos: Number(item.dataset.thumbPos), item };
}

/** 끄는 쪽(선택 안의 쪽을 누르면 선택 전부, 아니면 그 쪽 하나)으로 표시를 켠다. 누른 항목이 없거나 사라졌으면 null */
function openView(els: DragElements, deps: DragDeps, pressed: Pressed | null, at: { pointerId: number; x: number; y: number }): DragView | null {
  if (pressed === null || !pressed.item.isConnected) return null;
  const { views, geo, selection } = deps;
  const order = views.map((p) => p.id);
  const ids = draggedPages(selection, order, pressed.id);
  const single = !selection.ids.has(pressed.id);
  const view = new DragView({ ...els, item: pressed.item, pos: pressed.pos, views, geo, single, pointerId: at.pointerId }, order, ids);
  view.begin(dragBadgeText(ids.length, pressed.pos + 1), at.x, at.y);
  return view;
}

/**
 * 놓은 뒤 옮긴 쪽들이 보이게 한다. 항목을 옮기면 브라우저의 스크롤 고정(overflow-anchor)이 보이던 항목을 붙잡아, 보이는 곳 위에서
 * 빠져나간 만큼 패널이 되감겨 놓은 자리가 화면 밖으로 밀릴 수 있다. 마지막 쪽 → 첫 쪽 순으로 드러내 첫 쪽이 늘 보인다
 */
function revealDropped(els: DragElements, ids: readonly PageId[]): void {
  for (const id of [ids[ids.length - 1], ids[0]]) {
    const item = id === undefined ? null : thumbButtonOf(els.list, id)?.closest<HTMLElement>("[data-thumb-pos]");
    if (item) revealInPane(els.pane, item);
  }
}

/** 놓기: 순서가 바뀌는 자리면 편집 한 번(이력 한 칸), 그대로면 아무것도 하지 않는다(알림도 없다). 다음 프레임에 옮긴 쪽을 드러낸다 */
function commitDrop(els: DragElements, deps: DragDeps, result: DropResult | undefined): void {
  if (result === undefined || isNoopDrop(result.order, result.ids, result.slot)) return;
  deps.actions.dropPages(result.ids, slotBefore(result.order, result.slot));
  requestAnimationFrame(() => revealDropped(els, result.ids));
}

/** 사건 처리(thumb-drag-input.ts 의 DragInputSink): 상태 기계를 돌리고 효과대로 표시를 켜고 끈다 */
export class ThumbDrag implements DragInputSink {
  private state: DragPhase = DRAG_IDLE;
  private pressed: Pressed | null = null;
  private view: DragView | null = null;
  private readonly clicks = new ClickSwallow();
  private readonly els: DragElements;
  private readonly deps: () => DragDeps;
  private readonly off: () => void;
  readonly click = this.clicks.onClick;

  constructor(els: DragElements, deps: () => DragDeps) {
    this.els = els;
    this.deps = deps;
    this.off = listenDragInput(els.pane, this);
  }

  readonly phase = (): DragPhase => this.state;

  press(target: EventTarget | null): boolean {
    this.pressed = pressedOf(this.els.list, target);
    return this.pressed !== null && this.deps().actions.moveBlocked() === null;
  }

  /** 끄는 중이면 취소한다(끄는 동안 편집 상태가 바뀌었을 때) */
  readonly cancel = (): void => this.feed({ type: "cancel" });

  detach(): void {
    this.off();
    this.stop();
  }

  feed(input: DragInput): void {
    const { phase, effect } = dragTransition(this.state, input);
    this.state = phase;
    if (effect === "start" && input.type === "move") this.view = openView(this.els, this.deps(), this.pressed, input);
    if (effect === "start" && this.view === null) return this.cancel();
    else if (effect === "move" && input.type === "move") this.view?.pointer(input.x, input.y);
    else if (effect === "drop") commitDrop(this.els, this.deps(), this.stop());
    else if (effect === "cancel" || effect === "cancel-release") this.stop();
    if (effect === "drop" || effect === "cancel-release" || effect === "release") this.clicks.arm();
  }

  /** 표시를 걷는다. 끄는 중이었으면 마지막 포인터 자리로 맞춘 놓기 결과를 돌려준다 */
  private stop(): DropResult | undefined {
    const result = this.view?.finish();
    this.view?.end();
    this.view = null;
    return result;
  }
}
