// 크기 서식이 범위를 차례로 훑는 일(4단계 B 과제 5 확장 — 조정자 판정 라운드 1a): 줄 안 Td·TD 로 나뉜 토막마다 그 토막에서 실행되는 줄 글자와
// TJ 숫자(끼우는 자리 사이의 것만)를 모으고, 마지막 Td·TD 뒤의 원래 펜을 셈한다. 펜은 천분의 일 글자 공간으로 모은다 — line-glyph-state.ts 의
// advance·adjustment 에 1000 을 곱한 꼴(w·Tfs·Th + 1000·(Tc + Tw)·Th, −n·Tfs·Th)이라 0.6·12 같은 곱의 반올림이 끼지 않는다(크기 줄의 기존 N 과 같은 단위).
// 늘어난 양의 셈은 line-format-size.ts 가 한다(이 파일은 원본 값만 읽는다).
import type { Glyph, PageRead } from "./line-glyphs.ts";
import type { FormatSpan, SpanOp } from "./line-format-span.ts";
import { isDelimiter, isWhite, readNumberToken } from "./content-lexer.ts";

/** 범위 안 TJ 숫자 하나: 값과 그것을 실행할 때의 글자 크기·장평 */
export interface SizeNumber { readonly value: number; readonly size: number; readonly hScale: number }
/** 토막 하나(범위 시작 또는 Td·TD 뒤 ~ 다음 Td·TD 앞): 그 안의 줄 글자와 TJ 숫자, 원래 전진(천분의 일 글자 공간 — 글자·Tc·Tw·TJ 숫자) */
export interface SizeSegment { readonly glyphs: Glyph[]; readonly numbers: SizeNumber[]; readonly advance: number }
/** 줄 안 Td·TD 하나: 명령과 원래 tx */
export interface SizeMove { readonly op: SpanOp; readonly tx: number }
/**
 * 훑은 결과: 토막(moves.length + 1 개), 줄 안 Td·TD, 마지막 Td·TD 뒤의 원래 펜(천분의 일 글자 공간, 줄 끝 글자 뒤 — Td·TD 가 없으면 쓰지 않는다),
 * 줄 첫 글자의 원래 펜 lead(글자 공간 — 첫 Td 의 틈을 셀 때 쓴다, 과제 5 수정 2)
 */
export interface SizeWalk { readonly segments: readonly SizeSegment[]; readonly moves: readonly SizeMove[]; readonly pen: number; readonly lead: number }

/** 글자 하나의 원래 전진(천분의 일 글자 공간): (w·Tfs + 1000·(Tc + 공백이면 Tw))·Th */
const milleOf = (g: Glyph, w: number): number => (w * g.state.size + 1000 * (g.state.tc + (g.font.isSpace(g.unit) ? g.state.tw : 0))) * g.state.hScale;

/**
 * 줄 첫 글자 g0 의 원래 펜(글자 공간): 그 찍기 명령 직전 펜(Tm = translate(pen)·Tlm 에서 — 행렬 첫 행의 큰 성분으로 나눈다) + 그 명령 안에서 g0 앞
 * 글자·숫자의 전진. 셈할 수 없으면(폭 모름·Tlm 첫 행 0) null
 */
function leadOf(read: PageRead, g0: Glyph): number | null {
  const s = read.shows[g0.show]!, [a, b] = s.tlm;
  const pen = Math.abs(a) >= Math.abs(b) ? (s.tm[4] - s.tlm[4]) / a : (s.tm[5] - s.tlm[5]) / b;
  let mille = 0;
  for (let k = s.first; k < g0.k; k++) {
    const g = read.glyphs[k]!, w = g.font.width(g.unit);
    if (w === null) return null;
    mille += milleOf(g, w);
  }
  s.pieces.forEach((p, i) => { if (p.kind === "number" && i < g0.piece) mille -= p.value * g0.state.size * g0.state.hScale; });
  const lead = pen + mille / 1000;
  return Number.isFinite(lead) ? lead : null;
}

/** 내용의 수 하나를 글자 해석과 같은 읽기로 읽는다(수가 아니면 null) */
export function readNumber(bytes: Uint8Array, start: number, end: number): number | null {
  const t = readNumberToken({ bytes, pos: start });
  return t === null || t === "bad" || start + t.length !== end ? null : t.value;
}

/** 명령의 i 번째 피연산자를 수로(없거나 수가 아니면 null). 피연산자 수가 n 이 아니면 null */
const operand = (bytes: Uint8Array, op: SpanOp, i: number, n: number): number | null =>
  op.at.length === n ? readNumber(bytes, op.at[i]![0], op.at[i]![1]) : null;

