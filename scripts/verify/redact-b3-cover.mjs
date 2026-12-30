// 5단계 B3 과제 17 r4(스펙 9.1 ④): 찾기 창 [찾은 곳 가리기 표시]·[그곳도 가리기 표시] 영역이 일치 글자들의 판정 상자를 다 품는지 따로 본다.
// 글자는 엔진 readGlyphs 를 다시 읽은 것(redact-checks.mjs glyphBook — 판정 상자는 judgeOf, 가리기와 같은 상자)이고, 일치는 엔진 찾기와 따로 셈한다:
// 찍힌 차례(k)가 이어지고 같은 글자 묶음·같은 기준선이며 틈이 FIND_SPACE_EM 이하인 글자만 한 조각으로 잇는다(엔진 건초 더미는 줄·공백을 건너 잇므로
// 이 조각 안의 일치는 엔진도 반드시 찾는다 — 덜 찾을 수는 있어도 엔진이 찾지 않을 일치를 기대하지 않는다). 폼 안 글자는 잇지 않는다.
// 고침 1: 일치를 엔진과 같은 합친 구간으로 묶어 센다(I2). 남은 곳 접기는 엔진 건초 더미처럼 공백·줄을 건너 잇는다(remnantRuns — 위 조각 규칙은
// 찾기 창 접기에만). 쪽 덮음 셈은 redact-b3-cover-rows.mjs.
import { foldText } from "../../src/core/find-text.ts";
import { foldRemnant, REMNANT_HYPHEN } from "../../src/core/remnant-text.ts";
import { FIND_SPACE_EM } from "../../src/core/redact-limits.ts";

/** 찾기 창의 접기(질의를 foldText 로 접어 넘긴다)와 남은 곳의 접기(엔진 말 목록은 foldRemnant 로 접은 것) */
export const FIND_FOLD = (t) => foldText(t);
export const REMNANT_FOLD = (t) => foldRemnant(t).text;

const real = (g) => g.text !== null && g.text.trim() !== "" && !g.inForm && g.judge !== null;

/** prev 다음에 g 를 같은 조각으로 이을 수 있는가(전진 방향의 틈이 FIND_SPACE_EM 이하, 가로지름이 글자 크기의 0.2 이하) */
function joins(prev, g) {
  if (g.k !== prev.k + 1 || g.block !== prev.block) return false;
  const len = Math.hypot(prev.ax, prev.ay) || 1, ux = prev.ax / len, uy = prev.ay / len, size = Math.abs(prev.sizePt) || 1;
  const dx = g.x - (prev.x + prev.ax), dy = g.y - (prev.y + prev.ay);
  return Math.abs(dx * ux + dy * uy) <= FIND_SPACE_EM * size && Math.abs(-dx * uy + dy * ux) <= 0.2 * size;
}

/** 글자들(glyphBook 꼴) → 조각들(글자 배열) */
export function glyphRuns(glyphs) {
  const runs = [];
  let cur = [];
  for (const g of [...glyphs].sort((a, b) => a.k - b.k)) {
    if (!real(g)) { if (cur.length) runs.push(cur); cur = []; continue; }
    if (cur.length && !joins(cur.at(-1), g)) { runs.push(cur); cur = []; }
    cur.push(g);
  }
  if (cur.length) runs.push(cur);
  return runs;
}

/** g 다음 글자(찍힌 차례)가 새 줄인가: 기준선이 글자 크기의 절반 넘게 바뀌고 앞으로 가지 않았다 */
const newLine = (g, next) => next !== undefined && Math.abs(next.y - g.y) > 0.5 * (Math.abs(g.sizePt) || 1) && next.x <= g.x;

/**
 * 남은 곳 접기의 조각(엔진 건초 더미 remnant-hay.ts 의 규칙을 따로 셈 — 고침 1 실행): 찍힌 차례가 이어지는 동안 공백류(접으면 빈 글)는 건너고 줄도 건너
 * 잇는다. 줄 끝 하이픈(다음 글자가 새 줄)은 뺀다. 글 없는 글자·폼 안 글자·판정 없는 글자·차례가 끊긴 곳에서 끊는다(엔진보다 덜 찾을 수는 있다)
 */
