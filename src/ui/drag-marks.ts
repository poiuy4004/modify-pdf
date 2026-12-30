// 끄는 동안의 표시 켜고 끄기(과제 11): 끄는 쪽 흐리게(data-dragged), 패널 표시(data-dragging), 장수 글자, 포인터 캡처.
// 끝낼 때 모두 걷는다(여러 번 불러도 된다).
export interface MarkTargets {
  pane: HTMLElement;
  line: HTMLElement;
  badge: HTMLElement;
  pointerId: number;
}

export class DragMarks {
  private readonly t: MarkTargets;
  private marked: HTMLElement[] = [];

  constructor(t: MarkTargets) {
    this.t = t;
  }

  show(items: HTMLElement[], badgeText: string): void {
    const { pane, badge, pointerId } = this.t;
    this.marked = items;
    for (const el of items) el.dataset.dragged = "";
    pane.dataset.dragging = "";
    badge.textContent = badgeText;
    // 캡처: 패널·창 밖으로 나가도 떼기를 받는다. 누름이 이미 끝났으면(드문 경합) 던진다 — 그때는 창의 떼기·blur 가 정리한다
    try {
      pane.setPointerCapture(pointerId);
    } catch {
      // 캡처 없이도 창에서 사건을 받으므로 그대로 둔다
    }
  }

  clear(): void {
    const { pane, line, badge, pointerId } = this.t;
    for (const el of this.marked) delete el.dataset.dragged;
    this.marked = [];
    delete pane.dataset.dragging;
    line.removeAttribute("data-on");
    badge.removeAttribute("data-on");
    if (pane.hasPointerCapture(pointerId)) pane.releasePointerCapture(pointerId);
  }
}
