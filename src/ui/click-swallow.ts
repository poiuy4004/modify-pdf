// 끌기를 끝낸 떼기 뒤에 오는 click 하나를 삼킨다(끌고 나서 선택이 바뀌지 않게 — 과제 11). click 은 떼기와 같은 작업 안에서
// 오므로, 오지 않으면 다음 작업에서 푼다(그 뒤 다른 곳의 첫 click 을 삼키지 않게 — 과제 11 검토 Minor 1).
export class ClickSwallow {
  private armed = false;

  arm(): void {
    this.armed = true;
    setTimeout(() => void (this.armed = false), 0);
  }

  /** 창의 click(잡기 단계)을 듣는 함수 */
  readonly onClick = (e: MouseEvent): void => {
    if (!this.armed) return;
    this.armed = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
}
