// 끄는 동안의 화면(과제 11): 놓일 자리 줄·장수 표시·끄는 쪽 흐리게·저절로 스크롤. React 상태를 건드리지 않고 DOM 의
// data 속성·transform 만 바꾼다(스펙 6.3 — 3,000쪽에서도 포인터가 움직일 때 다시 그리기 없음). 놓일 틈은 끌기를 시작할 때 쌓아 둔
// 자리 배열에서 이분 탐색으로 찾고(drag-measure.ts), 저절로 스크롤은 requestAnimationFrame 한 줄기로만 돈다 — 속도(px/초)에 프레임
// 사이의 실제 경과 시간을 곱해 움직이고(주사율과 상관없는 빠르기), 끝 띠에 계속 머물면 빨라진다. 더 움직일 수 없거나 끝 띠를 벗어나면
// 멈추고, 다음 포인터 움직임이 다시 돌린다. 휠 등으로 패널이 스크롤돼도 줄을 다시 맞춘다. 끝나면(end) 줄기를 멈추고 표시를 모두 걷는다.
// 스크롤 한 걸음의 계산은 drag-autoscroll.ts, 표시 켜고 끄기는 drag-marks.ts.
import type { PageId } from "../core/doc-state.ts";
import { dropSlot, slotLineY } from "../core/drag-plan.ts";
import type { ViewPage } from "../core/view-pages.ts";
import { AutoScroll } from "./drag-autoscroll.ts";
import { DragMarks } from "./drag-marks.ts";
import { measureList, type ListMeasure } from "./drag-measure.ts";
import type { Geometries } from "./usePageGeometries.ts";

/** 포인터 옆 장수 표시의 어긋남(px) — 커서에 가리지 않게 오른쪽 아래 */
const BADGE_OFFSET_PX = 14;

export interface DragViewInput {
  pane: HTMLElement;
  list: HTMLElement;
  line: HTMLElement;
  badge: HTMLElement;
  /** 누른 항목(li)과 그 자리 */
  item: HTMLElement;
  pos: number;
  views: readonly ViewPage[];
  geo: Geometries;
  /** 선택 밖의 쪽 하나를 끈다(아니면 선택 전부 — aria-selected 인 항목을 흐리게) */
  single: boolean;
  pointerId: number;
}

/** 놓기 결과: 끌기 시작 때의 순서, 끄는 쪽(문서 순서), 놓일 틈 */
export interface DropResult {
  order: readonly PageId[];
  ids: readonly PageId[];
  slot: number;
}

/** 흐리게 할 항목(li): 선택 밖의 쪽 하나를 끌면 누른 항목, 아니면 붙어 있는 항목 가운데 끄는 쪽 */
function draggedItems(input: DragViewInput, ids: readonly PageId[]): HTMLElement[] {
  const { list, item, single } = input;
  if (single) return [item];
  const set = new Set(ids);
  return [...list.querySelectorAll<HTMLElement>("[data-thumb-id]")].filter((el) => set.has(el.dataset.thumbId ?? ""));
}

/** 마지막 포인터 자리와 requestAnimationFrame 한 줄기: 프레임마다 한 번 step 을 부르고, step 이 true 면 다음 프레임도 */
class PointerFrames {
  x = 0;
  y = 0;
  private frame = 0;
  private readonly step: (now: number) => boolean;

  constructor(step: (now: number) => boolean) {
    this.step = step;
  }

  pointer(x: number, y: number): void {
    this.x = x;
    this.y = y;
    if (this.frame === 0) this.frame = requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    if (this.step(now)) this.frame = requestAnimationFrame(this.tick);
  };

  stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
}

export class DragView {
  private readonly input: DragViewInput;
  private readonly measure: ListMeasure;
  /** 끌기 시작 때의 순서와 끄는 쪽(문서 순서) */
  private readonly plan: Omit<DropResult, "slot">;
  private readonly scroll: AutoScroll;
  private readonly marks: DragMarks;
  /** 한 프레임: 끝 띠면 스크롤하고, 놓일 틈·줄·장수 자리를 맞춘다. 더 스크롤할 수 있으면 다음 프레임도 */
  private readonly frames = new PointerFrames((now) => {
    const going = this.scroll.step(now, this.frames.x, this.frames.y);
    placeIndicators(this.input, this.measure, this.frames.x, this.frames.y);
    return going;
  });

  constructor(input: DragViewInput, order: readonly PageId[], ids: readonly PageId[]) {
    this.input = input;
    this.plan = { order, ids };
    this.measure = measureList(input.list, input.item, input.pos, input.views, input.geo);
    this.scroll = new AutoScroll(input.pane);
    this.marks = new DragMarks(input);
  }

  /** 휠·스크롤 막대로 패널이 움직였다: 포인터 밑 항목이 바뀌었으니 다음 프레임에 줄을 다시 맞춘다(과제 11 검토 Minor 2) */
  private readonly onScroll = (): void => this.frames.pointer(this.frames.x, this.frames.y);

  /** 표시를 켠다: 끄는 쪽 흐리게, 장수 글자, 포인터 캡처, 패널 스크롤 듣기 */
  begin(badgeText: string, x: number, y: number): void {
    this.marks.show(draggedItems(this.input, this.plan.ids), badgeText);
    this.input.pane.addEventListener("scroll", this.onScroll, { passive: true });
    this.frames.pointer(x, y);
  }

  /** 포인터가 움직였다: 다음 프레임에 자리를 다시 본다(프레임마다 한 번) */
  pointer(x: number, y: number): void {
    this.frames.pointer(x, y);
  }

  /** 놓을 자리를 마지막 포인터 자리로 한 번 더 맞춰 돌려준다 */
  finish(): DropResult {
    return { ...this.plan, slot: placeIndicators(this.input, this.measure, this.frames.x, this.frames.y) };
  }

  /** 줄기를 멈추고 표시를 모두 걷는다(캡처도 놓는다). 여러 번 불러도 된다 */
  end(): void {
    this.frames.stop();
    this.scroll.reset();
    this.input.pane.removeEventListener("scroll", this.onScroll);
    this.marks.clear();
  }
}

/** 놓일 틈을 찾아 줄을 그 자리에, 장수를 포인터 옆에 둔다. 포인터가 패널 밖이면 줄을 감춘다(거기서 떼면 취소). 놓일 틈을 돌려준다 */
function placeIndicators(input: DragViewInput, measure: ListMeasure, x: number, y: number): number {
  const { pane, list, line, badge } = input;
  const r = pane.getBoundingClientRect();
  const inside = x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  const slot = dropSlot(measure.spans, y - list.getBoundingClientRect().top);
  const lineY = list.offsetTop + slotLineY(measure.spans, slot, measure.gap);
  line.style.transform = `translateY(${lineY}px)`;
  line.toggleAttribute("data-on", inside);
  badge.style.transform = `translate(${x + BADGE_OFFSET_PX}px, ${y + BADGE_OFFSET_PX}px)`;
  badge.toggleAttribute("data-on", true);
  return slot;
}