function remnantRuns(glyphs, fold) {
  const runs = [], sorted = [...glyphs].sort((a, b) => a.k - b.k);
  let cur = [], lastK = null;
  const cut = () => { if (cur.length) runs.push(cur); cur = []; };
  sorted.forEach((g, i) => {
    if (lastK !== null && g.k !== lastK + 1) cut();
    lastK = g.k;
    if (g.text === null || g.inForm || g.judge === null) return cut();
    if (fold(g.text) === "") return;
    if (g.text.length === 1 && REMNANT_HYPHEN.test(g.text) && newLine(g, sorted.slice(i + 1).find((x) => x.text === null || fold(x.text) !== ""))) return;
    cur.push(g);
  });
  cut();
  return runs;
}

/** 조각 하나의 접은 글과 글자 자리(owner[i] = i 번째 UTF-16 단위의 글자) */
function folded(run, fold) {
  let s = "";
  const owner = [];
  for (const g of run) {
    const f = fold(g.text);
    s += f;
    for (let i = 0; i < f.length; i++) owner.push(g);
  }
  return { s, owner };
}

/**
 * 조각마다 말들(이미 접은 글)의 일치를 엔진처럼 합친 구간(겹치거나 닿으면 하나 — remnant-match.ts mergeSpans 와 같은 규칙을 따로 셈. 고침 1 I2)마다의
 * 글자 배열. fold 는 글자 하나의 글을 접는 함수
 */
export function matchSpans(runs, terms, fold) {
  const out = [];
  for (const run of runs) {
    const { s, owner } = folded(run, fold);
    const hits = [];
    for (const t of terms) for (let at = s.indexOf(t); t.length > 0 && at >= 0; at = s.indexOf(t, at + 1)) hits.push([at, at + t.length]);
    hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged = [];
    for (const [a, b] of hits) {
      const last = merged.at(-1);
      if (last !== undefined && a <= last[1]) last[1] = Math.max(last[1], b);
      else merged.push([a, b]);
    }
    for (const [a, b] of merged) out.push([...new Set(owner.slice(a, b))]);
  }
  return out;
}

/**
 * 쪽 하나의 합친 구간: 조각(남은 곳 접기는 remnantRuns, 찾기 창 접기는 glyphRuns)마다의 구간(matchSpans)을 찍힌 차례로 늘어놓고, 두 구간 사이 글자가 모두 접으면 빈 글(공백류)이면 하나로 합친다 —
 * 엔진 남은 곳 건초 더미(remnant-hay.ts)는 공백을 버리고 쪽 글을 이으므로 그런 두 일치는 엔진에서 닿아 한 곳이다(고침 1 실행). 공백을 남기는 접기(찾기 창)는 합치지 않는다
 */
export function pageSpans(glyphs, terms, fold) {
  const runs = fold(" ") === "" ? remnantRuns(glyphs, fold) : glyphRuns(glyphs);
  const spans = matchSpans(runs, terms, fold).map((sp) => ({ sp, lo: Math.min(...sp.map((g) => g.k)), hi: Math.max(...sp.map((g) => g.k)) })).sort((a, b) => a.lo - b.lo);
  const byK = new Map(glyphs.map((g) => [g.k, g]));
  const blank = (k) => { const g = byK.get(k); return g !== undefined && g.text !== null && !g.inForm && fold(g.text) === ""; };
  const out = [];
  for (const s of spans) {
    const last = out.at(-1);
    let gap = last !== undefined && s.lo > last.hi;
    for (let k = (last?.hi ?? 0) + 1; gap && k < s.lo; k++) gap = blank(k);
    if (gap) { last.sp = [...last.sp, ...s.sp]; last.hi = s.hi; } else out.push({ ...s });
  }
  return out.map((s) => s.sp);
}
