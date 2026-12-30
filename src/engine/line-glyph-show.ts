// 글자 목록 해석의 찍기 명령(Tj·TJ·'·")(4단계 A 과제 4): 피연산자를 조각으로 풀고(text-show.ts parseShow), 폰트로 코드를 나눠
// 글자마다 원점·전진·믿을 수 없음 표시를 매긴다. 원점은 매번 [pen, rise] · Tlm · CTM 으로 새로 셈한다(line-glyph-state.ts).
// 믿을 수 없음의 우선순위: type3-matrix > 자리를 모름(after-unknown) > 폭 모름(width-unknown).
// 목록에 드는 글자는 모두 폰트와 코드가 확실하다(수정 1): 폰트를 모르거나(Tf 없음·ExtGState 가 정한 폰트) 코드를 나누지 못한(codespace·
// 깨진 폰트 — 그런 폰트는 split 이 늘 null) 문자열은 글자를 내지 않고 skipped 에 세며, 그 뒤의 펜은 모른다.
import type { CodeUnit } from "./line-cmap.ts";
import type { LineFont } from "./line-font.ts";
import { parseShow, type ShowPiece, type ShowString } from "./text-show.ts";
import { advance, adjustment, forward, frameOf, originOf } from "./line-glyph-state.ts";
import { ShowRecord } from "./line-show-record.ts";
import { BAD_TC, BAD_TL, BAD_TW, numbers, starLine, type Cmd } from "./line-glyph-ops.ts";
import { GlyphLimitError, type GlyphReader, type GlyphTrouble, type ShowOp } from "./line-glyphs.ts";
import { MAX_CODE_BYTES } from "./line-limits.ts";

export type ShowKind = ShowOp["op"];
const EXPECTED: Readonly<Record<ShowKind, number>> = { Tj: 1, TJ: 1, "'": 1, "\"": 3 };
export const showKind = (op: string): ShowKind | null => (op in EXPECTED ? (op as ShowKind) : null);

/** 글자에 닿는 "모름" 비트(TL 은 줄 옮김에만 닿는다) */
const GLYPH_BITS = ~BAD_TL;
const LEFT_BRACKET = 0x5b;


/**
 * " 의 Tw·Tc 와 '·" 의 줄 옮김. 피연산자가 모자라면(PDF.js 는 건너뛰거나 앞 명령의 남은 것을 빌린다) false — 글자를 내지 않는다.
 * TL 을 모르면 줄 옮김 뒤 자리를 모르지만 코드는 읽을 수 있으므로 글자는 낸다(검토 m2)
 */
function quoteMove(r: GlyphReader, c: Cmd, kind: ShowKind): boolean {
  if (r.inText) r.move(c); // '·" 는 줄을 옮긴다 — 자리 명령 목록에도 싣는다(shows 에도 있다)
  if (kind === "\"") {
    const v = c.operands.length === 3 ? numbers({ ...c, operands: c.operands.slice(0, 2) }, 2) : null;
    if (v === null) r.gfx.bad |= BAD_TC | BAD_TW;
    else {
      [r.gfx.tw, r.gfx.tc] = v as [number, number];
      r.gfx.bad &= ~(BAD_TC | BAD_TW);
    }
    r.touched();
  }
  const enough = c.operands.length >= EXPECTED[kind];
  if (!enough || !starLine(r)) {
    r.text = r.text; // 글자 위치가 (모르게) 바뀌었다 — q/Q 갈림 기록
    r.lineUnknown = true;
    r.penUnknown = true;
  }
  return enough;
}

/** 글자 하나를 매겨 목록에 더하고 펜을 옮긴다 */
function emitGlyph(r: GlyphReader, font: LineFont, unit: CodeUnit, at: { show: number; piece: number; offset: number }, force: boolean): void {
  const g = r.gfx;
  const trouble: GlyphTrouble | null = font.trouble === "type3-matrix" ? "type3-matrix" : null;
  const w = font.width(unit);
  const [a, b, c, d] = frameOf(r.text, g.ctm);
  const o = originOf(r.text, g.rise, g.ctm);
  const tx = font.vertical || w === null ? 0 : advance(w, g.size, g.tc, g.tw, g.hScale, font.isSpace(unit));
  const det = a * d - b * c;
  const values = [o.x, o.y, tx * a, tx * b, (Math.abs(g.size * g.hScale) * Math.hypot(a, b)) / 1000, Math.abs(g.size) * Math.hypot(c, d)];
  const finite = values.every(Number.isFinite);
  const unsure = force || r.penUnknown || r.lineUnknown || r.lost || (g.bad & GLYPH_BITS) !== 0 || !r.inText || det === 0 || !Number.isFinite(det) || !finite;
  const bad: GlyphTrouble | null = trouble ?? (unsure ? "after-unknown" : w === null ? "width-unknown" : null);
  const [x, y, ax, ay, unitPt, sizePt] = finite ? values : [0, 0, 0, 0, 0, 0]; // 숫자가 아닌 값은 좌표로 새지 않는다
  r.addGlyph({
    unit, text: font.text(unit), font, fontName: r.inForm ? null : g.fontName,
    x: x!, y: y!, ax: ax!, ay: ay!, unitPt: unitPt!, sizePt: sizePt!, state: r.glyphState(font), ...at, bad,
  });
  r.text = forward(r.text, tx);
  if (w === null || font.vertical || trouble !== null || !finite) r.penUnknown = true;
}

