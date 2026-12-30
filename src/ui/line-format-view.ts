// 속성 패널의 줄 서식 묶음(4단계 B 과제 10 — 스펙 5.4, 계획 D2·D21·D22)의 셈 — 순수 함수.
//  - 보이는 값: 지금 색(서식 색 ?? 원래 채움), 지금 크기(pt = 원본 첫 글자 크기 × UserUnit × 배율 — D2 의 기준은 원본), 굵게, 크기 칸의 범위
//    (쪽의 [4, 400]pt 와 배율 한도 LINE_SCALE_RANGE 의 겹침), 막는 까닭(고칠 수 없는 줄·글을 모두 지운 줄 — D1).
//  - 합치기: 바꾼 칸 하나를 기존 서식에 합친 정규형(normalFormat) — 원래 채움과 같은 색·원본과 같은 pt(보이는 자리에서)는 서식에서 빠진다.
//  - 입력 중(초안) 서식: 글이 비면 싣지도 보이지도 않는다(흐름도 싣지 않는다 — line-flow formatPart).
//  - 포커스(D22, 사전 검토 I7): 입력 중의 누르기는 포커스를 입력 칸에 둔다(묶음의 단추가 mousedown 기본 동작을 막는다), 묶음 안 Esc 는
//    입력 중이면 입력 칸으로, 줄 층에서 왔으면 그 줄 단추로.
// UserUnit 을 곱하는 것은 계획의 시그니처(lineFormatView(line, draft, userUnit))에 맞춘 셈이다: LineInfo.size 는 PDF 사용자 공간 단위이고
// 받는 범위(fontSizeRangePt)는 쪽 단위 pt 라, UserUnit ≠ 1 인 쪽에서 둘을 섞지 않게 텍스트 상자 칸(TextProps — size × u)과 같이 보인다.
import { LINE_BLOCK_TEXT, refusalText } from "../app/line-text.ts";
import { LINE_SCALE_RANGE } from "../core/limits.ts";
import type { LineEdit } from "../core/line-edits.ts";
import { normalFormat, sameFormat, type LineFormat } from "../core/line-format.ts";
import type { LineInfo } from "../core/line-info.ts";
import { fontSizeRangePt, type Color } from "../core/objects.ts";
import { LINE_FORMAT_ATTR } from "./line-format-focus.ts";
import { formatNumber } from "./panel-fields.ts";
import type { LineDraft } from "./line-session.ts";

/** 크기 칸의 소수 자릿수(텍스트 상자 크기 칸과 같다) */
export const LINE_SIZE_DECIMALS = 1;

/** 묶음의 문구(화면 전용 — 스펙 3.2 의 흉내 굵게 문구와 같은 뜻) */
export const LINE_FORMAT_TEXT = {
  legend: "줄 서식",
  color: "글자 색",
  size: "크기",
  bold: "굵게",
  /** 굵게 아래 작은 글(스펙 3.2 "굵게는 획을 더해 표현했습니다"와 같은 말 — 고르기 전이라 지금 꼴) */
  boldNote: "굵게는 획을 더해 표현합니다",
  /** 줄 층에서 서식을 바꿔 받아졌을 때 알림의 머리(뒤에 판정 문구 — verdictLines) */
  applied: "줄 서식을 바꿨습니다",
  applying: "서식을 적용하는 중",
  /**
   * 바쁜 동안(서식 판정·줄 정보 다시 읽기·되돌리기) 또는 입력 칸이 끝내는 중에 들어온 바꿈을 넣지 않았다(과제 10 수정 1 — 조용히 버리지 않는다).
   * 그 모든 경우에 앞선 작업이 끝나면 다시 바꿀 수 있다
   */
  waitRefused: "앞선 작업이 끝나기를 기다리는 중이라 이번 바꿈은 넣지 않았습니다 — 끝난 뒤 다시 바꿔 주세요",
  /**
   * 원본 글자가 너무 작아(0.04pt 미만 × UserUnit) 배율 한도(100배)로 키워도 쪽이 받는 가장 작은 크기(4pt)에 못 미친다 — 어떤 크기도 넣을 수
   * 없어 크기 칸만 막는다(과제 10 수정 1)
   */
  sizeTooSmall: "원래 글자가 너무 작아 크기를 바꿀 수 없습니다 — 100배로 키워도 넣을 수 있는 가장 작은 크기에 못 미칩니다",
} as const;

