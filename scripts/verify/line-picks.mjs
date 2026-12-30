// 4단계 A 검증(과제 15): 표본 문서에서 편집을 고른다. 결정적 — 난수는 문서 이름의 해시를 씨앗으로 한 mulberry32 이고, 후보는 늘 정렬해
// 고른다(같은 표본이면 같은 편집). 고칠 수 없는 줄(block !== null)은 고르지 않는다.
// 입력: pages = [{ index, lines: [{ line, print, text, block }] }](line-info 의 줄 정보), facts = {
//   units: Map("쪽:줄" → [{ kind: "glyph", k, text, font, width } | { kind: "gap" }])(줄의 단위 — 엔진 모형에서 child 가 만든다),
//   printed: Map(폰트 → Map(글자 → 폭))(문서에서 그 폰트로 찍힌 글자 — 폭이 둘 이상인 글자는 뺀 것),
//   unprinted: Map(폰트 → Map(글자 → 폭))(대응표·인코딩에는 있지만 찍힌 적 없는 글자) }
// 갈래: keep(기준 1 — 글자 하나를 찍힌 폭 같은 다른 글자로), twoSpans(기준 1 — 떨어진 두 곳), erase(기준 3 — 끝·가운데·줄 전체),
//   relayout(기준 7① — 같은 글자 다시 치기, 엔진을 직접 불러 다시 놓기를 강제), retype(기준 7② — 폭이 다른 찍힌 글자로), dateAmount(기준 7③ —
//   숫자 열을 다른 숫자로, 낱말 바꾸기), unprinted(기준 8 A — 찍힌 적 없는 글자로 바꾸기 → 원점 유지로 받지 않아야 한다)
export const LIMITS = Object.freeze({ linesPerPage: 3, linesPerDoc: 30, erasePerDoc: 10, unprintedPerDoc: 10, lineEditsPerDoc: 30 });
const SAME_WIDTH = 1e-6;   // 폭이 같다(1/1000 글자 공간)
const DIFF_WIDTH = 1;      // 폭이 다르다고 볼 최소 차(검사 1 의 0.5 보다 넉넉히 — 다시 놓기 길로 가게)

/** 문자열 → 32비트 씨앗(FNV-1a) */
export function seedOf(name) {
  let h = 0x811c9dc5;
  for (const ch of name) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
  return h;
}

