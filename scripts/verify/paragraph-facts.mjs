// verify:paragraphs 자식의 사실 모으기(5단계 D 과제 16 — 계획 D26): 편집 하나를 저장해 엔진과 독립인 읽기(PDF.js 펜 line-pen.mjs · poppler/PDF.js 렌더)로
// 다시 읽고 ①~⑤·⑦ 의 사실을 낸다. 엔진의 답(flow·box)은 **자리**로만 쓴다(⑦ 의 줄 상자, ④·⑤ 의 늘어난 줄 상자, ③ 의 제외 상자). ① 은 입력 글과 견주고,
// ②·④ 의 기준은 원본 줄(lineInfo 상자·원본 펜)이다. 글은 돌려주지 않는다(GC20).
import { createDocState } from "../../src/core/doc-state.ts";
import { putParagraphEdit } from "../../src/core/paragraph-edit-ops.ts";
import { PARAGRAPH_GROW_PITCH_TOL_PT, PARAGRAPH_JUSTIFY_TOL_PT } from "../../src/core/paragraph-limits.ts";
import { penOrigins } from "./line-pen.mjs";
import { checkParagraph, outsideOrigins, overlapCovers, pitchOk, rowEnds, squashText, textMatches, withinWidth } from "./paragraph-checks.mjs";
import { comparePagePixels, inklessBoxes } from "./paragraph-pixels.mjs";

const isInk = (g) => !g.isSpace && g.text.trim() !== "";
/** 기준선 묶기의 허용 차(pt): 이보다 가까운 기준선은 한 줄이다 — 위·아래 첨자처럼 따로 놓인 글은 대개 이보다 멀다 */
const ROW_TOL_PT = 0.5;

/**
 * 펜 글자를 줄로(위 → 아래): y 차례로 훑어 앞 줄의 첫 기준선과 ROW_TOL_PT 안이면 같은 줄. 보이는 글자가 없는 줄은 뺀다. y = 보이는 글자 기준선의 중앙값(정확한 값 —
 * ④ 가 0.1pt 를 보므로 반올림하지 않는다), 양 끝은 rowEnds(매다는 금지 문자 포함). 엔진의 줄 묶기를 쓰지 않는다
 */
export function penRows(glyphs) {
  const rows = [];
  for (const g of [...glyphs].sort((a, b) => b.y - a.y)) {
    const last = rows.at(-1);
    if (last !== undefined && last.top - g.y <= ROW_TOL_PT) last.gs.push(g);
    else rows.push({ top: g.y, gs: [g] });
  }
  return rows.filter((r) => r.gs.some(isInk)).map(({ gs }) => ({
    y: median(gs.filter(isInk).map((g) => g.y)), ...rowEnds(gs), text: [...gs].sort((a, b) => a.x - b.x).map((g) => g.text).join(""), glyphs: gs,
  }));
}

const inBox = (g, box) => g.x >= box[0] - 0.5 && g.x <= box[2] + 0.5 && g.y >= box[1] - 0.5 && g.y <= box[3] + 0.5;
const sameGlyph = (a, b) => a.text === b.text && Math.abs(a.x - b.x) <= 0.01 && Math.abs(a.y - b.y) <= 0.01;

/**
 * 줄 글자(x 차례)에서 글(공백 뺌)이 want 를 차례대로 이루는 글자들 — 이루지 못하면 null. 끼어든 다른 글(다른 글꼴로 따로 찍은 마침표 등)과
 * 줄 상자 끝에 맞붙은 다음 줄 글자는 건너뛴다(want 의 다음 글자와 다르면 문단 줄의 글자가 아니다)
 */
function matchedGlyphs(gs, want) {
  const sorted = [...gs].sort((a, b) => a.x - b.x), out = [];
  let at = 0;
  for (const g of sorted) {
    const t = squashText(g.text);
    if (t === "" || at >= want.length) continue;
    if (want.startsWith(t, at)) { out.push(g); at += t.length; }
  }
  return at === want.length && out.length > 0 ? out : null;
}

/**
 * 원본 문단 줄마다 원본 펜의 그 줄(위 → 아래): 줄 상자 안 펜 줄 가운데 그 줄 글(공백 뺌)을 차례대로 이루는 글자들(matchedGlyphs), 없으면 글자가 가장 많은 펜 줄.
 * 줄 상자 안에 든 첨자·겹친 다른 글·상자 끝에 맞붙은 다음 줄 글은 문단 줄이 아니다(검증이 엔진의 줄 묶기 대신 원본 줄 정보의 상자·글로 가른다)
 */
export function ownRows(before, own) {
  return own.map((l) => {
    const rows = penRows(before.filter((g) => inBox(g, l.box))), want = squashText(l.text);
    for (const r of rows) { const gs = matchedGlyphs(r.glyphs, want); if (gs !== null) return penRows(gs)[0]; }
    return rows.reduce((a, b) => (b.glyphs.length > a.glyphs.length ? b : a), rows[0]);
  }).filter((r) => r !== undefined);
}

