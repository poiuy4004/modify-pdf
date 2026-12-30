// 4단계 A 검증(과제 15)의 재는 기준: 7①(같은 글자 다시 치기를 다시 놓기 길로 강제 — 기록), 7②(폭이 다른 글자로 바꿀 때 바꾼 글자 원점 유지와
// 뒤 글자의 민 양 − 구간 길이 차 ≤ 0.1pt — 통과 기준, PDF.js 펜에서만 잰다), 12(줄 묶기 — 기록). 7① 만 엔진 모듈(relayoutLine·commitPlans)을 직접 부른다: 같은 글자 다시 치기는 제품 길에서는
// "바뀐 것 없음"이 되어 다시 놓기를 탈 수 없다(과제 요약의 예외). 그 어긋남은 엔진이 결과 바이트를 다시 읽은 원점으로 잰다(기록 항목).
import { commitPlans, relayoutLine } from "../../src/engine/line-apply.ts";
import { encodedKey } from "../../src/engine/line-plan.ts";

export const SHIFT_LIMITS = [0.1, 0.13, 0.25, 0.5];
export const PUSH_TOL_PT = 0.1;
const WIDE_GAP_EM = 0.75;
const MATCH_PT = 0.01;

/** 7①: 쪽 모형 model 의 줄 line 에서 단위 at 의 글자를 같은 글자로 다시 놓게 강제한다. { ok, reason?, shift(편집 줄 글자들의 최대 원점 차 pt) } */
export function forceRelayout(model, line, at) {
  const unit = line.units[at];
  const g = model.read.glyphs[unit.k];
  const width = g.font.width(g.unit);
  if (width === null || g.fontName === null) return { ok: false, reason: "no-width-or-name" };
  const encoded = new Map([[encodedKey(0, 0), { font: g.font, fontName: g.fontName, unit: g.unit, width }]]);
  const r = relayoutLine(model, line, [{ at, del: 1, ins: [unit.text] }], encoded);
  if (!r.ok) return { ok: false, reason: r.reason };
  if (r.plan === null) return { ok: false, reason: "no-plan" };
  const c = commitPlans(model, [r.plan]);
  if (!c.ok) return { ok: false, reason: c.reason };
  let shift = 0;
  for (let k = line.first; k <= line.last; k++) {
    const a = model.read.glyphs[k], b = c.after.glyphs[k];
    if (b === undefined) return { ok: false, reason: "glyph-count" };
    shift = Math.max(shift, Math.hypot(b.x - a.x, b.y - a.y));
  }
  return { ok: true, shift, tags: r.plan.tags };
}

/** 7① 기록: 어긋남이 문턱마다 넘은 비율 */
export function measureRelayout(results) {
  const done = results.filter((r) => r.ok);
  const over = Object.fromEntries(SHIFT_LIMITS.map((t) => [t, done.filter((r) => r.shift > t).length]));
  const refused = {};
  for (const r of results.filter((x) => !x.ok)) refused[r.reason] = (refused[r.reason] ?? 0) + 1;
  return { count: results.length, done: done.length, over, refused, max: Math.max(0, ...done.map((r) => r.shift)) };
}

/**
 * 원점 (x, y) 에 가장 가까운 펜 글자의 색인(MATCH_PT 안, 없으면 -1). 엔진이 읽은 원점으로 펜 글자를 찾는 데만 쓴다(어느 글자가 편집됐는가 —
 * 판정 값은 펜에서만 읽는다). 같은 자리에 글자가 겹치면(가짜 굵게 등) 같은 글의 것, 그다음 앞쪽을 고른다 — 틀리면 실패 쪽으로만 틀린다
 */
export function penIndex(pen, x, y, text) {
  let best = -1, dist = MATCH_PT;
  for (let i = 0; i < pen.length; i++) {
    const d = Math.max(Math.abs(pen[i].x - x), Math.abs(pen[i].y - y));
    if (d < dist || (d === dist && pen[i].text === text)) { best = i; dist = d; }
  }
  return best;
}

const SPACE = /^\s$/u;
/** 가상의 공백 문턱(스펙 D8: 0.2em) — 엔진의 줄 묶기와 같은 값을 스펙에서 옮긴다(엔진 모듈은 부르지 않는다) */
export const VIRTUAL_SPACE_EM = 0.2;

/**
 * 7②(통과 기준, 조정자 판정 — 엔진과 독립): 펜 원점만으로 잰다. seg = { first(원본 펜 색인), oldCount, newCount, prev(앞 글자의 원본 색인 또는 -1),
 * follow(같은 줄 뒤 글자의 원본 색인들), newChars(새 글자들) }. 결과 펜에서 새 글자는 first 부터, 뒤 글자는 newCount − oldCount 만큼 옮긴 색인.
 * (a) 바꾼 글자 자신: |첫 새 원점 − 첫 옛 원점| ≤ 0.1pt
 * (b) 뒤 글자마다 |민 양 − (새 구간 길이 − 옛 구간 길이)| ≤ 0.1pt. 구간 길이 = 첫 글자 원점 ~ 마지막 글자 끝(펜 전진: 폭·크기·장평 + Tc, 공백 + Tw)
 * 뒤 글자가 없으면 NONE. 가상 공백 예외(exception): 옛 줄의 앞·뒤 경계 틈이 문턱 이상(양쪽이 공백 글자가 아님)이거나 공백 글자 ↔ 글자 바꾸기 —
 * 엔진이 그 틈을 간격 규칙으로 놓는다(과제 8 보강 3·5). 결과: { status, exception, why, own, expected, worst, checked }
 */
