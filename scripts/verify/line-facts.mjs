// 4단계 A 검증(과제 15): 편집을 고르고(line-picks.mjs) 다시 놓기를 강제해 재는(line-measure.mjs 기준 7①) 데 쓰는 엔진 쪽 사실.
// 판정(통과·실패)에는 쓰지 않는다 — 원점 판정은 따로 짠 PDF.js 펜 원점(line-pen.mjs)으로 한다. 엔진 세션과 따로 같은 원본을 한 번 더 연다
// (세션의 선반은 밖에서 보이지 않는다): openDocument → LineShelf(같은 CMap 로더) → 찍힌 글자 집합·쪽 모형.
import { openDocument } from "../../src/engine/open.ts";
import { LineShelf } from "../../src/engine/line-shelf.ts";
import { nodeCMapLoader } from "./object-session.mjs";

const UNPRINTED_PER_FONT = 40;
const ASCII = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i));

/** 코드 → 그 코드의 바이트(큰 끝부터) */
export const codeBytes = (unit) => Uint8Array.from({ length: unit.bytes }, (_, i) => (unit.code >> (8 * (unit.bytes - 1 - i))) & 0xff);

/** 찍힌 글자표: 폰트 id → 글자 → 폭(같은 글자가 다른 폭으로 찍혔으면 그 글자는 뺀다) */
function printedTable(set) {
  const printed = new Map();
  const fonts = new Map();
  for (const [font, units] of set.entries()) {
    fonts.set(font.id, font);
    const chars = new Map();
    const bad = new Set();
    for (const u of units) {
      const t = font.text(u), w = font.width(u);
      if (t === null || [...t].length !== 1 || w === null) continue;
      if (chars.has(t) && chars.get(t) !== w) bad.add(t);
      chars.set(t, w);
    }
    for (const t of bad) chars.delete(t);
    printed.set(font.id, chars);
  }
  return { printed, fonts };
}

/** 찍힌 적 없는 글자표: 폰트마다 (ASCII + 문서에서 찍힌 글자) 가운데 그 폰트의 대응표·인코딩에 코드가 있고 폭이 있으나 찍힌 적 없는 것 */
function unprintedTable(set, fonts, printed) {
  const pool = [...new Set([...ASCII, ...[...printed.values()].flatMap((m) => [...m.keys()])])].sort().slice(0, 3000);
  const out = new Map();
  for (const [id, font] of fonts) {
    const chars = new Map();
    for (const ch of pool) {
      if (chars.size >= UNPRINTED_PER_FONT) break;
      if (printed.get(id)?.has(ch)) continue;
      const codes = font.codesFor(ch);
      if (codes.length === 0 || codes.some((u) => set.holds(font, u))) continue;
      const w = font.width(codes[0]);
      if (w !== null) chars.set(ch, w);
    }
    if (chars.size > 0) out.set(id, chars);
  }
  return out;
}

/** 줄의 단위(고르기용): 글자는 k·글·폰트 id·폭·내장 여부·원점·전진·1 단위 길이 */
function unitsOf(model, line) {
  return line.units.map((u) => {
    if (u.kind === "gap") return { kind: "gap", width: u.width };
    const g = model.read.glyphs[u.k];
    return { kind: "glyph", k: u.k, text: u.text, font: g.font.id, fontName: g.fontName, fontKind: g.font.kind, width: g.font.width(g.unit), embedded: g.font.embedded, tc: g.state.tc, size: g.state.size, x: g.x, y: g.y, ax: g.ax, ay: g.ay, unitPt: g.unitPt, sizePt: g.sizePt, code: codeBytes(g.unit), show: g.show, piece: g.piece, offset: g.offset };
  });
}

/** 원본 하나의 사실: { lines(LineShelf 의 원본), set, printed, unprinted, fonts, page(i) → 모형, unitsOf } */
export async function openFacts(bytes, password) {
  const doc = await openDocument(bytes.slice(), password ?? undefined);
  const shelf = new LineShelf(nodeCMapLoader);
  const lines = await shelf.of("facts", doc);
  const t0 = performance.now();
  await lines.builder.finish();
  const setMs = performance.now() - t0;
  const set = lines.builder.set;
  const { printed, fonts } = printedTable(set);
  return {
    lines, set, printed, fonts, setMs, truncated: lines.builder.truncated,
    unprinted: unprintedTable(set, fonts, printed),
    model: async (i) => (await lines.page(i)).model,
    unitsOf,
  };
}
