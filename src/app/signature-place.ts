// 서명을 쪽에 놓는 셈(3단계 과제 17, 스펙 5.2 — 서명은 새 종류가 아니다: 그린 서명 = 그리기, 글자 서명 = 나눔펜글씨 텍스트, 그림 = 이미지).
//  - 자리: 쪽 가운데. 크기는 보이는 쪽 기준(덧붙임 A10 — 돌린 쪽에서는 상자 각 uprightAngle(R), 너비·높이는 화면 방향).
//  - 그린 서명·그림: 너비 150pt, 비율 유지. 보이는 쪽 너비·높이의 60% 를 넘으면 같은 비율로 줄인다(높이 제한은 brief 에 없어 더했다 —
//    세로로 긴 서명이 쪽 밖으로 나가지 않게). 짧은 변은 비율을 지킨 채 최소 크기(4pt)까지 키우고, 그래도 보이는 쪽보다 길면 쪽 안으로 줄인다.
//  - 글자 서명: pen-400 32pt 검정, 너비 = 엔진이 잰 가장 긴 줄 + 2pt(줄이 나뉘지 않을 여유), 높이 = 잰 높이(설계 결정 6 — 저장과 같다).
//    쪽 60% 보다 크면 글자 크기와 상자를 같은 배율로 줄인다(엔진 폭·높이는 글자 크기에 비례 — text-layout.ts). 글자 크기는 4 이상.
import type { Rotation } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { uprightAngle } from "../core/object-keys.ts";
import { visiblePageSize } from "../core/object-panel.ts";
import { FONT_SIZE_RANGE, MIN_OBJECT_SIZE, TEXT_DEFAULTS, type Frame, type PageObject, type TextObject } from "../core/objects.ts";
import { unitWidth } from "../core/shape-draw.ts";
import { SIGNATURE_MEASURE_WIDTH, SIGNATURE_TEXT_SLACK_PT } from "../core/signature-text.ts";
import type { TextMeasure } from "../engine/protocol.ts";
import type { SignatureTemplate } from "./recent-signatures.ts";
import type { TextDraft } from "./text-flow.ts";

export const SIGNATURE_WIDTH_PT = 150;
/** 보이는 쪽에서 차지할 수 있는 몫 */
export const SIGNATURE_PAGE_RATIO = 0.6;
export const SIGNATURE_TEXT_SIZE_PT = 32;
export const SIGNATURE_INK_WIDTH_PT = 2;
export const SIGNATURE_COLOR = "#000000";

interface PageSize {
  readonly width: number;
  readonly height: number;
}

/** 쪽 가운데의 상자(가로/세로 aspect). page 는 돌리기 전 쪽 크기(쪽 단위) */
export function signatureFrame(aspect: number, page: PageSize, userUnit: number, rotation: Rotation = 0): Frame {
  const vis = visiblePageSize(page, rotation);
  let w = Math.min(SIGNATURE_WIDTH_PT / userUnit, SIGNATURE_PAGE_RATIO * vis.width);
  let h = w / aspect;
  if (h > SIGNATURE_PAGE_RATIO * vis.height) {
    h = SIGNATURE_PAGE_RATIO * vis.height;
    w = h * aspect;
  }
  // 짧은 변이 최소 크기보다 작으면 비율 그대로 키운다(쪽 60% 상한보다 비율이 앞선다 — 검토 Minor 1). 그래도 보이는 쪽보다 길어지면
  // 쪽 안으로 줄인다(그때는 짧은 변이 최소 크기보다 작다 — 비율과 쪽 안이 먼저)
  const grow = Math.max(1, MIN_OBJECT_SIZE / userUnit / Math.min(w, h));
  const fit = Math.min(1, vis.width / (w * grow), vis.height / (h * grow));
  return { cx: page.width / 2, cy: page.height / 2, w: w * grow * fit, h: h * grow * fit, angle: uprightAngle(rotation) };
}

/** 그리기 칸 선 굵기(CSS px): 획이 없거나 점 하나일 때 */
export const PAD_LINE_DEFAULT_PX = 2.5;
/** 그리기 칸 선 굵기 하한(CSS px) — 이보다 가늘면 칸에서 보이지 않는다(작게 그린 서명. 결과에서도 가늘다) */
export const PAD_LINE_MIN_PX = 1;
/** 상한 — 칸에 아주 작게 그린 서명이 뭉개지지 않게 */
const PAD_LINE_MAX_PX = 12;