export function measurePush(before, after, seg) {
  const { first, oldCount = 1, newCount = 1, prev = -1, follow, newChars } = seg;
  const last = first + oldCount - 1, newLast = first + newCount - 1, delta = newCount - oldCount;
  const o = before[first], n = after[first];
  if (o === undefined || n === undefined || after[newLast] === undefined) return { status: "NONE", exception: false, why: "펜 글자 없음", checked: 0 };
  const len = Math.hypot(o.ex - o.x, o.ey - o.y);
  const dir = len > 1e-9 ? [(o.ex - o.x) / len, (o.ey - o.y) / len] : [1, 0];
  const along = (dx, dy) => dx * dir[0] + dy * dir[1];
  const own = along(n.x - o.x, n.y - o.y);
  const expected = along(after[newLast].ex - n.x, after[newLast].ey - n.y) - along(before[last].ex - o.x, before[last].ey - o.y);
  // 가상 공백 예외 — 옛 줄에서 잰 경계 틈
  const oldChars = before.slice(first, last + 1).map((g) => g.text);
  const spaceSwap = [...oldChars, ...newChars].some((t) => SPACE.test(t)) || before.slice(first, last + 1).some((g) => g.isSpace);
  const wide = (left, right, leftChar, rightChar) => {
    if (left === undefined || right === undefined || SPACE.test(leftChar) || SPACE.test(rightChar) || left.isSpace || right.isSpace) return false;
    return along(right.x - left.ex, right.y - left.ey) >= VIRTUAL_SPACE_EM * left.em - 1e-6;
  };
  const lead = prev >= 0 && wide(before[prev], o, before[prev].text, newChars[0] ?? "");
  const trail = follow.length > 0 && wide(before[last], before[follow[0]], newChars.at(-1) ?? "", before[follow[0]].text);
  const exception = spaceSwap || lead || trail;
  const why = exception ? [spaceSwap && "공백 글자 바꾸기", lead && "앞 경계 틈 ≥ 문턱", trail && "뒤 경계 틈 ≥ 문턱"].filter(Boolean).join(", ") : null;
  let worst = 0, checked = 0;
  for (const f of follow) {
    const a = before[f], b = after[f + delta];
    if (a === undefined || b === undefined) return { status: "FAIL", exception, why: `${why ?? ""} 뒤 글자 짝 없음`.trim(), own, expected, worst: Infinity, checked };
    worst = Math.max(worst, Math.abs(along(b.x - a.x, b.y - a.y) - expected));
    checked++;
  }
  if (checked === 0) return { status: "NONE", exception, why: why ?? "뒤 글자 없음", own, expected, worst: 0, checked };
  const pass = Math.abs(own) <= PUSH_TOL_PT && worst <= PUSH_TOL_PT;
  return { status: pass ? "PASS" : "FAIL", exception, why, own, expected, worst, checked };
}

/**
 * 12(기록): 쪽 모형의 줄들 — 가상의 공백 가운데 0.75em 이상인 틈을 가진 줄(칸을 넘어 묶였을 후보), 같은 기준선에서 1.5~3em 틈으로 갈린 이웃 줄
 * (양쪽 맞춤이 갈렸을 후보 — 조정자 측정 5), 가상의 공백·실제 공백 대 pdftotext 낱말 나눔(공백을 하나로 접은 글에 줄 글이 그대로 있는가 — D8)
 */
export function measureGrouping(model, pageText, units) {
  const lines = model.lines;
  const wide = [];
  let splits = 0, spaced = 0, agree = 0, spaceOnly = 0;
  const flat = pageText.replace(/\s+/gu, " "), bare = pageText.replace(/\s+/gu, "");
  for (const l of lines) {
    const us = units(l);
    const glyphs = us.filter((u) => u.kind === "glyph");
    const em = glyphs[0]?.sizePt || 1;
    if (us.some((u) => u.kind === "gap" && u.width >= WIDE_GAP_EM * em)) wide.push({ line: l.n, text: l.text });
    if (/\s/u.test(l.text.trim())) {
      spaced++;
      const t = l.text.replace(/\s+/gu, " ").trim();
      if (flat.includes(t)) agree++;
      else if (bare.includes(t.replace(/\s+/gu, ""))) spaceOnly++;
    }
  }
  for (let i = 1; i < lines.length; i++) {
    const a = units(lines[i - 1]).filter((u) => u.kind === "glyph").at(-1), b = units(lines[i]).filter((u) => u.kind === "glyph")[0];
    if (!a || !b || Math.abs(a.y - b.y) > 0.5 || Math.abs(a.ay) > 1e-6) continue;
    const gap = (b.x - (a.x + a.ax)) / (a.sizePt || 1);
    if (gap > 1.5 && gap <= 3) splits++;
  }
  return { lines: lines.length, wide, splits, spaced, agree, spaceOnly };
}
