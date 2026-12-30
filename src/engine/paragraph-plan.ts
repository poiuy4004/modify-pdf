// src/engine/paragraph-plan.ts
// 문단 편집 하나의 계획(5단계 D — 스펙 8.2, 계획 D1·D2·D8): 원본 모형 위에서 문단 글을 다시 나눠, 글이 달라진 원본 줄은 4단계 지우기 편집(text "")으로,
// 새 줄은 도장 하나로 낸다. 글이 같은 줄은 편집에 넣지 않는다(바이트 그대로). 도장은 문단 마지막 원본 줄의 편집이 싣는다 — 그 줄이 그대로면 글이 같은
// 편집(계획이 도장뿐)을 하나 더한다. 마지막 원본 줄은 문단에서 줄 번호가 가장 크므로, 도장을 실은 편집은 언제나 edits 의 마지막이다.
// 지우기 편집의 판정·적용·확인은 4단계 길(applyLineEdits)이 한다. 원래 줄 수를 넘는 줄은 같은 간격으로 문단 아래에 늘어나고(과제 8 — D17),
// 놓은 줄의 자리(쪽 끝·같은 기준선·클립·겹침)는 paragraph-room.ts 가 판정한다.
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import type { ParagraphVerdict } from "../core/paragraph-edits.ts";
import type { Box4, ParagraphFlowLine, ParagraphJudgement } from "../core/paragraph-info.ts";
import { cleanParagraphText, joinLines } from "../core/paragraph-join.ts";
import type { PageModel } from "./line-apply.ts";
import { useStep } from "./line-glyph-step.ts";
import type { EditInput } from "./line-plan.ts";
import { lineBoxAt, unionBox } from "./paragraph-box.ts";
import { flowParagraph, type FlowLine } from "./paragraph-flow.ts";
import { grownOrigin } from "./paragraph-grow.ts";
import { roomFor } from "./paragraph-room.ts";
import { shapeOf, type ParagraphShape, type ShapeResult } from "./paragraph-shape.ts";
import { anchorOf, buildStamp, type StampRow } from "./paragraph-stamp.ts";

export interface ParagraphInput { readonly lines: readonly number[]; readonly prints: readonly string[]; readonly text: string; readonly font?: LineFontChoice }
/** 겹침 판정의 장애물(paint·annots — paragraph-room.ts 가 쓴다)과, 적용된 가리기 영역(areas)·그 영역에 걸친 줄 번호(redacted) — D35. 과제 9 의 planEnvOf 가 채운다 */
/** paint = 문단을 덮으면 바탕으로 빠질 수 있는 상자, shapes = 늘 장애물인 칠·획 경로 상자(scanBoxes — 과제 16 F3) */
export interface PlanEnv { readonly paint: readonly Box4[]; readonly annots: readonly Box4[]; readonly shapes?: readonly Box4[]; readonly redacted?: ReadonlySet<number>; readonly areas?: readonly Box4[] }
export interface ParagraphPlan {
  /** 지우기 편집들(줄 번호 오름차순). 도장은 마지막 편집(문단 마지막 원본 줄)이 싣는다 */
  readonly edits: readonly EditInput[];
  /** 다시 나눈 줄의 글·판정 상자(위 → 아래) */
  readonly flow: readonly ParagraphFlowLine[];
  /** 옛 ∪ 새 문단 상자 */
  readonly box: Box4;
  readonly verdict: ParagraphVerdict;
  readonly overlaps: readonly Box4[];
}
export type ParagraphRefused = Extract<ParagraphJudgement, { ok: false }>;
export type ParagraphPlanned = { readonly ok: true; readonly plan: ParagraphPlan | null } | ParagraphRefused; // null = 바뀐 것이 없다

export { lineBoxAt } from "./paragraph-box.ts"; // 계획의 Interfaces 가 이 모듈의 것으로 적은 이름 — 상자 셈은 paragraph-box.ts 로 옮겼다

interface Placed { readonly rows: readonly StampRow[]; readonly erase: readonly number[]; readonly boxes: readonly Box4[] }

/** 다시 나눈 줄 i 의 원점: 원본 줄 i 의 왼쪽 끝·기준선, 원본 줄 수를 넘는 줄은 늘어난 자리(D17) */
function originOf(shape: ParagraphShape, i: number): { readonly x: number; readonly y: number } {
  const g = shape.geoms[i];
  return g === undefined ? grownOrigin(shape, i - shape.geoms.length) : { x: g.left, y: g.y };
}

/** 다시 나눈 줄 i 를 originOf 자리에 놓는다. 글이 같은 원본 줄은 건드리지 않고, 다른 줄은 원본을 지우고 새 줄을 찍는다(D1). 늘어난 줄은 찍기만 한다 */
function placeRows(shape: ParagraphShape, flow: readonly FlowLine[]): Placed {
  const rows: StampRow[] = [], erase: number[] = [], boxes: Box4[] = [];
  const em = shape.base.sizePt;
  for (let i = 0; i < Math.max(flow.length, shape.geoms.length); i++) {
    const g = shape.geoms[i], now = flow[i], at = originOf(shape, i);
    if (now !== undefined) boxes.push(lineBoxAt(at.x, at.y, now.width, em));
    if (g !== undefined && now !== undefined && g.line.text === now.text) continue; // 같은 줄 — 건드리지 않는다
    if (g !== undefined) erase.push(g.line.n);
    if (now !== undefined) rows.push({ x: at.x, y: at.y, line: now });
  }
  return { rows, erase, boxes };
}

