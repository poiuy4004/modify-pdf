// 고친 줄의 표시(4단계 A 과제 14 — 스펙 5.3, 계획 D20) — 순수 함수. 줄 층(LineLayer.tsx)·상자(LineMarkTip.tsx)·속성 패널 요약(LineEditsSummary.tsx)이 쓴다.
//  - 표시선: 갈래가 있는 편집의 줄 잉크 상자(4단계 B 과제 12b — 결합 점·꼬리까지 덮는 LineInfo.ink) 아래 변에 선. 지움 = 점선, 자리 달라짐 = 파선, 흉내 굵게 = 실선(4단계 B 의 D23),
//    새 글자(4단계 C 의 D13): 가져온 글자 = 이중선(3px — 1px 두 줄 + 1px 틈), 같은 이름 글꼴 = 점-파선(2px), 대체 글꼴 = 물결(높이 4px).
//    여럿이면 줄 상자 쪽에서 바깥으로 파선 → 점선 → 실선 → 이중선 → 점-파선 → 물결(선마다 제 두께, 사이 2px). 기존 셋은 CSS 테두리, 새 셋은 SVG(LineMarkSvg.tsx).
//    갈래는 모양으로 가른다(색은 강조색 하나). 화면에만 있다(저장 파일에 없다).
//  - 고친 줄 단추: 편집이 있는 줄마다(갈래가 없어도 — [원래대로]의 대상). 단추는 줄 상자 크기지만 포인터는 자기 줄 원래 상자 안 아래쪽의
//    띠만 받는다(글자 위의 두 번 누르기·글 고르기·개체 누르기, 이웃 줄을 빼앗지 않게 — 수정 1 I3).
import type { Matrix } from "../core/coords.ts";
import { applyMatrix } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { hasLineEdits, lineEditsOn, tagCounts } from "../core/line-edits.ts";
import type { LineTag } from "../core/line-edits.ts";
import type { LineInfo } from "../core/line-info.ts";
import { LINE_TEXT, summaryLines, verdictLines } from "../app/line-text.ts";
import { paragraphSummary } from "../app/paragraph-summary.ts";
import { hasParagraphEdits, paragraphCounts } from "../core/paragraph-edits.ts";
import { lineRect, type LayerRect } from "./line-hit.ts";

export type MarkStyle = "dotted" | "dashed" | "solid" | "double" | "dash-dot" | "wavy";

export interface LineMark {
  readonly line: number;
  /** 표시선이 붙는 상자: 줄의 잉크 상자(LineInfo.ink — 그 편집이 그리는 곳) */
  readonly box: readonly [number, number, number, number];
  /** 줄 상자 쪽에서 바깥으로의 차례(파선 → 점선 → 실선 → 이중선 → 점-파선 → 물결 — D13) */
  readonly styles: readonly MarkStyle[];
  /** 갈래 문구를 ". " 로 이은 것 */
  readonly label: string;
}

/** 갈래 → 선 모양, 줄 상자 쪽에서 바깥으로의 차례(A 의 D20·B 의 D23·C 의 D13) */
const MARK_ORDER = [
  ["shifted", "dashed"], ["erased", "dotted"], ["bold", "solid"], ["imported", "double"], ["same-name", "dash-dot"], ["fallback", "wavy"],
] as const satisfies readonly (readonly [LineTag, MarkStyle])[];

/** 줄 정보에서 표시할 줄(갈래가 있는 편집만 — "그대로"는 표시가 없다). 선 모양과 차례는 MARK_ORDER */
export function lineMarks(lines: readonly LineInfo[]): LineMark[] {
  const out: LineMark[] = [];
  for (const l of lines) {
    const v = l.verdict;
    if (v === null || v.tags.length === 0 || l.paragraph !== undefined) continue; // 문단에 든 줄은 문단 표시가 대신한다(5단계 D 과제 15)
    const styles = MARK_ORDER.filter(([tag]) => v.tags.includes(tag)).map(([, style]): MarkStyle => style);
    out.push({ line: l.line, box: l.ink, styles, label: verdictLines(v).join(". ") });
  }
  return out;
}

/** 고치는 중인 줄의 강조 자리(줄 층이 꺼졌을 때 — 층 px): 잉크 상자를 덮는다(4단계 B 과제 12b). 맞힘·고친 줄 단추는 그대로 줄 상자 */
export function editingRect(m: Matrix, line: LineInfo): LayerRect {
  return lineRect(m, line.ink);
}

