// 5단계 B3 과제 17 r1 코퍼스(스펙 9.1 B3 ①): 독립 추출 — 적용 전 원본을 poppler `pdftotext -bbox-layout` 로 읽어, 열린(막히지 않은) 영역 안 낱말(상자 가운데가
// 영역 안)과 같은 정규화(foldRemnant — 계획 D4)로 같은 낱말이 영역 밖에 있는 쪽을 찾고, 그 쪽이 엔진의 쪽 글 남은 곳(remnants.text)에 있어야 한다.
// 낱말 경계는 두 도구가 다를 수 있다(엔진은 뺀 글자의 공백·틈으로 나눈다). 그래서 엔진 말 가운데 그 낱말의 부분 글인 것이 하나라도 있을 때만 대상으로 센다 —
// 그 쪽의 영역 밖 낱말이 엔진 말을 품으므로 엔진이 찾아야 한다. 그런 엔진 말이 없는 낱말은 boundary 로 센다(기록). 말은 자식 밖으로 내지 않는다(GC29).
import { foldRemnant } from "../../src/core/remnant-text.ts";
import { poppler } from "./edit-checks.mjs";
import { popplerGeometry, screenRect } from "./redact-paint.mjs";
import { verdict } from "./image-criteria.mjs";
import { judgeR1 } from "./redact-b3-checks.mjs";

const ENTITY = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'" };
const unescape = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (m, e) => (e[0] === "#" ? String.fromCodePoint(Number(e[1] === "x" || e[1] === "X" ? `0${e.slice(1)}` : e.slice(1))) : ENTITY[e] ?? m));
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const HAS_WORD = /[\p{L}\p{N}]/u;
const fold = (t) => foldRemnant(t).text;
const termy = (f) => [...graphemes.segment(f)].length >= 2 && HAS_WORD.test(f);

/** 문서 전체의 낱말(쪽마다 [{ text, box(화면 72dpi — -cropbox) }]). 읽지 못하면 null */
export function docWords(path, password) {
  const r = poppler("pdftotext", [...(password ? ["-upw", password] : []), "-cropbox", "-bbox-layout", path, "-"]);
  if (!r.ok) return null;
  const num = "([-+0-9.eE]+)";
  const re = new RegExp(`<word xMin="${num}" yMin="${num}" xMax="${num}" yMax="${num}">([^<]*)</word>`, "gu");
  return r.stdout.split(/<page /u).slice(1).map((page) => [...page.matchAll(re)].map((m) => ({ text: unescape(m[5]), box: [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])] })));
}

const centerIn = (w, b) => { const x = (w.box[0] + w.box[2]) / 2, y = (w.box[1] + w.box[3]) / 2; return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; };
/** 영역 안 낱말(접은 글)에 엔진 말이 겹치는가: 말이 낱말의 부분 글이거나 낱말이 말의 부분 글(엔진 낱말이 더 큼 — 두 도구의 낱말 경계 차이) */
export const wordHasTerm = (f, terms) => terms.some((t) => f.includes(t) || t.includes(f));
/**
 * M2: 말이 겹치지 않는 영역 안 낱말이 있는데 상한(termsDropped)으로도, 대응표 없는 뺀 글자(unmapped — 글을 몰라 말을 못 만든다, GC17 셈)로도
 * 설명되지 않으면 INVALID. unmapped 면제는 noTerm ≤ unmapped 일 때만(고침 2 N4 — 대응표 있는 낱말의 말 만들기 결함이 함께 덮이지 않게)
 */
export const termsGapInvalid = ({ noTerm, termsDropped, unmapped }) => noTerm > 0 && termsDropped === 0 && noTerm > unmapped;

/** 낱말 상자 가운데 영역과 겹친 넓이의 몫 */
const overlapShare = (w, b) => {
  const ix = Math.max(0, Math.min(w.box[2], b[2]) - Math.max(w.box[0], b[0])), iy = Math.max(0, Math.min(w.box[3], b[3]) - Math.max(w.box[1], b[1]));
  const area = (w.box[2] - w.box[0]) * (w.box[3] - w.box[1]);
  return area > 0 ? (ix * iy) / area : 0;
};
const wholeIn = (w, b) => w.box[0] >= b[0] && w.box[1] >= b[1] && w.box[2] <= b[2] && w.box[3] <= b[3];
/** 영역에 걸친 낱말로 볼 겹침 몫(고침 1 M1 — poppler 낱말 상자는 줄 높이 전체라 조금 닿은 위아래 줄 낱말까지 빼지 않게) */
const STRADDLE_SHARE = 0.25;

