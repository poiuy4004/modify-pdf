// 시험용 가짜 DOM(과제 11 검토 Minor 5): ThumbDrag·DragView 가 쓰는 만큼만 흉내 낸다. Node 의 EventTarget 위에 상자 크기·data 속성·
// 포인터 캡처·스크롤 위치를 얹고, 창(window)·Element·getComputedStyle·requestAnimationFrame 을 전역에 둔다. 사건은 전파하지 않으므로
// 시험은 듣는 쪽(창 또는 패널)에 직접 보내고 target 만 바꿔 단다.

/** 가짜 요소. instanceof Element 를 통과하도록 전역 Element 로도 쓴다 */
export class FakeElement extends EventTarget {
  dataset: Record<string, string> = {};
  style: Record<string, string> = {};
  textContent = "";
  scrollTop = 0;
  offsetTop = 0;
  isConnected = true;
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  rect = { left: 0, top: 0, right: 200, bottom: 600, height: 600 };
  private readonly attrs = new Set<string>();
  private readonly captured = new Set<number>();

  append(child: FakeElement): FakeElement {
    child.parent = this;
    this.children.push(child);
    return child;
  }
  getBoundingClientRect() {
    return this.rect;
  }
  contains(el: FakeElement | null): boolean {
    for (let at = el; at !== null; at = at.parent) if (at === this) return true;
    return false;
  }
  closest(selector: string): FakeElement | null {
    const key = /^\[data-(.+)\]$/.exec(selector)?.[1]?.replace(/-(.)/g, (_, c: string) => c.toUpperCase());
    for (let at: FakeElement | null = this; at !== null; at = at.parent) if (key !== undefined && key in at.dataset) return at;
    return null;
  }
  querySelectorAll(): FakeElement[] {
    const all: FakeElement[] = [];
    const walk = (el: FakeElement) => el.children.forEach((c) => (all.push(c), walk(c)));
    walk(this);
    return all.filter((el) => "thumbId" in el.dataset);
  }
  toggleAttribute(name: string, on: boolean): void {
    if (on) this.attrs.add(name);
    else this.attrs.delete(name);
  }
  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }
  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }
  setPointerCapture(id: number): void {
    this.captured.add(id);
  }
  hasPointerCapture(id: number): boolean {
    return this.captured.has(id);
  }
  releasePointerCapture(id: number): void {
    this.captured.delete(id);
  }
}

/** 전역을 가짜로 바꾼다. 돌려준 함수가 되돌린다. 프레임은 flush() 로 직접 돌린다 */
export function installFakeDom() {
  const g = globalThis as Record<string, unknown>;
  const saved = ["window", "Element", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame"].map((k) => [k, g[k]] as const);
  const frames = new Map<number, (t: number) => void>();
  let next = 1;
  let now = 0;
  const win = new EventTarget();
  Object.assign(g, {
    window: win,
    Element: FakeElement,
    getComputedStyle: () => ({ rowGap: "8px", paddingTop: "12px" }),
    requestAnimationFrame: (fn: (t: number) => void) => (frames.set(next, fn), next++),
    cancelAnimationFrame: (id: number) => void frames.delete(id),
  });
  /** 기다리는 프레임을 ms 뒤 시각으로 한 번 돌린다 */
  const flush = (ms = 16) => {
    now += ms;
    const due = [...frames.values()];
    frames.clear();
    for (const fn of due) fn(now);
  };
  const restore = () => {
    for (const [k, v] of saved) g[k] = v;
  };
  return { win, flush, restore, pendingFrames: () => frames.size };
}

/** 포인터·키·click 사건(필요한 필드만). target 은 dispatchEvent 가 정하는 값 대신 준 요소로 */
export function fakeEvent(type: string, fields: Record<string, unknown> = {}, target?: EventTarget): Event {
  const e = new Event(type, { cancelable: true });
  const all = { pointerId: 1, pointerType: "mouse", button: 0, clientX: 0, clientY: 0, ctrlKey: false, metaKey: false, shiftKey: false, ...fields };
  for (const [k, v] of Object.entries(all)) Object.defineProperty(e, k, { value: v });
  if (target !== undefined) Object.defineProperty(e, "target", { value: target });
  return e;
}
