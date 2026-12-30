// 줄 하나의 서식 계획(4단계 B 과제 3 — 계획 D6, 검사 F2·F3): 서식 범위(line-format-span.ts)에 끼워 넣을 패치와 서식 갈래.
// 색: 줄 앞에 `r g b rg`, 줄 안 채움 색 명령 뒤마다 다시 `r g b rg`, 줄 뒤에 끝 글자의 원래 채움 지문을 되적는다(restoreFillOps).
// 채움+획 모드(2·6) 글자가 있는 줄은 획 색도 같은 방식으로 바꾸고 되적는다(스펙 5.4 "모두 새 색" — 사전 검토 I4). 받는 렌더 모드는 채움이 있는
// 0·2·4·6 이고 1·3·5·7(획만·보이지 않음·잘라내기만)은 format-mode. Type 3 글자는 글리프 절차가 d1 일 때만 색을 받는다(아니면 format-mode).
// 원래 채움이 무늬면 format-color. 바뀌지 않은 글자의 바이트는 다시 적지 않는다 — 끼워 넣기와 찍기 명령 가르기(line-format-split.ts)만 한다.
// 굵게(과제 4)는 line-format-bold.ts, 크기(과제 5)는 line-format-size.ts 가 만든 앞·뒤 명령을 색 다음에 정해진 차례로 잇는다.
import type { LineRefusal } from "../core/line-info.ts";
import type { LineTag } from "../core/line-edits.ts";
import { colorToRgb01, type LineFormat } from "../core/line-format.ts";
import type { Glyph, PageRead } from "./line-glyphs.ts";
import type { Patch } from "./line-patch.ts";
import type { ColorSpaceKind } from "./line-resources.ts";
import type { FormatSpan } from "./line-format-span.ts";
import { fmt } from "./content-ops.ts";
import { FILL_COLOR_OPS, isPatternFill, restoreFillOps, restoreStrokeOps } from "./line-fill-color.ts";
import { tokenPatch } from "./line-keep-syntax.ts";
import { edgePatches } from "./line-format-split.ts";
import { boldParts, type FormatParts } from "./line-format-bold.ts";
import { sizeParts } from "./line-format-size.ts";
import { spanDepths, type SpanDepths } from "./line-format-depth.ts";

export interface FormatInput {
  readonly content: Uint8Array;
  readonly read: PageRead;
  readonly span: FormatSpan;
  readonly format: LineFormat;
  readonly kindOf: (name: string) => ColorSpaceKind;
}
export type FormatPlan = { readonly ok: true; readonly patches: Patch[]; readonly tags: LineTag[] } | { readonly ok: false; readonly reason: LineRefusal };

/** 채움이 있는 렌더 모드(D6) */
const FILL_MODES: ReadonlySet<number> = new Set([0, 2, 4, 6]);
/** 채움과 획을 함께 하는 모드 — 색 서식이 획 색도 바꾼다 */
const STROKE_MODES: ReadonlySet<number> = new Set([2, 6]);
const STROKE_COLOR_OPS: ReadonlySet<string> = new Set(["G", "RG", "K", "CS", "SC", "SCN"]);
const NONE: FormatParts = { head: "", back: "", inside: [] };

const refuse = (reason: LineRefusal): FormatPlan => ({ ok: false, reason });

/** 새 색의 피연산자 `r g b`(0~1, fmt — 새 값이라 반올림해도 된다). 확인(D10 ④)의 기대 지문도 이 원문으로 만든다 */
export const rgbOperands = (color: NonNullable<LineFormat["color"]>): string => colorToRgb01(color).map(fmt).join(" ");

/**
 * Type 3 글자가 바깥 채움 색으로 그려지는가: 글리프 절차가 d1 로 시작할 때만(설치본 PDF.js 6.5.438 pdf.worker.mjs 의 Type 3 읽기 —
 * 첫 명령이 setCharWidthAndBounds(d1)면 절차 안의 색 명령을 지우고 바깥 색을 쓴다. d0 이면 절차가 스스로 색을 정할 수 있다 — 과제 3 검토 Minor 2)
 */
const takesTextColor = (g: Glyph): boolean => g.font.kind !== "type3" || g.font.type3UsesTextColor?.(g.unit) === true;

/**
 * 색 서식의 앞·뒤 명령과 줄 안 패치(D6). 받을 수 없으면 거절. 줄 안 다시 적기는 깊이 0 이상의 명령 뒤에만, 시작 깊이로 다시 들어가는 q 뒤에는
 * 줄 앞 명령을 다시 적는다(과제 12a — line-format-depth.ts)
 */