/** 고른 쪽들의 영역 안 낱말(가운데가 안 — 접은 글과 자리 at)·가운데는 밖이고 겹침 몫이 STRADDLE_SHARE 를 넘는 낱말 자리(straddle)·통째로 안인데 엔진 말이 그 부분 글이 아닌 낱말 수(M2) */
function insideWords(pages, placed, info, terms) {
  const inside = new Set(), at = new Set(), straddle = new Set();
  let noTerm = 0;
  for (const p of placed) {
    const screens = p.areas.filter((a) => a.open).map((a) => screenRect(popplerGeometry(info.pages[p.index]), 1, a.rect));
    (pages[p.index] ?? []).forEach((w, j) => {
      const f = fold(w.text);
      if (screens.some((b) => centerIn(w, b))) { if (termy(f)) inside.add(f); at.add(`${p.index}:${j}`); }
      else if (screens.some((b) => overlapShare(w, b) > STRADDLE_SHARE)) straddle.add(`${p.index}:${j}`);
      if (termy(f) && screens.some((b) => wholeIn(w, b)) && !wordHasTerm(f, terms)) noTerm++;
    });
  }
  return { inside, at, straddle, noTerm };
}

/**
 * r1 코퍼스 판정. placed = 고른 쪽들(영역에 open — markOpen), info = 엔진 열기 결과(쪽 상자·회전), order = 쪽 PageId 차례, rem = 계획의 남은 곳 보고,
 * glyphsOf = 검증기가 원본을 읽은 글자 책(redact-checks.mjs glyphBook — 읽지 못한 쪽은 null). pdftotext 실패는 INVALID(requirePoppler 뒤라 이상 — 고침 1 I6).
 * 대상 쪽이 없으면 SKIP(그 문서에는 영역 밖 같은 낱말이 없다). 빠진 쪽은 검증기도 읽지 못한 쪽만 면제한다(고침 1 I8)
 */
export async function corpusR1({ path, password, placed, info, order, rem, glyphsOf }) {
  const pages = docWords(path, password);
  if (pages === null) return verdict("INVALID", "pdftotext 로 원본을 읽지 못함", { judged: 0 });
  const terms = rem.termList.filter(termy);
  const { inside, at, straddle, noTerm } = insideWords(pages, placed, info, terms);
  const covered = new Map([...inside].map((w) => [w, terms.some((t) => w.includes(t))]));
  const expected = new Set();
  let boundary = 0, straddled = 0;
  pages.forEach((words, i) => words.forEach((w, j) => {
    const f = fold(w.text);
    if (!covered.has(f)) return;
    if (at.has(`${i}:${j}`)) return;
    if (straddle.has(`${i}:${j}`)) return void straddled++;
    if (covered.get(f)) expected.add(i);
    else boundary++;
  }));
  const extra = { boundary, straddled, noTerm, insideWords: inside.size, pagesRead: pages.length };
  if (termsGapInvalid({ noTerm, termsDropped: rem.termsDropped, unmapped: rem.unmapped })) return verdict("INVALID", `영역 안 낱말 ${noTerm}개에 겹치는 엔진 말이 없음(말 만들기 확인 필요)`, { judged: 0, ...extra });
  if (expected.size === 0) return verdict("SKIP", "영역 밖 같은 낱말이 있는 쪽 없음", { judged: 0, ...extra });
  const flagged = new Set(rem.text.map((p) => p.page));
  const missing = [...expected].filter((i) => !flagged.has(order[i]));
  const unread = [];
  for (const i of missing) if ((await glyphsOf(i)) === null) unread.push(i);
  const v = judgeR1({ expected: expected.size, missing: missing.filter((i) => !unread.includes(i)).map((i) => `p${i + 1}`), explained: unread.map((i) => `p${i + 1}`) });
  return { ...v, ...extra };
}