/** mulberry32: [0, 1) 난수 */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, list) => list[Math.floor(rng() * list.length)];
const shuffled = (rng, list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const isBlank = (s) => /^\s$/u.test(s);
const unitText = (u) => (u.kind === "gap" ? " " : u.text);
/** 단위 at 의 글을 ch 로 바꾼 줄 글 */
const replaced = (units, changes) => units.map((u, i) => (changes.has(i) ? changes.get(i) : unitText(u))).join("");
/** 바꿀 수 있는 글자 단위: 글자 하나(코드 포인트 하나), 공백 아님, 폭 있음 */
const editable = (u) => u.kind === "glyph" && [...u.text].length === 1 && !isBlank(u.text) && typeof u.width === "number";

/** 그 단위를 바꿀 글자 후보(정렬): table(폰트 → 글자 → 폭) 가운데 원래와 다르고 폭 조건을 맞는 것 */
function candidates(table, u, fits) {
  const chars = table.get(u.font);
  if (chars === undefined) return [];
  return [...chars].filter(([ch, w]) => ch !== u.text && !isBlank(ch) && [...ch].length === 1 && fits(w - u.width)).map(([ch]) => ch).sort();
}

/** 고를 수 있는 줄 목록(쪽 차례, 쪽 안에서는 섞음) — 각 줄에 단위를 붙인다 */
function usableLines(pages, facts, rng) {
  return pages.flatMap((p) => shuffled(rng, p.lines.filter((l) => l.block === null).map((l) => ({ page: p.index, ...l, units: facts.units.get(`${p.index}:${l.line}`) })).filter((l) => l.units !== undefined && l.units.length >= 2)));
}

/** 줄마다 make(line) 이 편집을 내면 받는다 — 쪽당 perPage, 문서당 perDoc 줄까지 */
function capped(lines, make, perPage, perDoc) {
  const out = [];
  const perPageCount = new Map();
  for (const l of lines) {
    if (out.length >= perDoc) break;
    if ((perPageCount.get(l.page) ?? 0) >= perPage) continue;
    const e = make(l);
    if (e === null) continue;
    out.push(e);
    perPageCount.set(l.page, (perPageCount.get(l.page) ?? 0) + 1);
  }
  return out;
}

const base = (l) => ({ page: l.page, line: l.line, print: l.print, from: l.text });

/** 글자 하나 바꾸기: fits(폭 차)를 맞는 후보가 있는 자리 가운데 하나 */
function swapOne(rng, facts, table, fits, l, needNext = false) {
  const spots = l.units.flatMap((u, i) => (editable(u) && (!needNext || l.units.slice(i + 1).some((v) => v.kind === "glyph")) && candidates(table, u, fits).length > 0 ? [i] : []));
  if (spots.length === 0) return null;
  const i = pick(rng, spots);
  const ch = pick(rng, candidates(table, l.units[i], fits));
  return { ...base(l), at: [i], chars: [ch], text: replaced(l.units, new Map([[i, ch]])) }; // chars: 새 글자(텍스트 색인에 기대지 않는다)
}

/** 떨어진 두 자리(사이에 바뀌지 않는 단위 하나 이상)를 폭 같은 글자로 */
function swapTwo(rng, facts, l) {
  const same = (d) => Math.abs(d) <= SAME_WIDTH;
  const spots = l.units.flatMap((u, i) => (editable(u) && candidates(facts.printed, u, same).length > 0 ? [i] : []));
  const pairs = spots.flatMap((i) => spots.filter((j) => j - i >= 2).map((j) => [i, j]));
  if (pairs.length === 0) return null;
  const [i, j] = pick(rng, pairs);
  const changes = new Map([[i, pick(rng, candidates(facts.printed, l.units[i], same))], [j, pick(rng, candidates(facts.printed, l.units[j], same))]]);
  return { ...base(l), at: [i, j], text: replaced(l.units, changes) };
}

/** 지우기: 끝 글자·가운데 글자·줄 전체. erased = 지운 글자의 k */
function eraseOf(kind, l) {
  const glyphIdx = l.units.flatMap((u, i) => (u.kind === "glyph" ? [i] : []));
  if (kind === "whole") return { ...base(l), kind, at: glyphIdx, text: "", erased: glyphIdx.map((i) => l.units[i].k) };
  if (glyphIdx.length < 3) return null;
  const i = kind === "end" ? glyphIdx.at(-1) : glyphIdx[Math.floor(glyphIdx.length / 2)];
  if (!editable(l.units[i])) return null;
  return { ...base(l), kind, at: [i], text: l.units.filter((_, j) => j !== i).map(unitText).join(""), erased: [l.units[i].k] };
}

/** 줄 단위 편집(7③): 숫자 열 → 숫자마다 +1, 낱말 바꾸기(앞 두 낱말 자리 바꿈 — 폰트 경계를 넘을 수 있다) */
function lineEdits(l) {
  const out = [];
  if (/\d/u.test(l.text)) out.push({ ...base(l), kind: "digits", text: l.text.replace(/\d/gu, (d) => String((Number(d) + 1) % 10)) });
  const words = l.text.split(" ");
  const at = words.findIndex((w, i) => i + 1 < words.length && w.length > 0 && words[i + 1].length > 0 && w !== words[i + 1]);
  if (at >= 0) out.push({ ...base(l), kind: "words", text: [...words.slice(0, at), words[at + 1], words[at], ...words.slice(at + 2)].join(" ") });
  return out;
}

/** 편집 고르기(결정적: 같은 pages·facts·seed 면 같은 답) */
export function pickEdits(pageInfo, glyphFacts, seed) {
  const rng = mulberry32(seed);
  const lines = usableLines(pageInfo, glyphFacts, rng);
  const { linesPerPage: P, linesPerDoc: D } = LIMITS;
  const same = (d) => Math.abs(d) <= SAME_WIDTH;
  const differ = (d) => Math.abs(d) >= DIFF_WIDTH;
  const keep = capped(lines, (l) => swapOne(rng, glyphFacts, glyphFacts.printed, same, l), P, D);
  const twoSpans = capped(lines, (l) => swapTwo(rng, glyphFacts, l), P, D);
  const retype = capped(lines, (l) => swapOne(rng, glyphFacts, glyphFacts.printed, differ, l, true), P, D);
  const relayout = capped(lines, (l) => {
    const spots = l.units.flatMap((u, i) => (editable(u) ? [i] : []));
    return spots.length === 0 ? null : { ...base(l), at: [pick(rng, spots)], text: l.text };
  }, P, D);
  const kinds = ["end", "middle", "whole"];
  let turn = 0;
  const erase = capped(shuffled(rng, lines), (l) => {
    const e = eraseOf(kinds[turn % kinds.length], l);
    if (e !== null) turn++;
    return e;
  }, Infinity, LIMITS.erasePerDoc);
  const dateAmount = lines.flatMap(lineEdits).slice(0, LIMITS.lineEditsPerDoc);
  const unprinted = capped(lines, (l) => (glyphFacts.unprinted ? swapOne(rng, glyphFacts, glyphFacts.unprinted, () => true, l) : null), P, LIMITS.unprintedPerDoc);
  return { keep, twoSpans, erase, relayout, retype, dateAmount, unprinted };
}