/** 문자열 조각 하나의 글자들. 코드를 나누지 못하면 내지 않고 뒤 펜을 모른다(false) */
function emitString(r: GlyphReader, font: LineFont, s: ShowString, show: number, piece: number, force: boolean): boolean {
  // 코드 단위를 통째로 만들기 전에: 남은 글자 몫으로 담을 수 없을 만큼 길면 글자 수가 반드시 상한을 넘는다(재검토 2 R3)
  if (s.data.length > maxCodeBytes(font) * r.glyphRoom()) throw new GlyphLimitError("문자열이 남은 글자 몫보다 김");
  const units = font.split(s.data);
  if (units === null) {
    r.penUnknown = true;
    return false;
  }
  let offset = 0;
  for (const unit of units) {
    emitGlyph(r, font, unit, { show, piece, offset }, force);
    offset += unit.bytes;
  }
  return true;
}

/** 이 폰트의 코드 하나가 가질 수 있는 가장 긴 바이트 수: 단순·Type 3 은 1, Type 0 은 코드 공간 최대(MAX_CODE_BYTES) */
const maxCodeBytes = (font: LineFont): number => (font.kind === "type0" ? MAX_CODE_BYTES : 1);

/** 아무 일도 하지 않는 찍기(빈 문자열뿐 — 숫자 조각 없음): 글자도 펜 이동도 없다 */
const inert = (pieces: readonly ShowPiece[]): boolean => pieces.every((p) => p.kind === "string" && p.data.length === 0);

/** 찍기 피연산자: 문자열 하나(Tj·'·") 또는 배열(TJ). 읽지 못하면 null */
function operandPieces(r: GlyphReader, c: Cmd, kind: ShowKind): { pieces: ShowPiece[]; span: readonly [number, number] } | null {
  const last = c.operands[c.operands.length - 1];
  const span = c.at[c.at.length - 1];
  if (last?.kind !== "other" || span === undefined) return null;
  const pieces = parseShow(r.bytes, span[0], span[1], r.showGuard()); // 푸는 동안 세어 상한에서 끊는다(폼 안 포함)
  const isArray = r.bytes[span[0]] === LEFT_BRACKET;
  if (pieces === null || isArray !== (kind === "TJ") || (!isArray && pieces.length !== 1)) return null;
  return { pieces, span };
}

/** 폰트를 알면 조각마다 글자를 내고, 모르면(Tf 없음·gs 폰트) 내지 않는다. 글자를 내지 못한 문자열이 있었으면 false */
function emitPieces(r: GlyphReader, pieces: readonly ShowPiece[], show: number, force: boolean): boolean {
  const font = r.gfx.gsFont ? null : r.gfx.font;
  let ok = true;
  pieces.forEach((p, i) => {
    if (p.kind === "number") r.text = forward(r.text, adjustment(p.value, r.gfx.size, r.gfx.hScale));
    else if (p.data.length === 0) return;
    else if (font === null) {
      r.penUnknown = true; // 코드 길이도 폰트도 모른다
      ok = false;
    } else if (!emitString(r, font, p, show, i, force)) ok = false;
  });
  return ok;
}

/** 찍기 명령 하나 */
export function runShow(r: GlyphReader, c: Cmd, kind: ShowKind): void {
  const before = { tlm: r.text.tlm, pen: r.text.pen, ctm: r.gfx.ctm };
  const quoteOk = kind === "Tj" || kind === "TJ" || quoteMove(r, c, kind);
  const read = quoteOk ? operandPieces(r, c, kind) : null;
  if (read === null) {
    r.penUnknown = true; // 찍기 피연산자를 읽지 못함 — 무엇이 찍혔는지 모른다
    r.skipped++;
    return;
  }
  // 빈 문자열뿐인 Tj·TJ 는 아무것도 하지 않으므로 싣지 않는다('·" 는 줄을 옮기므로 싣는다)
  if ((kind === "Tj" || kind === "TJ") && inert(read.pieces)) return;
  const force = c.operands.length !== EXPECTED[kind];
  const first = r.glyphs.length;
  const show = r.inForm ? -1 : r.shows.length;
  const op = r.inForm ? null : new ShowRecord({ op: kind, start: c.start, end: c.end, operand: read.span, first, block: r.block, bytes: r.bytes, ...before });
  if (op !== null) r.shows.push(op);
  if (!emitPieces(r, read.pieces, show, force)) r.skipped++;
  if (force) r.penUnknown = true;
  if (op !== null) op.count = r.glyphs.length - first;
}