/** 크기 칸 범위 안내(aria-describedby) */
export function sizeRangeText(range: readonly [number, number]): string {
  return `${formatNumber(range[0], LINE_SIZE_DECIMALS)}~${formatNumber(range[1], LINE_SIZE_DECIMALS)}pt 사이로 넣을 수 있습니다`;
}

export interface LineFormatView {
  /** 지금 색(format.color ?? line.fill) — 원래 채움을 말할 수 없으면 null */
  readonly color: Color | null;
  /** 지금 크기(쪽 단위 pt) = line.size × userUnit × (format.scale ?? 1) */
  readonly sizePt: number;
  readonly bold: boolean;
  /** 크기 칸이 받는 범위(pt) */
  readonly sizeRange: readonly [number, number];
  /** 서식 칸을 막는 까닭(줄의 block 문구, 줄 전부 지움). 없으면 null */
  readonly blocked: string | null;
  /** 크기 칸만 막는 까닭(원본이 너무 작음 — 범위가 비었다). 없으면 null */
  readonly sizeBlocked: string | null;
}

/** 원본 첫 글자 크기(쪽 단위 pt) */
const basePt = (line: LineInfo, userUnit: number): number => line.size * userUnit;

/** 줄 서식 묶음이 보일 값. text: 지금 글(입력 중이면 초안 글 — 없으면 줄의 지금 글). 글이 비면 서식은 보이지 않고 막힌다(D1) */
export function lineFormatView(line: LineInfo, draft: LineFormat | undefined, userUnit: number, text: string = line.text): LineFormatView {
  const shown = text === "" ? undefined : draft;
  const base = basePt(line, userUnit);
  const pt = fontSizeRangePt(userUnit);
  // 범위가 비면(원본 × 100 < 쪽의 가장 작은 크기) 크기 칸만 막고, 범위는 뒤집지 않게 가장 작은 크기 한 점으로 둔다
  const empty = base * LINE_SCALE_RANGE[1] < pt[0];
  const sizeRange: readonly [number, number] = empty ? [pt[0], pt[0]] : [Math.max(pt[0], base * LINE_SCALE_RANGE[0]), Math.min(pt[1], base * LINE_SCALE_RANGE[1])];
  const blocked = line.block !== null ? LINE_BLOCK_TEXT[line.block] : text === "" ? refusalText({ ok: false, reason: "format-empty" }) : null;
  const sizeBlocked = empty ? LINE_FORMAT_TEXT.sizeTooSmall : null;
  return { color: shown?.color ?? line.fill, sizePt: base * (shown?.scale ?? 1), bold: shown?.bold === true, sizeRange, blocked, sizeBlocked };
}

/** 바꾼 칸 하나 */
export interface FormatChange {
  readonly color?: Color | null;
  readonly sizePt?: number;
  readonly bold?: boolean;
}

/**
 * 바꾼 필드 하나를 기존 서식에 합친 정규형(크기는 pt → 원본 기준 배율 — D2). 색이 원래 채움과 같거나 null 이면 색 서식을 뺀다. 크기가 보이는
 * 자리(LINE_SIZE_DECIMALS)에서 원본과 같으면 배율을 뺀다. 배율은 LINE_SCALE_RANGE 로 죈다(칸의 범위가 이미 그 안이다 — 겹 방어)
 */