/** 꼴 검사의 거절을 문단 판정의 거절 꼴로(줄 번호·막힘은 있을 때만 싣는다) */
function shapeRefused(s: Extract<ShapeResult, { ok: false }>): ParagraphRefused {
  if (s.reason === "blocked") return { ok: false, reason: "blocked", line: s.line!, block: s.block! };
  return { ok: false, reason: s.reason, ...(s.line !== undefined ? { line: s.line } : {}) };
}

/** 지우기 편집들에 도장을 싣는다: 마지막 원본 줄의 편집이 있으면 그것에, 없으면(그 줄이 그대로) 글이 같은 편집을 더해 거기에 */
function withStamp(model: PageModel, edits: readonly EditInput[], last: { readonly n: number; readonly print: string; readonly text: string }, stamp: EditInput["stamp"]): EditInput[] {
  const out = [...edits], k = out.findIndex((e) => e.line === last.n);
  if (k >= 0) out[k] = { ...out[k]!, stamp };
  else out.push({ line: last.n, print: model.lines[last.n]!.print, text: last.text, stamp });
  return out.sort((a, b) => a.line - b.line);
}

export function planParagraph(model: PageModel, input: ParagraphInput, env: PlanEnv): ParagraphPlanned {
  const no = (reason: ParagraphRefused["reason"]): ParagraphRefused => ({ ok: false, reason });
  if (input.text === "") return no("empty"); // D36 — 빈 문단은 쓰지 않는다(줄 지우기는 줄 편집)
  // 요청 꼴 검사가 정리된 글만 들이므로(D36) 여기 걸리는 것은 사실상 길이뿐이다 — MAX_PARAGRAPH_CHARS 를 넘는 글은 정리가 잘라(clipped) 반드시 달라진다
  if (cleanParagraphText(input.text).text !== input.text) return no("too-long");
  const gone = input.lines.find((n) => env.redacted?.has(n) === true);
  if (gone !== undefined) return { ok: false, reason: "blocked", line: gone, block: "redacted" }; // D35
  if (input.prints.length !== input.lines.length) return no("shape");
  // 지문은 꼴 검사보다 먼저 본다(검토 M1): 줄 번호가 밀린 낡은 요청이 꼴 거절이 아니라 "문서가 바뀜"으로 알려지게. 없는 줄은 꼴 검사가 shape 로 거절한다
  if (input.lines.some((n, i) => model.lines[n] !== undefined && model.lines[n]!.print !== input.prints[i])) return no("print-mismatch");
  const s = shapeOf(model, input.lines);
  if (!s.ok) return shapeRefused(s);
  const { shape } = s;
  if (input.text === cleanParagraphText(joinLines(shape.geoms.map((g) => g.line.text))).text) return { ok: true, plan: null };
  const last = shape.geoms[shape.geoms.length - 1]!.line;
  const flowed = flowParagraph(model, shape, input.text, useStep(model.glyph, input.font));
  if (!flowed.ok) return { ok: false, reason: flowed.reason, ...(flowed.char !== undefined ? { char: flowed.char } : {}) };
  const placed = placeRows(shape, flowed.lines);
  const room = roomFor(model, shape, placed, env); // 쪽 끝·같은 기준선·클립 거절과 겹침 알림(D17·D18·D32·D34·D37)
  if (!room.ok) return no(room.reason);
  if (placed.rows.length === 0 && placed.erase.length === 0) return { ok: true, plan: null };
  let edits: EditInput[] = placed.erase.map((n) => ({ line: n, print: model.lines[n]!.print, text: "" }));
  if (placed.rows.length > 0) { // 닻은 찍을 줄이 있을 때만 요구한다 — 지우기뿐인 계획은 도장 자리가 필요 없다(검토 M3)
    const anchor = anchorOf(model, last); // 줄이 블록(ET)을 넘어 이어지면 도장 자리가 없다
    if (anchor === null) return { ok: false, reason: "no-anchor", line: last.n };
    const built = buildStamp(model, shape.base, anchor, placed.rows);
    if (!built.ok) return no(built.reason);
    edits = withStamp(model, edits, last, built.stamp);
  }
  const flow = flowed.lines.map((l, i): ParagraphFlowLine => ({ text: l.text, box: placed.boxes[i]! }));
  const added = flowed.added > 0 && input.font !== undefined ? { added: flowed.added, fontName: input.font.name } : {};
  const verdict: ParagraphVerdict = { lines: flow.length, grown: room.grown, overlap: room.overlaps.length > 0, ...added };
  return { ok: true, plan: { edits, flow, box: unionBox([...shape.geoms.map((g) => g.line.box), ...placed.boxes]), verdict, overlaps: room.overlaps } };
}
