// 문단의 새 줄 찍기(5단계 D — 계획 D2·D6): 찍을 줄을 모두 담은 `q BT … ET Q` 덩어리 하나를 문단 마지막 원본 줄이 든 블록의 ET 뒤에 끼운다.
// 수치는 모두 반올림하지 않고 적는다(exact — 개정 1 C1·D33): 1e-4 로 깎으면 장평 94.736847 같은 값이 상태 확인에서 달라지고 긴 줄에서 원점 오차가 쌓인다.
// cm 을 쓰지 않고 줄마다 Tm: 선형 부분은 본뜬 글자의 찍기 명령의 텍스트 행렬, 자리는 바라는 사용자 공간 원점 P 를 그 명령의 CTM 으로 되돌린 것
// (P·CTM⁻¹ − rise·(c, d) — 글자의 y 는 Ts 를 포함한다). ET 자리의 CTM·클립이 그 명령과 다르면 다시 읽기 확인(paragraph-verify.ts)이 거절한다.
import { exact } from "./content-ops.ts";
import type { PageModel } from "./line-apply.ts";
import { isPatternFill, restoreFillOps } from "./line-fill-color.ts";
import type { Glyph, GlyphState } from "./line-glyphs.ts";
import type { Line } from "./line-group.ts";
import { pdfName } from "./line-keep-syntax.ts";
import type { Paint } from "./line-paint.ts";
import type { Patch } from "./line-patch.ts";
import type { FlowLine } from "./paragraph-flow.ts";

export interface StampGlyph { readonly text: string; readonly x: number; readonly y: number }
export interface StampLine { readonly text: string; readonly count: number }
/**
 * at = 원본 글자 색인으로 "이 글자 앞에 놓인다"(ET 의 next), count = 찍는 글자 수(자리 띄우기는 글자가 아니다).
 * state·paint = 본뜬 글자의 글자 상태와 칠 상태 — 다시 읽은 도장 글자가 둘 다 같아야 받는다(paint 는 과제 6 검토 I2 — ET 앞 gs 의 채움 알파)
 */
export interface StampPlan {
  readonly patch: Patch; readonly at: number; readonly count: number; readonly lines: readonly StampLine[]; readonly glyphs: readonly StampGlyph[];
  readonly state: GlyphState; readonly paint: Paint;
}
export interface StampRow { readonly x: number; readonly y: number; readonly line: FlowLine }
type StampResult = { readonly ok: true; readonly stamp: StampPlan } | { readonly ok: false; readonly reason: "unpaintable" | "no-anchor" };

/** 도장 자리: 줄의 마지막 글자가 든 찍기 명령 뒤 첫 ET 의 끝. ET 가 없거나, 그 자리를 가로지르는 줄(블록을 넘어 이어진 줄)이 있으면 null */
export function anchorOf(model: PageModel, last: Line): { readonly offset: number; readonly at: number } | null {
  const show = model.read.shows[model.read.glyphs[last.last]!.show];
  if (show === undefined) return null; // 폼 안 글자(show -1) — 줄 묶기가 먼저 막지만 겹 안전장치
  const et = model.read.moves.find((v) => v.op === "ET" && v.start >= show.end);
  if (et === undefined || model.lines.some((l) => l.first < et.next && l.last >= et.next)) return null;
  return { offset: et.end, at: et.next };
}

const hex = (code: number, bytes: number): string => code.toString(16).padStart(bytes * 2, "0");

/**
 * 장평(Tz) 피연산자: 다시 읽은 값(피연산자 / 100)이 hScale 과 꼭 같은 가장 짧은 십진 표기 — 대개 원본 피연산자 그대로다. hScale × 100 을
 * 그대로 적으면 부동소수 차로 50.00399999999999 처럼 적힌다(다시 읽은 값은 같지만 원본과 다른 글). 깎지는 않는다 — 같은 값을 되돌리는 표기만 고른다.
 * 그런 표기가 없으면 × 100 을 그대로 적는다(다시 읽기 확인이 판정한다)
 */
function tzOperand(hScale: number): string {
  for (let p = 1; p <= 17; p++) {
    const v = Number((hScale * 100).toPrecision(p));
    if (v / 100 === hScale) return exact(v);
  }
  return exact(hScale * 100);
}