function colorParts(input: FormatInput, rgb: string, depths: SpanDepths): FormatParts | LineRefusal {
  const { content, read, span } = input;
  const glyphs = read.glyphs.slice(span.first, span.last + 1);
  if (glyphs.some((g) => !FILL_MODES.has(g.state.mode) || !takesTextColor(g))) return "format-mode";
  const stroke = glyphs.some((g) => STROKE_MODES.has(g.state.mode));
  // 모드가 섞인 줄: 범위 안 Tr·gs 는 받지 않으므로 지금은 q/Q(형제 블록·균형 블록 — Q 가 Tr 을 되돌린다)로만 생긴다(과제 12a). 획 색을 블록마다
  // 따로 정하지 않으므로 채움만인 글자의 획까지 바꾸게 된다
  if (stroke && glyphs.some((g) => !STROKE_MODES.has(g.state.mode))) return "format-mode";
  if (stroke && glyphs.some((g) => g.paint.unknown)) return "format-ops";
  if (glyphs.some((g) => isPatternFill(g.state.fill, input.kindOf))) return "format-color";
  const tail = glyphs[glyphs.length - 1]!;
  const fillBack = restoreFillOps(tail.state.fill), strokeBack = stroke ? restoreStrokeOps(tail.paint.stroke) : "";
  if (fillBack === null || strokeBack === null) return "format-color";
  const setFill = `${rgb} rg`, setStroke = `${rgb} RG`, head = stroke ? `${setFill} ${setStroke}` : setFill;
  const inside: Patch[] = [];
  for (const [i, op] of span.ops.entries()) {
    if (depths.after[i]! < 0) continue; // 깊이 −1(형제 블록 사이)은 바깥 상태 — 끼우면 줄 밖으로 샌다
    if (FILL_COLOR_OPS.has(op.op)) inside.push(tokenPatch(content, op.end, op.end, ` ${setFill}`));
    else if (stroke && STROKE_COLOR_OPS.has(op.op)) inside.push(tokenPatch(content, op.end, op.end, ` ${setStroke}`));
  }
  for (const i of depths.reentries) inside.push(tokenPatch(content, span.ops[i]!.end, span.ops[i]!.end, ` ${head}`));
  return { head, back: stroke ? `${fillBack} ${strokeBack}` : fillBack, inside };
}

/** 앞·뒤 명령 잇기(빈 것은 빼고) */
const join = (...parts: readonly string[]): string => parts.filter((p) => p !== "").join(" ");

/**
 * 줄 하나의 서식 계획: 패치(자리 차례 — 같은 자리는 만든 차례)와 서식 갈래(색만이면 [], 크기면 "shifted", 굵게면 "bold" — LINE_TAGS 차례).
 * 거절이면 까닭(D5). 끼우는 명령의 차례는 하나로 고정한다: 앞 = 채움 → 획 색 → w j d Tr → Tf, 뒤 = 채움 되적기 → 획 되적기 →
 * w j d Tr 되적기 → Tf 되적기 → 펜 보정. 굵게의 획 굵기는 크기 서식이 있으면 배율을 건(실제로 쓴) 크기로 셈한다(D7)
 */
export function planFormat(input: FormatInput): FormatPlan {
  const { format, content, read, span } = input;
  const rgb = format.color === undefined ? null : rgbOperands(format.color);
  const depths = spanDepths(span.ops);
  if (depths === null) return refuse("format-ops"); // 범위 훑기가 이미 막는 꼴(닿지 않는 그물 — 지우지 않는다)
  const color = rgb === null ? NONE : colorParts(input, rgb, depths);
  if (typeof color === "string") return refuse(color);
  const bold = format.bold === true ? boldParts(content, read, span, rgb, input.kindOf, depths, format.scale) : NONE;
  if (typeof bold === "string") return refuse(bold);
  const size = format.scale === undefined ? NONE : sizeParts(content, read, span, format.scale);
  if (typeof size === "string") return refuse(size);
  const tags: LineTag[] = [...(format.scale !== undefined ? ["shifted" as const] : []), ...(format.bold === true ? ["bold" as const] : [])];
  if (color === NONE && bold === NONE && size === NONE) return { ok: true, patches: [], tags };
  const edges = edgePatches(content, read, span.first, span.last, join(color.head, bold.head, size.head), join(color.back, bold.back, size.back));
  if (edges === null) return refuse("format-ops");
  const patches = [...edges, ...color.inside, ...bold.inside, ...size.inside];
  return { ok: true, patches: patches.sort((a, b) => a.start - b.start || a.end - b.end), tags };
}
