// 쪽 이동에 쓰는 순수 함수: 쪽 번호 입력 해석, 썸네일 목록의 키보드 이동, 목록 안 항목 드러내기, 이동한 뒤의 현재 쪽.
import type { KeyMove } from "./drag-plan.ts";
import { pageAtOffset, type Layout } from "./page-layout.ts";

export type PageInputResult = { kind: "go"; page: number } | { kind: "revert" };

/**
 * 쪽 번호 입력란의 글자 → 이동할 쪽(0부터). 정수(부호 허용, 전각 숫자 허용)면 1~pageCount 의 가까운 값으로,
 * 그 밖(빈 값·글자·소수)은 원래 값으로 되돌린다.
 */
export function parsePageInput(text: string, pageCount: number): PageInputResult {
  const t = text.normalize("NFKC").trim();
  if (pageCount <= 0 || !/^[+-]?\d+$/.test(t)) return { kind: "revert" };
  const n = Number(t);
  return { kind: "go", page: Math.min(pageCount, Math.max(1, n)) - 1 };
}

/** 썸네일 목록의 키: 위·아래 한 칸, Home·End 처음·끝, PageUp·PageDown 은 pageStep 칸. 끝에서 멈춘다(돌지 않는다) */
export function thumbKeyTarget(key: string, index: number, count: number, pageStep: number): number | null {
  if (count <= 0) return null;
  const step = Math.max(1, Math.floor(pageStep));
  const clamp = (i: number) => Math.min(count - 1, Math.max(0, i));
  switch (key) {
    case "ArrowUp": return clamp(index - 1);
    case "ArrowDown": return clamp(index + 1);
    case "Home": return 0;
    case "End": return count - 1;
    case "PageUp": return clamp(index - step);
    case "PageDown": return clamp(index + step);
    default: return null;
  }
}

/**
 * 스크롤 영역 안의 항목이 margin 을 두고 다 보이게 하는 새 scrollTop. 이미 보이면 null(움직이지 않는다).
 * scrollIntoView({ block: "nearest" }) 와 같은 규칙이지만 바깥 스크롤 영역(페이지)은 건드리지 않는다.
 */
export function revealScrollTop(item: { top: number; height: number }, scrollTop: number, viewportHeight: number, margin: number): number | null {
  const top = item.top - margin;
  const bottom = item.top + item.height + margin;
  if (top >= scrollTop && bottom <= scrollTop + viewportHeight) return null;
  if (top < scrollTop || bottom - top > viewportHeight) return Math.max(0, top);
  return Math.max(0, bottom - viewportHeight);
}

/** 이동(goToPage) 직후의 자리: 이 scrollTop 에 있는 동안은 요청한 쪽을 현재 쪽으로 보인다 */
export interface PagePin {
  page: number;
  scrollTop: number;
}

/**
 * 현재 쪽. 이동한 자리(pin) 그대로면 요청한 쪽이다 — 문서 끝의 쪽은 그만큼 스크롤되지 않아 보통 규칙으로는 앞 쪽이
 * 되는데, 누른 쪽이 표시되지 않으면 고장으로 보인다. 사용자가 스크롤해 자리가 1px 이상 바뀌면 고정을 풀고
 * 보통 규칙(pageAtOffset)으로 돌아간다.
 */
export function currentPageWithPin(layout: Layout, scrollTop: number, viewportHeight: number, pin: PagePin | null): { page: number; pin: PagePin | null } {
  if (pin !== null && pin.page < layout.boxes.length && Math.abs(scrollTop - pin.scrollTop) < 1) return { page: pin.page, pin };
  return { page: pageAtOffset(layout, scrollTop, viewportHeight), pin: null };
}

/** thumbCommand 가 보는 키 이벤트 값 */
export interface ThumbKeyLike {
  key: string;
  code: string;
  shiftKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

/**
 * 썸네일 목록에 포커스가 있을 때 키 → 할 일(2단계 스펙 4.1). null 이면 손대지 않는다(Enter·Tab 은 브라우저 기본 동작).
 *  - focus: 수정 키 없는 ↑↓·PageUp/Down·Home/End — 포커스만 옮긴다(선택은 그대로, thumbKeyTarget)
 *  - range: Shift+↑/↓ — 포커스를 옮기고 기준 쪽부터 범위 선택
 *  - toggle: Space, clear: Esc, delete: Delete·Backspace(모두 수정 키 없이)
 *  - all: Ctrl+A(mac 은 ⌘+A, Shift·Alt 없이). 글자가 영문이 아니면(한글 입력 중) 물리 키 KeyA 로 판별
 *  - move: Alt+↑/↓ = 한 칸 위·아래, Alt+Home/End = 맨 앞·맨 뒤(과제 11, 다른 수정 키 없이). 그 밖의 Alt 조합(Alt+← 뒤로 가기 등)은
 *    다루지 않는다
 */
export type ThumbCommand =
  | { kind: "focus"; key: string }
  | { kind: "range"; key: "ArrowUp" | "ArrowDown" }
  | { kind: "toggle" }
  | { kind: "clear" }
  | { kind: "delete" }
  | { kind: "all" }
  | { kind: "move"; move: KeyMove };

const MOVE_KEYS: Readonly<Record<string, KeyMove>> = { ArrowUp: "up", ArrowDown: "down", Home: "start", End: "end" };

const FOCUS_KEYS = new Set(["ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

function isLetterA(e: ThumbKeyLike): boolean {
  return /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() === "a" : e.code === "KeyA";
}

export function thumbCommand(e: ThumbKeyLike, platform: "mac" | "other"): ThumbCommand | null {
  if (e.altKey) {
    const move = e.ctrlKey || e.metaKey || e.shiftKey || !Object.hasOwn(MOVE_KEYS, e.key) ? undefined : MOVE_KEYS[e.key];
    return move === undefined ? null : { kind: "move", move };
  }
  const primary = platform === "mac" ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (primary) return !e.shiftKey && isLetterA(e) ? { kind: "all" } : null;
  if (e.ctrlKey || e.metaKey) return null;
  if (e.shiftKey) return e.key === "ArrowUp" || e.key === "ArrowDown" ? { kind: "range", key: e.key } : null;
  if (FOCUS_KEYS.has(e.key)) return { kind: "focus", key: e.key };
  if (e.key === " ") return { kind: "toggle" };
  if (e.key === "Escape") return { kind: "clear" };
  if (e.key === "Delete" || e.key === "Backspace") return { kind: "delete" };
  return null;
}
