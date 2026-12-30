import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

// 숨은 파일 input([다른 파일 열기]의 것 — FilePickerButton)은 항목이 아니다: 화살표가 거기 멈추면 포커스가 갈 곳이 없다
const ITEMS = "button, input:not([type='file'])";

type Item = HTMLButtonElement | HTMLInputElement;

function items(root: HTMLElement): Item[] {
  return [...root.querySelectorAll<Item>(ITEMS)];
}

/**
 * 화살표로 멈추는 항목. 도구 모음 버튼은 비활성이어도 aria-disabled 라 포커스를 받고 여기에 든다(APG toolbar: 비활성 항목도
 * 찾을 수 있게). disabled 로 둔 것(문서가 없을 때의 쪽 번호 입력란)만 뺀다.
 */
function focusable(root: HTMLElement): Item[] {
  return items(root).filter((el) => !el.disabled);
}

/** 탭 순서에 하나만 남긴다(WAI-ARIA toolbar 의 roving tabindex) */
function setTabStop(root: HTMLElement, stop: Item | undefined): void {
  for (const el of items(root)) el.tabIndex = el === stop ? 0 : -1;
}

function nextIndex(key: string, i: number, n: number): number | null {
  if (key === "ArrowRight") return (i + 1) % n;
  if (key === "ArrowLeft") return (i - 1 + n) % n;
  if (key === "Home") return 0;
  if (key === "End") return n - 1;
  return null;
}

/**
 * 입력란 안에서 이 키를 입력란에 맡길지(글자 이동). WAI-ARIA APG toolbar 패턴은 ←·→ 를 쓰는 입력란을 되도록 넣지 말고,
 * 넣어야 하면 맨 끝에 두라고 한다(입력란 안의 ←·→ 는 글자 이동이라 거기서 도구 모음 이동이 끊긴다). 쪽 번호 입력란은
 * 묶음 순서(스펙 4.2)상 가운데에 있어, ←·→ 를 늘 입력란에 맡기면 그 뒤 버튼으로 갈 키가 없다(Tab 은 도구 모음 밖으로
 * 나가고, 다시 들어오면 입력란이다). 그래서 글자 맨 앞에서 ←, 맨 끝에서 → 를 누를 때만 옆 항목으로 옮긴다.
 * Home·End 는 늘 글자 이동이다.
 */
function keepsInInput(input: HTMLInputElement, key: string): boolean {
  if (key === "Home" || key === "End") return true;
  const { selectionStart: start, selectionEnd: end, value } = input;
  if (start === null || start !== end) return key === "ArrowLeft" || key === "ArrowRight"; // 선택이 있으면 먼저 접는다
  if (key === "ArrowLeft") return start > 0;
  if (key === "ArrowRight") return start < value.length;
  return false;
}

/** 탭 멈춤 자리가 없어졌거나 쓸 수 없게 됐으면(입력란 disabled) 마지막 자리 또는 첫 항목으로 */
function fixTabStop(root: HTMLElement, last: Item | null): void {
  const live = focusable(root);
  const stop = live.find((el) => el.tabIndex === 0) ?? (last !== null && live.includes(last) ? last : live[0]);
  setTabStop(root, stop);
}

/**
 * 도구 모음(role="toolbar")의 키보드 이동: Tab 으로는 한 번만 들어오고, 안에서는 ←·→·Home·End 로 버튼 사이를 옮긴다.
 * tabIndex 는 DOM 에서 직접 관리한다(버튼을 만드는 컴포넌트는 tabIndex 를 주지 않는다). 입력란 안의 ←·→ 는 글자 이동이다(끝에서만 옆으로 — keepsInInput).
 * 비활성 버튼은 aria-disabled 라 포커스를 잃지 않는다(toolbar-button.ts) — 포커스를 옮겨 줄 일이 없다.
 */
export function useRovingToolbar(ref: RefObject<HTMLElement | null>): void {
  const last = useRef<Item | null>(null);

  // 렌더마다: 탭 멈춤 자리를 하나로 유지한다(항목이 생기거나 입력란이 disabled 가 될 때)
  useLayoutEffect(() => {
    if (ref.current !== null) fixTabStop(ref.current, last.current);
  });

  useEffect(() => {
    const root = ref.current;
    if (root === null) return;
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target;
      if (!(t instanceof HTMLButtonElement || t instanceof HTMLInputElement)) return;
      last.current = t;
      setTabStop(root, t);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement && keepsInInput(e.target, e.key)) return;
      const live = focusable(root);
      const i = live.indexOf(e.target as Item);
      const next = i < 0 ? null : nextIndex(e.key, i, live.length);
      if (next === null || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      live[next]?.focus();
    };
    root.addEventListener("focusin", onFocusIn);
    root.addEventListener("keydown", onKeyDown);
    return () => {
      root.removeEventListener("focusin", onFocusIn);
      root.removeEventListener("keydown", onKeyDown);
    };
  }, [ref]);
}
