// 끄는 동안 패널 끝 띠에서의 저절로 스크롤(과제 11). 속도(px/초 — core/drag-plan.ts)에 프레임 사이의 실제 경과 시간을 곱해
// 움직이고(주사율과 상관없는 빠르기), 끝 띠에 계속 머물면 빨라진다. 더 움직일 수 없거나 끝 띠를 벗어나면 멈춘다.
import { autoScrollAdvance, autoScrollSpeed } from "../core/drag-plan.ts";

export class AutoScroll {
  private readonly pane: HTMLElement;
  /** 끝 띠에 들어온 때(띠 밖이면 null)·방향, 앞 프레임 때, 정수로 자르고 남은 px */
  private dwellSince: number | null = null;
  private dwellDir = 0;
  private lastFrame: number | null = null;
  private carry = 0;

  constructor(pane: HTMLElement) {
    this.pane = pane;
  }

  /** 끝 띠 밖이면 머문 시간·경과·남은 px 을 비운다 */
  reset(): false {
    this.dwellSince = null;
    this.dwellDir = 0;
    this.lastFrame = null;
    this.carry = 0;
    return false;
  }

  /**
   * 포인터(x, y)가 패널의 가로 범위 안에서 위·아래 끝 띠(또는 그 밖)에 있으면 지난 프레임부터 흐른 시간만큼 스크롤한다.
   * 다음 프레임도 돌아야 하면(띠 안이고 끝에 닿지 않음) 참
   */
  step(now: number, x: number, y: number): boolean {
    const { pane } = this;
    const r = pane.getBoundingClientRect();
    if (x < r.left || x > r.right) return this.reset();
    const dir = Math.sign(autoScrollSpeed(y, r.top, r.bottom, 0));
    if (dir === 0) return this.reset();
    if (dir !== this.dwellDir) {
      this.reset();
      this.dwellDir = dir;
      this.dwellSince = now;
    }
    const speed = autoScrollSpeed(y, r.top, r.bottom, now - (this.dwellSince ?? now));
    const advance = autoScrollAdvance(speed, this.lastFrame === null ? 0 : now - this.lastFrame, this.carry);
    this.lastFrame = now;
    this.carry = advance.carry;
    if (advance.px === 0) return true;
    const before = pane.scrollTop;
    pane.scrollTop = before + advance.px;
    return pane.scrollTop !== before || this.reset();
  }
}