/** 저장본의 문단 상자 안 글자에서 원본의 "문단 밖 글자"(상자 안이지만 원본 문단 줄이 아니던 것 — 첨자·겹친 다른 글)를 하나씩 뺀다. ownGlyphs = 원본 문단 줄의 펜 글자 */
export function paragraphGlyphs(before, after, box, ownGlyphs) {
  const mine = new Set(ownGlyphs);
  const foreign = before.filter((g) => inBox(g, box) && !mine.has(g));
  const rest = after.filter((g) => inBox(g, box));
  for (const f of foreign) { const k = rest.findIndex((g) => sameGlyph(g, f)); if (k >= 0) rest.splice(k, 1); }
  return rest;
}

/** 중앙값(짝수 개면 위쪽 — "원래 간격"의 정의를 스펙 8.1 의 고른 간격 판정과 같게 둔다: 원래 간격끼리는 PARAGRAPH_PITCH_TOL_PT 안이라 어느 쪽이든 원래 간격이다) */
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length === 0 ? 0 : s[s.length >> 1]; };

/** ④: 원본 문단 줄의 기준선(원본 펜)으로 간격(중앙값)을 셈하고, 저장본에서 마지막 원본 기준선 아래로 늘어난 줄들의 이웃 간격이 그 ± 0.1pt 인가(늘어난 줄 수도 맞아야 한다) */
function grownPitch(origRows, newRows, grown) {
  const ys = origRows.map((r) => r.y), pitch = median(ys.slice(1).map((y, i) => ys[i] - y)), last = ys.at(-1);
  const below = newRows.filter((r) => r.y < last - pitch / 2).map((r) => r.y);
  return below.length === grown && pitchOk([last, ...below], pitch, PARAGRAPH_GROW_PITCH_TOL_PT);
}

/** ② 매단 금지 문자 때문에만 폭을 넘은 줄 수(text-wrap 규칙 4 — 엔진이 일부러 매단다. 판정은 매단 것을 뺀 끝으로 하고 이 수는 기록만) */
const hangOver = (rows, right) => rows.filter((r) => r.x1 > right + PARAGRAPH_JUSTIFY_TOL_PT && r.hung <= right + PARAGRAPH_JUSTIFY_TOL_PT).length;

/** 편집 하나를 저장해 다시 읽고 판정한다. ctx = { s, bytes, password, name, pageCount }, c = 후보(index·chain·own), base = { lines, prints } */
export async function factsOf(ctx, c, base, text, j) {
  const { s, bytes, password } = ctx;
  const state = putParagraphEdit(createDocState({ id: "a", name: ctx.name, byteLength: bytes.length, pageCount: ctx.pageCount }), `a:${c.index}`, { ...base, text, verdict: j.verdict });
  const built = await s.build(state);
  const [before, after] = [await penOrigins(bytes, c.index, password), await penOrigins(built.bytes, c.index, null)];
  const ownBoxes = c.own.map((l) => l.box);
  const origRows = ownRows(before, c.own);
  const newRows = penRows(paragraphGlyphs(before, after, j.box, origRows.flatMap((r) => r.glyphs)));
  const left = Math.min(...ownBoxes.map((b) => b[0])), right = Math.max(...ownBoxes.map((b) => b[2])); // 폭의 기준은 원본 줄(엔진의 flow 상자가 아니다)
  const grown = j.verdict.grown;
  const grownBoxes = j.flow.slice(j.flow.length - grown).map((f) => f.box);
  const pixels = await comparePagePixels({ before: bytes, after: built.bytes, pageIndex: c.index, password, exclude: j.box });
  const inkless = await inklessBoxes({ bytes: built.bytes, pageIndex: c.index, password: null, boxes: j.flow.map((f) => f.box) });
  // ⑤ 독립 계산: 원본 렌더에서 늘어난 줄 상자 안에 잉크가 있는가(글·그림·칠·주석 겉모양 모두 — 엔진의 훑기 scanPage 와 다른 출처)
  const inkUnder = grown > 0 ? (await inklessBoxes({ bytes, pageIndex: c.index, password, boxes: grownBoxes })) < grownBoxes.length : false;
  const judged = checkParagraph({
    textOk: textMatches(newRows.map((r) => r.text), text), widthOk: withinWidth(newRows.map((r) => ({ x0: r.x0, x1: r.hung })), left, right, PARAGRAPH_JUSTIFY_TOL_PT),
    moved: outsideOrigins(before, after, j.box, 0), pixelsPoppler: pixels.poppler, pixelsPdfjs: pixels.pdfjs, grown,
    pitchOk: grown > 0 ? grownPitch(origRows, newRows, grown) : null,
    overlapOk: grown > 0 ? overlapCovers(j.verdict.overlap, inkUnder) : null,
    boxOnlyOverlap: grown > 0 && j.verdict.overlap && !inkUnder ? 1 : 0,
    inkOk: inkless === 0,
  });
  return { ...judged, counts: { ...judged.counts, inkUnder: inkUnder ? 1 : 0, overlapReported: j.verdict.overlap ? 1 : 0, inkless, lines: j.flow.length, hangOver: hangOver(newRows, right) } };
}