/** 그 쪽에 편집이 있는 줄 모두(갈래 없는 것 포함 — [원래대로] 의 대상) */
export function editedLines(lines: readonly LineInfo[]): LineInfo[] {
  return lines.filter((l) => l.verdict !== null);
}

/** 표시선 한 줄의 화면 자리(층 px). axis h = 가로선(border-top), v = 세로선(border-left) */
export interface MarkStroke extends LayerRect {
  readonly axis: "h" | "v";
  readonly style: MarkStyle;
}

/** 선 모양마다의 두께(px — A 의 D20 은 2px, C 의 D13: 이중선 = 1px 두 줄 + 1px 틈, 물결 = 높이 4px)와 두 선 사이 간격 */
const STROKE_PX = { dashed: 2, dotted: 2, solid: 2, double: 3, "dash-dot": 2, wavy: 4 } as const satisfies Record<MarkStyle, number>;
const STROKE_GAP_PX = 2;
/** 고친 줄 단추의 누름 띠: 자기 줄 원래 상자 안, 아래 변 쪽으로 높이 min(STRIP_MAX_PX, 상자 높이 × STRIP_SHARE)(수정 1 I3 — 조정자 판정) */
const STRIP_MAX_PX = 8;
const STRIP_SHARE = 1 / 3;

type Side = "bottom" | "top" | "left" | "right";

/** 줄 상자의 아래 변(PDF y0)이 화면에서 놓인 쪽과 그 자리(가로면 y, 세로면 x). 돌린 쪽에서는 아래 변이 화면의 위·왼쪽·오른쪽일 수 있다 */
function bottomEdge(m: Matrix, box: LineInfo["box"]): { readonly side: Side; readonly at: number } {
  const a = applyMatrix(m, { x: box[0], y: box[1] }), b = applyMatrix(m, { x: box[2], y: box[1] }), c = applyMatrix(m, { x: box[0], y: box[3] });
  if (Math.abs(a.y - b.y) <= Math.abs(a.x - b.x)) return { side: a.y >= c.y ? "bottom" : "top", at: a.y };
  return { side: a.x <= c.x ? "left" : "right", at: a.x };
}

/** 표시선의 화면 자리: 줄 상자 아래 변에서 바깥으로 styles 차례대로(선마다 STROKE_PX 의 제 두께, 사이 STROKE_GAP_PX) */
export function markStrokes(m: Matrix, box: LineInfo["box"], styles: readonly MarkStyle[]): MarkStroke[] {
  const own = lineRect(m, box, 0);
  const { side, at } = bottomEdge(m, box);
  let step = 0;
  return styles.map((style): MarkStroke => {
    const px = STROKE_PX[style], s = step;
    step += px + STROKE_GAP_PX;
    if (side === "bottom") return { axis: "h", style, left: own.left, top: at + s, width: own.width, height: px };
    if (side === "top") return { axis: "h", style, left: own.left, top: at - px - s, width: own.width, height: px };
    if (side === "left") return { axis: "v", style, left: at - px - s, top: own.top, width: px, height: own.height };
    return { axis: "v", style, left: at + s, top: own.top, width: px, height: own.height };
  });
}

/** SVG 선 하나: 경로(가로 — 길이 축 x, 두께 축 y), 선 굵기, 점-파 간격, crisp = 화소 경계에 맞춰 그림(곧은 선 — shape-rendering crispEdges) */
export interface MarkPath {
  readonly d: string;
  readonly width: number;
  readonly dash?: string;
  readonly crisp: boolean;
}

/** SVG 로 그리는 선 모양(새 셋 — D13). 나머지는 CSS 테두리 */
export function svgMark(style: MarkStyle): boolean {
  return style === "double" || style === "dash-dot" || style === "wavy";
}

/** 물결의 반 주기(px): 높이 4px 안에서 1px 선이 위아래 끝에 닿는다(조절점 y −1·5 — 곡선 꼭대기 0.5·3.5) */
const WAVE_HALF_PX = 3;

/**
 * 새 셋의 SVG 경로(LineMarkSvg 가 그린다 — 세로선은 가로·세로를 맞바꿔 같은 경로를 쓴다. 세 모양 모두 두께 축으로 대칭이라 안팎이 없다).
 * 기존 셋(CSS 테두리)은 빈 목록. 물결은 길이 끝을 넘을 때까지 이어 그리고 SVG 가 잘라 낸다
 */
