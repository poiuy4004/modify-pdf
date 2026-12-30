// 글자 서명의 크기 조절(3단계 과제 17 수정 2회차, 조정자 판정): 서명 표시가 있는 텍스트는 한 줄 서명이다 — 상자는 늘
// 너비 = 잰 글 너비 + 여유 2pt, 높이 = 잰 높이(signature-place.ts 가 넣을 때와 같다). 손잡이로 크기를 바꾸면 글자 크기(size)가 비율대로 바뀌고
// 끌지 않는 맞은편(꼭짓점 손잡이면 맞은 꼭짓점, 변 손잡이면 맞은 변 가운데)이 고정된다. Shift 는 아무것도 바꾸지 않는다 — 한 줄 글은 비율을
// 풀 수 없다(글자가 납작해지지 않는다). 끄는 동안의 덧그리기(resizeSignatureText)와 놓은 뒤 엔진으로 다시 잰 확정(signatureTextFrame)이
// 같은 고정점을 쓰므로 놓을 때 튀지 않는다(글 너비는 글자 크기에 비례하고 여유만 그대로다).
// 보통 텍스트 상자는 과제 15 규칙 그대로(너비만 바뀌고 다시 흐른다 — object-gesture resizeText).
import { applyMatrix, type Point } from "./coords.ts";
import { frameMatrix } from "./frame-geometry.ts";
import { frameCorners, handleSign, resizeFrame, type Handle } from "./object-geometry.ts";
import { FONT_SIZE_RANGE, MIN_OBJECT_SIZE, type Frame, type PageObject, type TextObject } from "./objects.ts";

/** 글자 서명 상자의 여유(pt) — 잰 너비에 더한다 */
export const SIGNATURE_TEXT_SLACK_PT = 2;
/** 글자 서명을 잴 때의 상자 너비(쪽 단위) — 한 줄로 재도록 넓게 */
export const SIGNATURE_MEASURE_WIDTH = 100_000;

export const isSignatureText = (o: PageObject): o is TextObject & { readonly signature: true } => o.kind === "text" && o.signature === true;

/** 손잡이 맞은편 고정점의 상자 로컬 좌표(가운데 원점, y 위). null = 왼위 꼭짓점(글을 고치거나 서식을 바꿀 때) */
function anchorLocal(handle: Handle | null, w: number, h: number): Point {
  const { sx, sy } = handleSign(handle ?? "se");
  return { x: (-sx * w) / 2, y: (-sy * h) / 2 };
}

/** handle 맞은편 고정점을 그대로 둔 채 너비·높이를 w·h 로(각은 그대로) */
export function anchoredFrame(f: Frame, handle: Handle | null, w: number, h: number): Frame {
  const fixed = applyMatrix(frameMatrix(f), anchorLocal(handle, f.w, f.h));
  const off = applyMatrix(frameMatrix({ cx: 0, cy: 0, w, h, angle: f.angle }), anchorLocal(handle, w, h));
  return { cx: fixed.x - off.x, cy: fixed.y - off.y, w, h, angle: f.angle };
}

/** 엔진이 잰 너비·높이(쪽 단위)로 한 줄 서명 상자를 맞춘다(고정점은 anchoredFrame) */
export function signatureTextFrame(f: Frame, handle: Handle | null, measuredW: number, measuredH: number, userUnit: number): Frame {
  return anchoredFrame(f, handle, measuredW + SIGNATURE_TEXT_SLACK_PT / userUnit, measuredH);
}

/** 글자 크기를 k 배(FONT_SIZE_RANGE 로 죈다). 상자는 글 너비·높이가 같은 배율, 여유는 그대로 */
export function scaleSignatureText(o: TextObject, k: number, handle: Handle | null, userUnit: number): TextObject {
  const size = Math.min(FONT_SIZE_RANGE[1], Math.max(FONT_SIZE_RANGE[0], o.size * k));
  const s = size / o.size;
  const slack = SIGNATURE_TEXT_SLACK_PT / userUnit;
  const inner = Math.max(0, o.frame.w - slack);
  return { ...o, size, frame: anchoredFrame(o.frame, handle, inner * s + slack, o.frame.h * s) };
}

/**
 * 손잡이를 pointer(쪽 공간 — 손잡이가 옮겨 갈 자리)로 끈 글자 서명. 비율은 늘 고정(resizeFrame keepRatio 가 고른 축의 새 길이). 가로 손잡이면
 * 상자 너비가 포인터를 따르게 여유를 뺀 글 너비로 배율을 잡는다(여유는 그대로라 너비 비율로 잡으면 손잡이가 포인터에서 조금씩 어긋난다)
 */
export function resizeSignatureText(o: TextObject, handle: Handle, pointer: Point, userUnit: number): TextObject {
  const cand = resizeFrame(o.frame, handle, pointer, { keepRatio: true, minSize: MIN_OBJECT_SIZE / userUnit });
  const slack = SIGNATURE_TEXT_SLACK_PT / userUnit;
  const inner = o.frame.w - slack;
  const k = handleSign(handle).sx === 0 || inner <= 0 ? cand.h / o.frame.h : Math.max(0, cand.w - slack) / inner;
  return scaleSignatureText(o, k, handle, userUnit);
}

/**
 * 속성 패널의 너비·높이 칸으로 바꾼 글자 서명의 새 글자 크기(FONT_SIZE_RANGE 로 죈다): 너비 칸이면 상자 너비가 그 값이 되게(여유를 뺀 글
 * 너비의 배율), 높이 칸이면 높이 배율. 상자는 이 크기로 다시 잰 뒤 맞춘다(text-flow restyle — 왼위 고정)
 */