export function mergeFormat(line: LineInfo, base: LineFormat | undefined, change: FormatChange, userUnit = 1): LineFormat | undefined {
  const next: { color?: Color | null; scale?: number | null; bold?: boolean } = { ...base };
  if (change.color !== undefined) next.color = change.color === line.fill ? null : change.color;
  if (change.sizePt !== undefined) {
    const orig = basePt(line, userUnit);
    const same = orig <= 0 || formatNumber(change.sizePt, LINE_SIZE_DECIMALS) === formatNumber(orig, LINE_SIZE_DECIMALS);
    next.scale = same ? null : Math.min(LINE_SCALE_RANGE[1], Math.max(LINE_SCALE_RANGE[0], change.sizePt / orig));
  }
  if (change.bold !== undefined) next.bold = change.bold;
  return normalFormat(next);
}

/**
 * 줄 층에서 서식을 바꿀 대상(D21 ①): 포커스 줄(line — 줄 정보, 다시 읽는 동안이면 옛 판)이 고칠 수 있고 글이 남았을 때만. 서식·글은 문서
 * 상태의 그 줄 편집(edit)에서 — 서식을 넣은 직후 줄 정보를 다시 읽는 동안에도 맞는 값을 보인다. 편집이 없으면 줄 정보의 글
 */
export function layerFormatTarget(line: LineInfo | undefined, edit: LineEdit | undefined): { readonly format: LineFormat | undefined; readonly text: string } | null {
  if (line === undefined || line.block !== null) return null;
  const text = edit?.text ?? line.text;
  return text === "" ? null : { format: edit?.format, text };
}

/** 초안의 서식(미리 판정·끝내기·입력 모습이 쓴다): 글이 비면 없다(D1) */
export function draftFormat(d: Pick<LineDraft, "text" | "format">): LineFormat | undefined {
  return d.text === "" ? undefined : d.format;
}

/**
 * 입력 중 서식 바꿈의 patch: 바뀌었을 때만, 끝내는 중·빈 글(서식을 둘 수 없다)이면 넣지 않는다. 거절·실패에서 바꾸면 쓰는 중으로 돌아가
 * 미리 판정이 다시 묻는다(글을 고칠 때와 같다 — line-input-steps commitPatch)
 */
export function formatPatch(d: LineDraft | null, next: LineFormat | undefined): { readonly format: LineFormat | undefined; readonly status: "editing" } | null {
  if (d === null || d.status === "settling" || d.text === "" || sameFormat(d.format, next)) return null;
  return { format: next, status: "editing" };
}

/** closest 만 쓰는 누른 자리(DOM Element 가 맞는다 — 시험은 흉내) */
export interface ClosestTarget {
  closest(selector: string): unknown;
}

/**
 * 묶음에서 누른 자리의 mousedown 기본 동작(포커스 옮김)을 막아 포커스를 입력 칸에 남길까: 입력 중에 단추(견본·굵게·[다시 시도])나 고르기 창을
 * 누를 때. 글 칸(크기·16진)은 포커스를 받아야 쓸 수 있어 막지 않는다. 줄 층에서 왔으면 누른 칸이 포커스를 받는다
 */
export function pressKeepsInput(drafting: boolean, target: ClosestTarget | null): boolean {
  return drafting && target !== null && target.closest("button, input[type=color]") != null;
}

/** 묶음 안의 자리인가(useLineOutside 가 입력 칸의 "안쪽"으로 본다 — D22) */
export function insideFormatGroup(target: ClosestTarget | null): boolean {
  return target !== null && target.closest(`[${LINE_FORMAT_ATTR}]`) != null;
}

/** 바꿈을 넣을 수 있나: 막힌 까닭(reason)이 먼저, 바쁘거나 끝내는 중이면 기다리라는 알림, 넣을 수 있으면 null */
export function formatGate(reason: string | null, busy: boolean, locked: boolean): string | null {
  return reason ?? (busy || locked ? LINE_FORMAT_TEXT.waitRefused : null);
}

/** 묶음 안 Esc 의 목적지: 입력 중이면 입력 칸(초안은 그대로), 줄 층에서 왔으면 그 줄 단추 */
export function escapeTarget(drafting: boolean): "input" | "line" {
  return drafting ? "input" : "line";
}