/** 줄 하나의 찍기 명령들과 기대 글자: 글꼴이 바뀌면 Tf 를 다시 적고, 찍을 수 없는 공백은 TJ 의 숫자로 띄운다. 이름을 적을 수 없으면 null */
function rowOps(base: Glyph, row: StampRow, glyphs: StampGlyph[]): { readonly ops: string; readonly count: number } | null {
  const size = exact(base.state.size);
  let x = row.x, font = base.fontName!, tj = "", ops = "", count = 0;
  const flush = (): void => { if (tj !== "") ops += ` [${tj}] TJ`; tj = ""; };
  for (const c of row.line.chars) {
    if (c.code === "gap") tj += ` ${exact(-c.adv / base.unitPt)} `;
    else {
      if (c.code.fontName !== font) {
        const name = pdfName(c.code.fontName);
        if (name === null) return null;
        flush();
        font = c.code.fontName;
        ops += ` ${name} ${size} Tf`;
      }
      tj += `<${hex(c.code.unit.code, c.code.unit.bytes)}>`;
      glyphs.push({ text: c.char, x, y: row.y });
      count++;
    }
    x += c.adv;
  }
  flush();
  return { ops: font === base.fontName ? ops : `${ops} ${pdfName(base.fontName!)} ${size} Tf`, count };
}

/** 도장을 만든다: 머리에 본뜬 글자의 상태(Tf 크기·Tc·Tw·Tz·Ts·Tr 0·채움색)를 다시 적고, 줄마다 Tm 과 찍기 명령 */
export function buildStamp(model: PageModel, base: Glyph, anchor: { readonly offset: number; readonly at: number }, rows: readonly StampRow[]): StampResult {
  const s = base.state, fill = restoreFillOps(s.fill);
  // D6: 채움이 아닌 렌더 모드·되적을 수 없는 채움·무늬 채움(restoreFillOps 는 무늬도 되적으므로 서식 단계와 같은 isPatternFill 로 막는다 — 검토 I1).
  // 상태 수가 유한하지 않으면 적을 수 없다(exact 가 던진다 — 거절 까닭으로 돌린다)
  if (s.mode !== 0 || fill === null || isPatternFill(s.fill, (n) => model.deps.res.colorSpaceKind(n))) return { ok: false, reason: "unpaintable" };
  if (![s.size, s.tc, s.tw, s.hScale, s.rise].every(Number.isFinite)) return { ok: false, reason: "unpaintable" };
  // 칠 상태를 모르면(읽지 못한 gs — fillAlpha null) 도장 글자의 알파가 원래와 같은지 확인으로 증명할 수 없다(재검토 N1)
  if (base.paint.unknown) return { ok: false, reason: "unpaintable" };
  const show = model.read.shows[base.show];
  const name = base.fontName === null ? null : pdfName(base.fontName);
  if (show === undefined || name === null) return { ok: false, reason: "no-anchor" };
  const [a, b, c, d] = show.tm, [ca, cb, cc, cd, ce, cf] = show.ctm;
  const det = ca * cd - cb * cc;
  if (!(Math.abs(det) > 1e-12) || ![a, b, c, d, base.unitPt].every(Number.isFinite)) return { ok: false, reason: "no-anchor" };
  const glyphs: StampGlyph[] = [], lines: StampLine[] = [];
  let body = `q BT ${name} ${exact(s.size)} Tf ${exact(s.tc)} Tc ${exact(s.tw)} Tw ${tzOperand(s.hScale)} Tz ${exact(s.rise)} Ts 0 Tr ${fill}`;
  for (const row of rows) {
    const px = row.x - ce, py = row.y - cf;
    const e = (px * cd - py * cc) / det - s.rise * c, f = (py * ca - px * cb) / det - s.rise * d;
    if (!Number.isFinite(e) || !Number.isFinite(f) || !row.line.chars.every((ch) => Number.isFinite(ch.adv))) return { ok: false, reason: "no-anchor" };
    const r = rowOps(base, row, glyphs);
    if (r === null) return { ok: false, reason: "no-anchor" };
    body += ` ${[a, b, c, d, e, f].map(exact).join(" ")} Tm${r.ops}`;
    lines.push({ text: row.line.text, count: r.count });
  }
  // 내용 바이트는 한 바이트 글자(latin1)로 적는다 — 이름은 pdfName 이 #xx 로, 채움 피연산자는 원본 바이트를 latin1 로 읽은 그대로다
  const text = ` ${body} ET Q`;
  if (/[^\x00-\xff]/.test(text)) return { ok: false, reason: "no-anchor" }; // 겹 안전장치: 입력은 ASCII 이거나 latin1 이라 닿지 않는다
  const patch: Patch = { start: anchor.offset, end: anchor.offset, bytes: Uint8Array.from(text, (ch) => ch.charCodeAt(0)) };
  return { ok: true, stamp: { patch, at: anchor.at, count: glyphs.length, lines, glyphs, state: s, paint: base.paint } };
}