export function markPaths(style: MarkStyle, length: number): MarkPath[] {
  if (style === "double") return [{ d: `M0 0.5H${length}`, width: 1, crisp: true }, { d: `M0 2.5H${length}`, width: 1, crisp: true }];
  if (style === "dash-dot") return [{ d: `M0 1H${length}`, width: 2, dash: "6 3 2 3", crisp: true }];
  if (style !== "wavy") return [];
  let d = "M0 2";
  if (length > 0) d += `Q${WAVE_HALF_PX / 2} -1 ${WAVE_HALF_PX} 2`;
  for (let x = 2 * WAVE_HALF_PX; x - WAVE_HALF_PX < length; x += WAVE_HALF_PX) d += `T${x} 2`;
  // 물결은 곡선이라 매끄럽게(안티에일리어싱) 둔다
  return [{ d, width: 1, crisp: false }];
}

/**
 * SVG 표시선 상자를 화소에 맞춘다(과제 12 수정 1 m2): 소수 px 자리면 DPR 1 에서 이중선의 1px 두 줄이 네 줄 화소에 반씩 걸쳐 한 띠로 번진다.
 * 왼쪽·위와 오른쪽·아래 끝을 각각 반올림한다 — 쌓인 선들은 같은 변에서 정수 간격이라 반올림 뒤에도 간격이 그대로다
 */
export function svgRect(s: MarkStroke): LayerRect {
  const left = Math.round(s.left), top = Math.round(s.top);
  return { left, top, width: Math.round(s.left + s.width) - left, height: Math.round(s.top + s.height) - top };
}

/**
 * 고친 줄 단추의 자리(줄 상자 — 최소 크기로 넓힘, lineRect)와 그 안의 누름 띠(단추 기준 px). 띠는 자기 줄 원래 상자 안 아래 변 쪽에만 둔다 —
 * 축소해도 이웃 줄을 덮지 않는다(배율이 작아지면 띠도 상자를 따라 얇아진다)
 */
export function tipGeometry(m: Matrix, box: LineInfo["box"]): { readonly button: LayerRect; readonly strip: LayerRect } {
  const button = lineRect(m, box), own = lineRect(m, box, 0);
  const { side, at } = bottomEdge(m, box);
  if (side === "bottom" || side === "top") {
    const h = Math.min(STRIP_MAX_PX, own.height * STRIP_SHARE);
    const top = side === "bottom" ? at - h : at;
    return { button, strip: { left: own.left - button.left, top: top - button.top, width: own.width, height: h } };
  }
  const w = Math.min(STRIP_MAX_PX, own.width * STRIP_SHARE);
  const left = side === "right" ? at - w : at;
  return { button, strip: { left: left - button.left, top: own.top - button.top, width: w, height: own.height } };
}

/** 줄 층의 [i] 단추 크기와 줄 단추와의 틈(px) */
const INFO_PX = 16;

/**
 * 줄 층이 켜졌을 때 고친 줄의 [i] 단추 자리: 줄 단추(넓힌 사각형) 안 오른쪽 끝, 세로 가운데. 크기는 INFO_PX 와 줄 단추의 폭·높이 가운데
 * 작은 것 — 밖으로 넘쳐 옆 줄의 누르기를 가리지 않는다(수정 1 — 검토 Minor 5)
 */
export function infoButtonRect(button: LayerRect): LayerRect {
  const size = Math.min(INFO_PX, button.width, button.height);
  return { left: button.left + button.width - size, top: button.top + (button.height - size) / 2, width: size, height: size };
}

/** 속성 패널의 쪽 항목을 누르면 갈 줄: 그 쪽의 첫 고친 줄(읽는 차례). 없으면 null */
export function firstEditedLine(lines: readonly LineInfo[]): LineInfo | null {
  return editedLines(lines).reduce<LineInfo | null>((a, l) => (a === null || l.order < a.order ? l : a), null);
}

/**
 * 3단계 글자 표시(형광펜·밑줄·취소선) 개체의 사각 영역이 줄 상자와 겹치는가. quads 는 쪽 공간(보이는 상자 왼쪽 아래가 원점)이고 줄 상자는
 * PDF 사용자 좌표라 원점(origin = 보이는 상자의 x0, y0)을 빼서 견준다. 넓이가 있게 겹쳐야 겹침이다(변만 닿으면 아니다)
 */
