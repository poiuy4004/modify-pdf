// 썸네일 패널에 파일을 끌어 놓아 끼워 넣기(과제 12, 스펙 4.3-1). 놓일 틈은 쪽 끌어 옮기기(과제 11)와 같은 계산이다 — 들어올 때
// 목록 자리를 한 번 재고(measureList), 움직일 때 이분 탐색(dropSlot)으로 틈을 찾아 같은 줄(DropLine)을 그 자리에 둔다.
// 패널 위의 사건은 맡았다고 적어(file-drop-claim.ts) 창 전체 놓기(바꿔 열기)가 받지 않게 한다. 끼워 넣는 중·보기 전용이면
// 놓기 효과를 none 으로 보이고, 그래도 놓이면(합성 사건 등) 열지 않고 막힌 이유만 알린다. React 밖의 평범한 객체다.
// 과제 14: 그림 파일만 끌어 오면 맡지 않는다 — 창 전체 놓기가 지금 쪽에 그림으로 넣는다(PDF 끼워 넣기 자리가 아니다).
import type { PageId } from "../core/doc-state.ts";
import { dropSlot, slotLineY } from "../core/drag-plan.ts";
import type { ViewPage } from "../core/view-pages.ts";
import { allImageFiles, draggedImagesOnly, filesFromTransfer } from "../app/drop-files.ts";
import { measureList, type ListMeasure } from "./drag-measure.ts";
import { listenAll } from "./dom-listen.ts";
import { claimFileDrop, hasDraggedFiles } from "./file-drop-claim.ts";
import type { Geometries } from "./usePageGeometries.ts";

export interface PanelDropDeps {
  views: readonly ViewPage[];
  geo: Geometries;
  /** 놓을 수 없는 이유(끼워 넣는 중·보기 전용). null 이면 받는다 */
  blocked: string | null;
  /** 놓인 파일과 폴더 수, 넣을 자리(이 쪽 뒤, null 은 맨 앞) */
  onFiles(files: File[], folders: number, afterId: PageId | null): void;
  onBlocked(reason: string): void;
}

export interface PanelDropElements {
  pane: HTMLElement;
  list: HTMLElement;
  line: HTMLElement;
}

/** 놓인 틈 → 넣을 자리(이 쪽 뒤, 맨 앞은 null) */
function slotAfterId(views: readonly ViewPage[], slot: number): PageId | null {
  return slot === 0 ? null : (views[slot - 1]?.id ?? views.at(-1)?.id ?? null);
}

/** 놓인 파일을 넘긴다(막혔으면 이유만 알린다). 파일 목록은 사건 안에서 동기로 읽는다 */
function takeDrop(e: DragEvent, d: PanelDropDeps, slot: number): void {
  if (d.blocked !== null) return d.onBlocked(d.blocked);
  if (!e.dataTransfer) return;
  const { files, folders } = filesFromTransfer(e.dataTransfer);
  if (files.length === 0 && folders === 0) return;
  d.onFiles(files, folders, slotAfterId(d.views, slot));
}

/** 놓일 틈과 그 줄: 목록 자리를 들어올 때 한 번 재고(나가거나 놓으면 버린다), 틈은 이분 탐색 */
class SlotLine {
  private readonly els: PanelDropElements;
  private readonly deps: () => PanelDropDeps;
  private measure: ListMeasure | null = null;

  constructor(els: PanelDropElements, deps: () => PanelDropDeps) {
    this.els = els;
    this.deps = deps;
  }

  /** 목록 자리. 붙은 항목이 없으면 빈 자리(맨 앞에 넣는다) */
  private measured(): ListMeasure {
    if (this.measure !== null) return this.measure;
    const { views, geo } = this.deps();
    const item = this.els.list.querySelector<HTMLElement>("[data-thumb-id]");
    this.measure = item === null ? { spans: [], gap: 0 } : measureList(this.els.list, item, Number(item.dataset.thumbPos), views, geo);
    return this.measure;
  }

  slotAt(clientY: number): number {
    return dropSlot(this.measured().spans, clientY - this.els.list.getBoundingClientRect().top);
  }

  show(clientY: number): void {
    const { list, line } = this.els;
    const m = this.measured();
    const y = list.offsetTop + slotLineY(m.spans, this.slotAt(clientY), m.gap);
    line.style.transform = `translateY(${y}px)`;
    line.toggleAttribute("data-on", true);
  }

  hide(): void {
    this.els.line.removeAttribute("data-on");
    this.measure = null;
  }
}

export class PanelFileDrop {
  private readonly deps: () => PanelDropDeps;
  private readonly line: SlotLine;
  private depth = 0;
  private readonly off: () => void;
  constructor(els: PanelDropElements, deps: () => PanelDropDeps) {
    this.deps = deps;
    this.line = new SlotLine(els, deps);
    this.off = listenAll([
      [els.pane, "dragenter", ((e: DragEvent) => void (hasDraggedFiles(e) && this.depth++)) as EventListener],
      [els.pane, "dragover", this.onOver as EventListener],
      [els.pane, "dragleave", this.onLeave as EventListener],
      [els.pane, "drop", this.onDrop as EventListener],
    ]);
  }

  detach(): void {
    this.off();
    this.line.hide();
  }

  private readonly onOver = (e: DragEvent): void => {
    if (!hasDraggedFiles(e)) return;
    if (draggedImagesOnly(e.dataTransfer)) return this.line.hide();
    claimFileDrop(e);
    e.preventDefault();
    const blocked = this.deps().blocked !== null;
    if (e.dataTransfer) e.dataTransfer.dropEffect = blocked ? "none" : "copy";
    void (blocked ? this.line.hide() : this.line.show(e.clientY));
  };

  private readonly onLeave = (e: DragEvent): void => {
    if (!hasDraggedFiles(e)) return;
    this.depth = Math.max(0, this.depth - 1);
    if (this.depth === 0) this.line.hide();
  };

  private readonly onDrop = (e: DragEvent): void => {
    if (!hasDraggedFiles(e)) return;
    // 그림만이면 창 전체 놓기가 받는다(자리 줄만 걷는다)
    const imagesOnly = e.dataTransfer !== null && allImageFiles(filesFromTransfer(e.dataTransfer).files);
    const slot = imagesOnly ? null : this.line.slotAt(e.clientY);
    this.depth = 0;
    this.line.hide();
    if (slot === null) return;
    claimFileDrop(e);
    e.preventDefault();
    takeDrop(e, this.deps(), slot);
  };
}