/**
 * 그리기 칸(px)에 그린 획을 넣었을 때와 같은 굵기 비율로 보일 선 굵기(검토 Minor 6): 넣으면 획의 상자가 signatureFrame 너비(보통 150pt)가
 * 되고 선은 2pt 이므로, 칸에서는 2pt × (상자 너비 px / 결과 너비 pt). 결과 너비는 US Letter 쪽(612×792) 기준(대부분의 서명은 쪽 크기와
 * 상관없이 150pt — 세로로 긴 서명만 쪽 높이에 묶인다). 상자는 inkFrame 과 같이 최소 4 를 둔다.
 */
export function padLineWidth(strokes: readonly (readonly number[])[]): number {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, points = 0;
  for (const s of strokes) {
    for (let i = 0; i + 1 < s.length; i += 2) {
      x0 = Math.min(x0, s[i]!); x1 = Math.max(x1, s[i]!);
      y0 = Math.min(y0, s[i + 1]!); y1 = Math.max(y1, s[i + 1]!);
      points++;
    }
  }
  if (points < 2) return PAD_LINE_DEFAULT_PX;
  const w = Math.max(MIN_OBJECT_SIZE, x1 - x0), h = Math.max(MIN_OBJECT_SIZE, y1 - y0);
  const resultW = signatureFrame(w / h, { width: 612, height: 792 }, 1).w;
  return Math.min(PAD_LINE_MAX_PX, Math.max(PAD_LINE_MIN_PX, SIGNATURE_INK_WIDTH_PT * w / resultW));
}

function textObject(text: string, page: PageSize, userUnit: number, m: TextMeasure, rotation: Rotation): TextObject {
  const vis = visiblePageSize(page, rotation);
  const size0 = SIGNATURE_TEXT_SIZE_PT / userUnit;
  const slack = SIGNATURE_TEXT_SLACK_PT / userUnit;
  // 상자(잰 너비 × k + 여유)가 쪽 60% 안에 들게 — 여유는 줄이지 않는다(한 줄 서명 상자 — signature-text.ts, 수정 2회차)
  const fit = Math.min(1, Math.max(0, SIGNATURE_PAGE_RATIO * vis.width - slack) / m.width, (SIGNATURE_PAGE_RATIO * vis.height) / m.height);
  const k = Math.max(fit, FONT_SIZE_RANGE[0] / size0);
  const frame: Frame = { cx: page.width / 2, cy: page.height / 2, w: m.width * k + slack, h: m.height * k, angle: uprightAngle(rotation) };
  return {
    kind: "text", frame, opacity: 1, text, font: "pen-400", size: size0 * k, color: SIGNATURE_COLOR, align: "left", lineHeight: TEXT_DEFAULTS.lineHeight,
    signature: true,
  };
}

/**
 * 서명 틀 → 넣을 개체. 글자 서명은 measure(엔진 layoutText 로 pen-400 32pt 를 잰 값 — signatureTextDraft)가 있어야 한다(없으면 RangeError)
 */
export function signatureObject(t: SignatureTemplate, page: PageSize, userUnit: number, measure: TextMeasure | null, rotation: Rotation = 0): PageObject {
  switch (t.kind) {
    case "ink":
      return {
        kind: "ink", frame: signatureFrame(t.aspect, page, userUnit, rotation), opacity: 1, strokes: t.strokes.map((s) => [...s]),
        color: SIGNATURE_COLOR, width: unitWidth(SIGNATURE_INK_WIDTH_PT, userUnit), signature: true,
      };
    case "image":
      return { kind: "image", frame: signatureFrame(t.aspect, page, userUnit, rotation), opacity: 1, asset: t.asset, signature: true };
    case "text":
      if (measure === null) throw new RangeError("글자 서명은 잰 값이 있어야 놓을 수 있습니다");
      return textObject(t.text, page, userUnit, measure, rotation);
  }
}

/** 글자 서명을 잴 초안(text-flow measure 에 넘긴다): pen-400 32pt(쪽 단위), 줄을 나누지 않을 넓은 상자 */
export function signatureTextDraft(page: PageId, text: string, userUnit: number): TextDraft {
  const base: TextObject = {
    kind: "text", frame: { cx: 0, cy: 0, w: SIGNATURE_MEASURE_WIDTH, h: 1, angle: 0 }, opacity: 1, text, font: "pen-400",
    size: SIGNATURE_TEXT_SIZE_PT / userUnit, color: SIGNATURE_COLOR, align: "left", lineHeight: TEXT_DEFAULTS.lineHeight,
  };
  return { page, id: null, base, text };
}