export function overMarks(box: LineInfo["box"], origin: readonly [number, number], quadsList: readonly (readonly number[])[]): boolean {
  const [x0, y0, x1, y1] = [box[0] - origin[0], box[1] - origin[1], box[2] - origin[0], box[3] - origin[1]];
  for (const quads of quadsList) {
    for (let i = 0; i + 8 <= quads.length; i += 8) {
      const xs = [quads[i]!, quads[i + 2]!, quads[i + 4]!, quads[i + 6]!], ys = [quads[i + 1]!, quads[i + 3]!, quads[i + 5]!, quads[i + 7]!];
      if (Math.min(...xs) < x1 && Math.max(...xs) > x0 && Math.min(...ys) < y1 && Math.max(...ys) > y0) return true;
    }
  }
  return false;
}

/**
 * 상자의 문구: 갈래 문구(없으면 "글자 자리는 그대로입니다"). 자리가 달라지거나 지운 편집(갈래가 있음)의 줄에 원본 링크·주석(overAnnots)이나
 * 화면에서 넣은 글자 표시(overMark)가 겹치면 "이 줄의 형광펜·링크 자리는 그대로입니다"(스펙 5.3 — 조정자 판정). 가린 줄(5단계 B1 D25′)은 "가린 줄" 한 줄
 */
export function tipLines(l: LineInfo, overMark: boolean): string[] {
  if (l.block === "redacted") return [LINE_TEXT.redactedLine]; // 가린 줄은 갈래 문구를 싣지 않는다(tipLabel 과 같은 말 — 과제 8 보류 항목)
  const v = l.verdict;
  const lines = v === null ? [] : verdictLines(v);
  if (lines.length === 0) return [LINE_TEXT.keptNote];
  if (v !== null && v.tags.length > 0 && (l.overAnnots || overMark)) lines.push(LINE_TEXT.annotNote);
  return lines;
}

/**
 * 고친 줄 단추의 이름: "고친 줄: {글}. {갈래 문구들}"(갈래가 없으면 "고친 줄: {글}"). 글을 다 지운 줄은 "빈 줄".
 * 가린 줄(5단계 B1 D25′)은 "고친 줄: 가린 줄" — 갈래 문구(지운 글자 수 등)도 싣지 않는다(lineLabel 과 같은 이름)
 */
export function tipLabel(l: LineInfo): string {
  if (l.block === "redacted") return `${LINE_TEXT.editedLine}: ${LINE_TEXT.redactedLine}`;
  const text = l.text.trim() === "" ? LINE_TEXT.emptyLine : l.text;
  const parts = l.verdict === null ? [] : verdictLines(l.verdict);
  return parts.length === 0 ? `${LINE_TEXT.editedLine}: ${text}` : `${LINE_TEXT.editedLine}: ${text}. ${parts.join(". ")}`;
}

/** 속성 패널 쪽 목록에 보이는 쪽 수(넘으면 "외 n쪽") */
export const SUMMARY_PAGE_LIMIT = 20;

export interface EditSummary {
  /** summaryLines 의 줄들 */
  readonly lines: readonly string[];
  /** 편집이 있는 쪽(지금 차례 — index 는 0부터), 앞 SUMMARY_PAGE_LIMIT 개 */
  readonly pages: readonly { readonly page: PageId; readonly index: number; readonly count: number }[];
  /** 목록에 넣지 못한 쪽 수 */
  readonly more: number;
  /** 문단 편집 요약 한 줄(paragraphSummary — 5단계 D 의 D24). 없으면 "" */
  readonly paragraphs: string;
}

/**
 * 문서 상태의 글 편집 요약(편집 값의 판정으로 센다 — 미리보기가 없는 쪽도). 줄 편집도 문단 편집도 없으면 null(빈 절을 두지 않는다).
 * 문단 편집만 있으면 줄 요약·쪽 목록은 비고 paragraphs 만 있다(5단계 D 과제 15)
 */
export function editSummary(state: DocState, limit = SUMMARY_PAGE_LIMIT): EditSummary | null {
  const lines = hasLineEdits(state);
  if (!lines && !hasParagraphEdits(state)) return null;
  const pages = state.order.map((page, index) => ({ page, index, count: lineEditsOn(state, page).length })).filter((p) => p.count > 0);
  const total = pages.reduce((n, p) => n + p.count, 0);
  return {
    lines: lines ? summaryLines({ total, ...tagCounts(state) }) : [], pages: pages.slice(0, limit), more: Math.max(0, pages.length - limit),
    paragraphs: paragraphSummary(paragraphCounts(state)),
  };
}
