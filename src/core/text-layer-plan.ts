// 글자층(과제 12)의 순수 판단: 어느 쪽에 글자층을 두는가, 선택이 걸친 쪽은 어디인가, 글자층을 쪽 상자에 맞추는 배율.
// DOM·PDF.js 에 기대지 않는다. 실제 연결은 ui/useTextLayer.ts·ui/useSelectionPages.ts 가 한다.
import type { PageGeometry } from "./coords.ts";
import { FALLBACK_GEOMETRY, isUsableGeometry, pageBoxScale } from "./page-layout.ts";

/**
 * 선택의 시작(anchor)·끝(focus)이 들어 있는 쪽. 이 쪽들의 글자층은 그리기 범위 밖으로 나가도 버리지 않는다
 * (버리면 선택의 끝점이 DOM 에서 사라져 선택이 깨진다). 사이의 쪽은 담지 않는다 — 버려져도 선택은 이어지고,
 * 그 쪽 글자만 복사 내용에서 빠진다(알려진 한계).
 */
export function selectionPages(anchorPage: number | null, focusPage: number | null): ReadonlySet<number> {
  const pages = new Set<number>();
  if (anchorPage !== null) pages.add(anchorPage);
  if (focusPage !== null) pages.add(focusPage);
  return pages;
}

export interface TextLayerState {
  /** 쪽 그림(캔버스)이 있다 = 그리기 범위 안이고 한 번 이상 다 그렸다 */
  drawn: boolean;
  /** 글자층이 이미 있다(만드는 중 포함) */
  hasLayer: boolean;
  /** 선택의 시작·끝이 이 쪽에 있다 */
  holdsSelection: boolean;
}

/**
 * 이 쪽에 글자층을 두는가. 새로 만드는 것은 그림이 있을 때뿐이다(그림보다 먼저 글자층이 뜨지 않는다).
 * 그림이 없어졌으면(범위 밖으로 나가 놓음·문서 닫힘) 버리되, 선택이 걸친 쪽에 이미 있는 글자층은 둔다.
 */
export function keepsTextLayer(s: TextLayerState): boolean {
  return s.drawn || (s.hasLayer && s.holdsSelection);
}

export interface TextLayerFit {
  /** PDF.js 글자층의 --total-scale-factor(= scale × userUnit, 설치본 pdf_viewer.css 의 .pdfViewer .page 규칙) */
  totalScale: number;
  /** viewport 크기의 글자층을 쪽의 정수 상자에 맞추는 화면 축 보정 비율(pageBoxScale) */
  x: number;
  y: number;
}

/** 글자층을 쪽 상자(=캔버스 그림)에 꼭 맞추는 값. 쓸 수 없는 쪽 크기는 배치와 같이 A4 로 본다 */
export function textLayerFit(g: PageGeometry, scale: number): TextLayerFit {
  const usable = isUsableGeometry(g) ? g : FALLBACK_GEOMETRY;
  const { x, y } = pageBoxScale(g, scale);
  return { totalScale: scale * usable.userUnit, x, y };
}

/** 복사할 글(text/plain). PDF.js 뷰어(TextLayerBuilder 의 copy 처리)처럼 NUL 만 뺀다 */
export function clipboardText(selected: string): string {
  return selected.replaceAll("\u0000", "");
}

export interface CopyContext {
  /** copy·dragstart 의 대상이 입력란(input·textarea·select)이거나 편집 가능한 요소 안이다 */
  editableTarget: boolean;
  /** 문서 선택이 비어 있다 */
  collapsed: boolean;
  /** 문서 선택이 글자층에 걸쳐 있다 */
  touchesTextLayer: boolean;
}

/**
 * 이 복사·끌기를 글자층 처리(text/plain 만 싣기)로 다루는가. 입력란에서 일어난 것은 손대지 않는다 — Firefox 는 입력란에
 * 포커스가 가도 문서 선택이 남을 수 있어, 대상을 보지 않으면 입력란 대신 글자층 글이 복사될 수 있다.
 */
export function handlesTextCopy(c: CopyContext): boolean {
  return !c.editableTarget && !c.collapsed && c.touchesTextLayer;
}

/** 선택이 걸친 쪽(first~last, 0부터, 순서 무관) 가운데 글자층이 없는 쪽. 그 쪽 글은 복사에 들어가지 않는다 */
export function missingTextPages(first: number, last: number, hasLayer: (page: number) => boolean): number[] {
  const missing: number[] = [];
  for (let p = Math.min(first, last); p <= Math.max(first, last); p++) if (!hasLayer(p)) missing.push(p);
  return missing;
}

/** 빠진 쪽(0부터, 오름차순) 안내 문구. 없으면 null. 끊어진 범위가 여럿이면 처음과 끝만 묶어 "사이 일부" 로 쓴다 */
export function copyGapMessage(missing: readonly number[]): string | null {
  const first = missing[0];
  const last = missing[missing.length - 1];
  if (first === undefined || last === undefined) return null;
  const contiguous = last - first + 1 === missing.length;
  // "쪽은"·"사이 일부는": 받침에 맞춘 조사. 글자층이 없는 까닭(그리기 범위 밖·스캔 쪽·보호된 쪽)과 상관없이 참인 문장이다
  const span = first === last ? `${first + 1}쪽은` : `${first + 1}쪽~${last + 1}쪽${contiguous ? "은" : " 사이 일부는"}`;
  return `선택한 범위 가운데 ${span} 화면에 그려지지 않아 복사에 들어가지 않았습니다.`;
}
