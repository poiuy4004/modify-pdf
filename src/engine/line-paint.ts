// 획 상태 추적(4단계 B 과제 2 — 계획 D6·D7): 서식 단계가 줄 뒤에 원래 획 상태를 되적고(흉내 굵게), 채움+획 모드 줄의 획 색을 바꾸려면
// 글자가 찍힐 때의 획 색·선 굵기·이음·점선·불투명도를 알아야 한다. 그 값을 Gfx.paint 에 담는다(q 가 Gfx 를 통째로 저장하므로 q/Q 로 되돌아온다).
// 원칙: Paint 는 불변 값이다(pushQ 는 Gfx 를 얕게 복사한다) — 바꿀 때마다 새 객체. 획 명령은 h.touched() 를 부르지 않는다:
// 글자 상태(GlyphState)는 그대로라 A 의 mixedState·sameState 판정이 바뀌지 않는다.
// 연산자의 뜻(PDF 32000-1 8.4.3·8.4.5·8.6.8 표 57·58, 설치본 PDF.js 6.5.438 pdf.worker.mjs 의 setGState — LW·LJ·D·CA·ca 를 그래픽 상태로,
// 찾지 못한 gs 이름은 무시(ignoreErrors)): G·RG·K 는 장치 공간과 색, CS 는 공간, SC·SCN 은 지금 공간의 색, w·j·d 는 선 굵기·이음·점선.
import { latin1 } from "./content-lexer.ts";
import { exact } from "./content-ops.ts";
import { deviceColorAt, numbers, type Cmd } from "./line-cmd.ts";
import type { OpHost } from "./line-glyph-ops.ts";
import type { GsPaint } from "./line-resources.ts";

/**
 * 글자가 찍힐 때의 획 상태. stroke 는 채움 지문과 같은 꼴 `${space}|${op} ${원문}`. width·join·dash 는 피연산자 원문(gs 에서 왔으면 엔진이
 * 다시 쓴 값), 읽지 못했으면 빈 글("") — 다음에 그 값을 바르게 정하는 명령이 푼다. 불투명도는 모르면 null.
 * unknown = 그 가운데 하나라도 모른다(서식 단계는 이것이 참이면 획 상태를 되적을 수 없어 거절한다)
 */
export interface Paint {
  readonly stroke: string;
  readonly width: string;
  readonly join: string;
  readonly dash: string;
  readonly strokeAlpha: number | null;
  readonly fillAlpha: number | null;
  readonly unknown: boolean;
}

/** 모르는 값(width·join·dash) */
const UNKNOWN = "";

/** 그래픽 상태의 초기값(PDF 32000-1 표 52: 검정 DeviceGray, 선 굵기 1, 이음 0, 실선, 불투명) */
export const INITIAL_PAINT: Paint = Object.freeze({
  stroke: "DeviceGray|G 0", width: "1", join: "0", dash: "[] 0", strokeAlpha: 1, fillAlpha: 1, unknown: false,
});

/** 바꾼 새 Paint(unknown 은 다시 셈한다) */
function withPaint(h: OpHost, change: Partial<Omit<Paint, "unknown">>): void {
  const p = { ...h.gfx.paint, ...change };
  const unknown = p.width === UNKNOWN || p.join === UNKNOWN || p.dash === UNKNOWN || p.strokeAlpha === null || p.fillAlpha === null;
  h.gfx.paint = { ...p, unknown };
}

const rawOf = (h: OpHost, c: Cmd): string => c.at.map(([s, e]) => latin1(h.bytes, s, e)).join(" ");

/**
 * 획 색 지문(채움의 fill 과 같은 꼴). space 가 null 이면 지금 획 색 공간 그대로. 장치 색 연산자(device)는 PDF.js 가 실제로 쓰는 피연산자
 * (deviceColorAt — 모자라거나 수가 아니면 아무것도 바꾸지 않고, 남으면 마지막 n 개)만 싣는다(수정 1·과제 3)
 */
function stroke(h: OpHost, c: Cmd, space: string | null, device = false): void {
  const at = device ? deviceColorAt(c) : c.at;
  if (at === null) return;
  if (space !== null) h.gfx.strokeSpace = space;
  withPaint(h, { stroke: `${h.gfx.strokeSpace}|${c.op} ${at.map(([s, e]) => latin1(h.bytes, s, e)).join(" ")}` });
}

/** 수 하나짜리 획 값(w·j): 바르면 피연산자 원문, 아니면 모름 */
const oneNumber = (h: OpHost, c: Cmd): string => (numbers(c, 1) === null ? UNKNOWN : rawOf(h, c));

/** 점선 배열 원문: 대괄호 안이 수와 공백뿐 */
const DASH_ARRAY = /^\[[\s\d.+-]*\]$/;

/** d: [배열] 위상 — 두 피연산자의 원문을 " " 로 이은 것. 꼴이 틀리면 모름 */
function dash(h: OpHost, c: Cmd): string {
  const [arr, phase] = c.operands;
  if (c.operands.length !== 2 || arr?.kind !== "other" || phase?.kind !== "number" || !Number.isFinite(phase.value)) return UNKNOWN;
  const [s, e] = c.at[0]!;
  return DASH_ARRAY.test(latin1(h.bytes, s, e)) ? rawOf(h, c) : UNKNOWN;
}

type Handler = (h: OpHost, c: Cmd) => void;
/** 획 연산자 → 처리(line-glyph-ops.ts 의 STATE_OPS 에 합쳐진다) */
export const PAINT_OPS: ReadonlyMap<string, Handler> = new Map<string, Handler>([
  ["G", (h, c) => stroke(h, c, "DeviceGray", true)],
  ["RG", (h, c) => stroke(h, c, "DeviceRGB", true)],
  ["K", (h, c) => stroke(h, c, "DeviceCMYK", true)],
  ["CS", (h, c) => stroke(h, c, rawOf(h, c))],
  ["SC", (h, c) => stroke(h, c, null)],
  ["SCN", (h, c) => stroke(h, c, null)],
  ["w", (h, c) => withPaint(h, { width: oneNumber(h, c) })],
  ["j", (h, c) => withPaint(h, { join: oneNumber(h, c) })],
  ["d", (h, c) => withPaint(h, { dash: dash(h, c) })],
]);

/** gs 의 획 값을 적용한다. "unknown"(값을 읽지 못한 사전·어느 사전인지 모름)이면 다섯 값을 모두 모른다 */
export function applyGsPaint(h: OpHost, p: GsPaint | "unknown"): void {
  if (p === "unknown") return withPaint(h, { width: UNKNOWN, join: UNKNOWN, dash: UNKNOWN, strokeAlpha: null, fillAlpha: null });
  const change: { -readonly [K in Exclude<keyof Paint, "unknown">]?: Paint[K] } = {};
  if (p.LW !== undefined) change.width = exact(p.LW);
  if (p.LJ !== undefined) change.join = exact(p.LJ);
  if (p.D !== undefined) change.dash = p.D;
  if (p.CA !== undefined) change.strokeAlpha = p.CA;
  if (p.ca !== undefined) change.fillAlpha = p.ca;
  if (Object.keys(change).length > 0) withPaint(h, change);
}
