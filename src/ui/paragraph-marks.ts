// 문단 편집의 표시 계산(5단계 D — 스펙 3.3: 문단 상자의 왼쪽 세로 막대, 계획 D24) — 순수 함수. 문단 조각에만 든다(D38):
// 문단 편집은 조각을 받은 뒤에만 생기므로(문단 입력 칸이 만든다) 표시도 조각에 있으면 된다.
// 라벨에는 문단 글을 싣지 않는다 — 가린 줄이 낀 문단의 글이 화면 낭독기로도 새지 않게(D35·개정 2 F3). 줄 수·겹침 여부만.
import { PARAGRAPH_TEXT } from "../app/paragraph-text.ts";
import type { Matrix } from "../core/coords.ts";
import type { LineInfo } from "../core/line-info.ts";
import type { ParagraphEdit } from "../core/paragraph-edits.ts";
import type { ParagraphInfo } from "../core/paragraph-info.ts";
import { lineRect, type LayerRect } from "./line-hit.ts";

/** 세로 막대의 폭과 문단 상자와의 틈(px — 입력 칸의 막대 .paragraph-editor__bar 와 같은 자리: 왼쪽 -6px, 폭 3px) */
const BAR_WIDTH = 3, BAR_GAP = 3;

/** 표시 하나: 문단의 첫 줄 번호(편집의 열쇠), 막대 자리(층 px), 화면 낭독기 라벨 */
export interface ParagraphMark { readonly first: number; readonly bar: LayerRect; readonly label: string }

/** 줄 사각형들(층 px)을 모두 덮는 사각형. 없으면 0 크기 */
export function unionRect(rects: readonly LayerRect[]): LayerRect {
  if (rects.length === 0) return { left: 0, top: 0, width: 0, height: 0 };
  const left = Math.min(...rects.map((r) => r.left)), top = Math.min(...rects.map((r) => r.top));
  const right = Math.max(...rects.map((r) => r.left + r.width)), bottom = Math.max(...rects.map((r) => r.top + r.height));
  return { left, top, width: right - left, height: bottom - top };
}

const barOf = (r: LayerRect): LayerRect => ({ left: r.left - BAR_GAP - BAR_WIDTH, top: r.top, width: BAR_WIDTH, height: r.height });

/** 받아진 문단 편집마다 문단 상자 왼쪽의 세로 막대(높이 = 문단 상자 높이). 라벨 = 줄 수와 겹침을 알고 적용했는지 */
export function paragraphMarks(m: Matrix, infos: readonly ParagraphInfo[]): ParagraphMark[] {
  return infos.map((p) => ({
    first: p.lines[0]!,
    bar: barOf(lineRect(m, p.box, 0)),
    label: `${PARAGRAPH_TEXT.markLabel}(${p.verdict.lines}줄)${p.verdict.overlap ? " · 아래 내용과 겹침" : ""}`,
  }));
}

/**
 * 지금은 받아지지 않는 문단 편집(상태에는 있는데 줄 정보의 paragraphs 에 없다 — 넣은 뒤 그 줄을 가렸거나(D35) 다른 편집과 부딪힌 것). 저장이
 * 거절되므로 그 자리에 [원래대로] 를 둔다. 자리 = 그 줄들의 상자 합(줄 정보에 없는 줄은 건너뛴다 — 하나도 없으면 표시하지 않는다)
 */
export function refusedMarks(m: Matrix, edits: readonly ParagraphEdit[], infos: readonly ParagraphInfo[], lines: readonly LineInfo[]): ParagraphMark[] {
  const live = new Set(infos.map((p) => p.lines[0]!));
  const by = new Map(lines.map((l) => [l.line, l] as const));
  return edits.flatMap((e) => {
    if (live.has(e.lines[0]!)) return [];
    const rects = e.lines.flatMap((n) => { const l = by.get(n); return l === undefined ? [] : [lineRect(m, l.box, 0)]; });
    return rects.length === 0 ? [] : [{ first: e.lines[0]!, bar: barOf(unionRect(rects)), label: PARAGRAPH_TEXT.refusedMark }];
  });
}

/**
 * 한 쪽의 표시 둘(과제 15 고침 1 — 검토 I2): 받아진 막대는 편집 표시 보기(showAccepted)를 따르고, 받아지지 않는 편집의 표시는 늘 낸다 —
 * 그 [원래대로] 는 편집 표시가 아니라 저장을 막는 편집을 치우는 길이다(가린 줄이 낀 편집은 다시 열 수 없다 — F3)
 */
export function pageMarks(m: Matrix, showAccepted: boolean, infos: readonly ParagraphInfo[], edits: readonly ParagraphEdit[], lines: readonly LineInfo[]): { readonly marks: ParagraphMark[]; readonly refused: ParagraphMark[] } {
  return { marks: showAccepted ? paragraphMarks(m, infos) : [], refused: refusedMarks(m, edits, infos, lines) };
}

/** 받아지지 않는 편집의 판(문구 + [원래대로])이 문단 위에 들어가는 데 드는 높이(px). 브라우저에서 잰 판 25.5 + 틈 2 = 27.5 에 여유를 더했다 */
export const PANEL_ROOM_PX = 32;

/**
 * 판을 문단 아래에 둘까(고침 2 — 재검토 R-I1): 쪽 요소가 overflow: clip 이라, 문단 위 여백이 판 높이보다 작으면(쪽 맨 위 문단·축소 보기) 판이 잘려
 * [원래대로] 를 누를 수 없다. 그때만 아래에 둔다(층 px 는 쪽 왼쪽 위가 원점)
 */
export const panelBelow = (bar: LayerRect): boolean => bar.top < PANEL_ROOM_PX;