export function signatureSizeForBox(o: TextObject, field: "w" | "h", next: Frame, userUnit: number): { size: number; clamped: boolean; box: number } {
  const slack = SIGNATURE_TEXT_SLACK_PT / userUnit;
  const inner = o.frame.w - slack;
  const k = field === "h" || inner <= 0 ? next.h / o.frame.h : Math.max(0, next.w - slack) / inner;
  const raw = o.size * k;
  const size = Math.min(FONT_SIZE_RANGE[1], Math.max(FONT_SIZE_RANGE[0], raw));
  const r = size / o.size;
  // 죈 크기에서의 그 칸 값(쪽 단위) — 죄었으면 패널이 "범위에 맞춰" 알린다(재검토 Minor 4)
  return { size, clamped: size !== raw, box: field === "h" ? o.frame.h * r : Math.max(0, inner) * r + slack };
}

export interface SignatureFit {
  readonly obj: TextObject;
  /** 쪽에 들게 글자 크기를 줄였다 */
  readonly shrunk: boolean;
  /** 가장 작은 글자 크기(FONT_SIZE_RANGE[0])로도 쪽에 다 들지 않는다 — 가운데를 쪽 가운데로 */
  readonly overflow: boolean;
}

const EPS = 1e-6;

/**
 * 글자 서명을 쪽 안에(과제 17 수정 3회차 — 재검토 I2): 기울인 상자의 외곽 상자(쪽 공간 — 돌린 쪽이어도 쪽 상자는 같다)가 쪽보다 크면
 * 넣을 때와 같은 셈으로 글자 크기를 줄이고(글 너비·높이는 글자 크기에 비례, 여유는 그대로. handle 맞은편 고정 — 없으면 왼위), 그 뒤 외곽
 * 상자가 쪽 안에 들도록 옮긴다. 가장 작은 글자 크기로도 넘으면 외곽 상자 가운데를 쪽 가운데로 둔다(overflow)
 */
export function fitSignatureToPage(o: TextObject, page: { readonly width: number; readonly height: number }, userUnit: number, handle: Handle | null = null): SignatureFit {
  const slack = SIGNATURE_TEXT_SLACK_PT / userUnit;
  const rad = (o.frame.angle * Math.PI) / 180, c = Math.abs(Math.cos(rad)), s = Math.abs(Math.sin(rad));
  // 축마다 쪽에 들려면 글 부분을 몇 배로 해야 하는가. 줄일지와 넘쳤는지를 모두 이 배율과 같은 EPS 로 가른다(최종 검토 A2.M2 — 전에는 넘침을
  // 외곽 상자 길이에 절대 EPS 로 따로 재어, 배율이 [1 − EPS, 1) 인 경계에서 줄이지 않고도 "다 들지 않는다"고 알렸다)
  const fits = (t: TextObject) => {
    const inner = Math.max(0, t.frame.w - slack), h = t.frame.h;
    return { x: (page.width - slack * c) / Math.max(EPS, inner * c + h * s), y: (page.height - slack * s) / Math.max(EPS, inner * s + h * c) };
  };
  const k0 = fits(o), k = Math.min(1, k0.x, k0.y);
  let obj = o;
  if (k < 1 - EPS) {
    const inner = Math.max(0, o.frame.w - slack), h = o.frame.h;
    const size = Math.max(FONT_SIZE_RANGE[0], o.size * k), r = size / o.size;
    obj = { ...o, size, frame: anchoredFrame(o.frame, handle, inner * r + slack, h * r) };
  }
  const k1 = obj === o ? k0 : fits(obj), overX = k1.x < 1 - EPS, overY = k1.y < 1 - EPS;
  const cs = frameCorners(obj.frame);
  const xs = cs.map((p) => p.x), ys = cs.map((p) => p.y);
  // 넘친 축은 가운데를 쪽 가운데로, 아니면 쪽 안으로(경계 창의 EPS 만큼 넘는 것은 한쪽 변에 붙인다)
  const shift = (lo: number, hi: number, room: number, over: boolean): number =>
    over ? room / 2 - (lo + hi) / 2 : lo < 0 ? -lo : hi > room ? Math.max(room - hi, -lo) : 0;
  const dx = shift(Math.min(...xs), Math.max(...xs), page.width, overX), dy = shift(Math.min(...ys), Math.max(...ys), page.height, overY);
  if (dx !== 0 || dy !== 0) obj = { ...obj, frame: { ...obj.frame, cx: obj.frame.cx + dx, cy: obj.frame.cy + dy } };
  return { obj, shrunk: obj.size !== o.size, overflow: overX || overY };
}

/** 글자 서명 입력 칸이 오른쪽으로 자랄 수 있는 길이(쪽 단위): 상자 왼쪽 변 가운데에서 상자 가로 방향으로 쪽 경계까지 */
export function signatureRoom(f: Frame, page: { readonly width: number; readonly height: number }): number {
  const u = applyMatrix(frameMatrix({ ...f, cx: 0, cy: 0 }), { x: 1, y: 0 }), ux = u.x, uy = u.y;
  const start = applyMatrix(frameMatrix(f), { x: -f.w / 2, y: 0 });
  const until = (p: number, u: number, room: number): number => (Math.abs(u) < EPS ? Infinity : u > 0 ? (room - p) / u : -p / u);
  return Math.max(0, Math.min(until(start.x, ux, page.width), until(start.y, uy, page.height)));
}