/**
 * 내용의 at 자리 뒤(공백을 건너뛰고) 첫 낱말이 ET 인가 — 줄 끝이 글자 묶음의 끝이면 글자 행렬·펜은 버려진다. 낱말 끝은 PDF 의 정규 글자 규칙
 * (ISO 32000-1 7.2.2 — 공백·구분 글자 `()<>[]{}/%` 또는 내용 끝에서 끝난다)으로 본다: `ET.`·`ETx`·`ET-` 는 ET 가 아니고 `ET(`·`ET/` 는 ET 다
 * (과제 5 재검토 m2 — 쓰는 쪽 sizeParts 와 줄 끝 확인 checkLineEnds 가 이 함수를 함께 쓴다)
 */
export function endsText(bytes: Uint8Array, at: number): boolean {
  let i = at;
  while (i < bytes.length && isWhite(bytes[i]!)) i++;
  const after = bytes[i + 2];
  return bytes[i] === 0x45 && bytes[i + 1] === 0x54 && (after === undefined || isWhite(after) || isDelimiter(after));
}

/**
 * 줄 [span.first, span.last] 의 범위를 훑는다. 크기는 범위 안 Tf 를 따라간다(처음엔 첫 글자의 크기), 장평은 범위 안에서 하나다(Tz 는 막힌다).
 * TJ 숫자는 끼우는 자리 사이의 것만: 첫 글자가 그 명령의 첫 글자가 아니면 그 앞 조각의 숫자는 원래 크기로 실행된다(끝 글자 뒤도 같다).
 * 줄 안 Tf·Td·TD 를 읽지 못하거나 글자 폭을 모르거나 세로 글꼴이면 null
 */
export function walkSpan(bytes: Uint8Array, read: PageRead, span: FormatSpan): SizeWalk | null {
  const glyphs = read.glyphs.slice(span.first, span.last + 1);
  const g0 = glyphs[0]!, g1 = glyphs[glyphs.length - 1]!;
  const byPiece = new Map<string, Glyph[]>();
  for (const g of glyphs) byPiece.set(`${g.show}:${g.piece}`, [...(byPiece.get(`${g.show}:${g.piece}`) ?? []), g]);
  const index = new Map(read.shows.map((s, i) => [s.start, i] as const));
  const segments: { glyphs: Glyph[]; numbers: SizeNumber[]; advance: number }[] = [{ glyphs: [], numbers: [], advance: 0 }], moves: SizeMove[] = [];
  const lead = leadOf(read, g0);
  if (lead === null) return null;
  let size = g0.state.size;
  for (const op of span.ops) {
    if (op.op === "Tf" || op.op === "Td" || op.op === "TD") {
      const v = op.op === "Tf" ? operand(bytes, op, 1, 2) : operand(bytes, op, 0, 2);
      if (v === null || (op.op !== "Tf" && operand(bytes, op, 1, 2) === null)) return null;
      if (op.op === "Tf") size = v;
      else { moves.push({ op, tx: v }); segments.push({ glyphs: [], numbers: [], advance: 0 }); }
      continue;
    }
    const at = op.op === "TJ" || op.op === "Tj" ? index.get(op.start) : undefined;
    const show = at === undefined ? undefined : read.shows[at]!, seg = segments[segments.length - 1]!;
    for (const [i, p] of (show?.pieces ?? []).entries()) {
      if (p.kind === "number") {
        const cutBefore = at === g0.show && g0.k !== show!.first && i < g0.piece;
        const cutAfter = at === g1.show && g1.k !== show!.first + show!.count - 1 && i > g1.piece;
        if (cutBefore || cutAfter) continue;
        seg.numbers.push({ value: p.value, size, hScale: g0.state.hScale });
        seg.advance -= p.value * size * g0.state.hScale;
      } else for (const g of byPiece.get(`${at}:${i}`) ?? []) {
        const w = g.font.width(g.unit);
        if (w === null || g.font.vertical) return null; // 세로 글꼴은 펜이 가로로 가지 않는다 — 보정 식이 맞지 않아 막는다(줄 묶기가 세로 줄을 block 으로 먼저 막아 닿지 않는 그물 — 지우지 않는다)
        seg.glyphs.push(g);
        seg.advance += milleOf(g, w);
      }
    }
  }
  return { segments, moves, pen: segments[segments.length - 1]!.advance, lead };
}
