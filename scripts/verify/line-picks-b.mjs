// 4단계 B 검증(과제 12): 표본 문서에서 서식 편집과 찾을 말을 고른다. 결정적 — A 의 고르기(line-picks.mjs)와 같은 씨앗(문서 이름의 FNV-1a)·mulberry32 를
// 쓰고 후보는 늘 정해진 차례로 섞는다(같은 표본이면 같은 고르기). 고칠 수 없는 줄(block !== null)과 빈 줄은 고르지 않는다.
// 입력 pageInfo = [{ index, lines: [{ line, print, text, block, size, fill }] }](line-info 의 줄 정보 — 편집 없음).
// 서식 편집은 글을 바꾸지 않는다(text = from = 원본 글) — 서식만 실린 편집이다(계획 D1·D3).
import { FONT_SIZE_RANGE } from "../../src/core/objects.ts";
import { mulberry32 } from "./line-picks.mjs";

/** A 의 LIMITS 꼴: 갈래마다 쪽당 3줄, 문서당 10줄 */
export const LIMITS_B = Object.freeze({ perPage: 3, perDoc: 10 });
/** 고를 새 색(서로 뚜렷이 다른 셋 — 원래 채움과 같은 것은 빼고 고른다) */
const COLORS = Object.freeze(["#c0392b", "#1f6feb", "#2e8b57"]);
/** 고를 배율(키움·줄임 — 배율을 건 pt 가 받는 범위 [4, 400]pt 안인 것만) */
const SCALES = Object.freeze([0.8, 1.25, 1.5]);
/** 찍히지 않은 글자 후보(문서에 찍힌 적 없는 첫 것을 쓴다 — "글꼴 필요" 길) */
export const RARE = Object.freeze(["Ж", "Ѯ", "ꙮ", "Ꝏ", "Ɐ", "ⰰ", "ᚠ", "ᛉ"]);

/** Fisher-Yates 섞기(새 배열). 4단계 C 의 고르기(line-criteria-c.mjs)도 쓴다 */
export const shuffled = (rng, list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const inRange = (pt) => pt >= FONT_SIZE_RANGE[0] && pt <= FONT_SIZE_RANGE[1];

/**
 * 갈래 하나 고르기(과제 12 수정 1 — 문서 앞 몇 쪽에 몰리지 않게): pages(그 갈래의 쪽, 문서 차례)에서 많아야 perDoc 쪽을 고르게 띄워 고르고, 쪽마다 줄을
 * 섞어 둔 뒤 한 바퀴에 쪽마다 한 줄씩(make 가 null 인 줄은 건너뜀) — 쪽당 perPage 바퀴, 문서당 perDoc 줄까지
 */
function spread(rng, pages, kind, make) {
  const m = pages.length, { perDoc, perPage } = LIMITS_B;
  const chosen = m <= perDoc ? pages : Array.from({ length: perDoc }, (_, i) => pages[Math.floor((i * m) / perDoc)]);
  const queues = chosen.map((p) => shuffled(rng, p.lines));
  const out = [];
  for (let round = 0; round < perPage && out.length < perDoc; round++) {
    let took = false;
    for (const q of queues) {
      while (out.length < perDoc && q.length > 0) {
        const l = q.shift(), format = make(l);
        if (format === null) continue;
        out.push({ page: l.page, line: l.line, print: l.print, from: l.text, text: l.text, kind, format });
        took = true;
        break;
      }
    }
    if (!took) break;
  }
  return out;
}

/**
 * 서식 편집 고르기(결정적): 고를 줄이 있는 쪽(문서 차례)을 갈래마다 돌려 나눠(j mod 3 — 세 갈래가 서로 다른 쪽, 각각 문서 전체에 퍼진다) spread 로.
 * 쪽이 셋보다 적으면 갈래마다 모든 쪽을 쓴다
 */
export function pickFormat(pageInfo, seed) {
  const rng = mulberry32(seed ^ 0x5eed_b0b);
  const pages = pageInfo.map((p) => ({ index: p.index, lines: p.lines.filter((l) => l.block === null && l.text.trim() !== "").map((l) => ({ page: p.index, ...l })) })).filter((p) => p.lines.length > 0);
  const share = (t) => (pages.length < 3 ? pages : pages.filter((_, j) => j % 3 === t));
  const color = spread(rng, share(0), "color", (l) => {
    const options = COLORS.filter((c) => c !== l.fill);
    return { color: options[Math.floor(rng() * options.length)] };
  });
  const bold = spread(rng, share(1), "bold", () => ({ bold: true }));
  const size = spread(rng, share(2), "size", (l) => {
    const options = SCALES.filter((k) => inRange(l.size * k));
    return options.length === 0 ? null : { scale: options[Math.floor(rng() * options.length)] };
  });
  return { color, bold, size };
}

/** 줄 글의 낱말(공백으로 가른 2~4 코드 포인트, 글자·숫자만) — 소문자로 */
const wordsOf = (text) => text.split(/\s+/u).filter((w) => /^[\p{L}\p{N}]{2,4}$/u.test(w)).map((w) => w.toLowerCase());

/**
 * 찾을 말 고르기: 고를 수 있는 줄 글에서 두 번 이상 나오는 2~4자 낱말 가운데 가장 많이 나오는 것(같으면 사전 차례 앞). printed = 문서에 찍힌 글자 집합.
 * 바꿀 말 둘: replacement = 그 낱말의 글자를 한 칸 돌린 것(모두 찍힌 글자 — 받아지는 길), missing = 마지막 글자를 문서에 찍히지 않은 글자로 바꾼 것
 * ("글꼴 필요" 길). 돌려도 같은 낱말(같은 글자만)은 고르지 않는다. 없으면 null
 */
export function pickQuery(pageInfo, printed) {
  const count = new Map();
  for (const p of pageInfo) for (const l of p.lines) if (l.block === null) for (const w of wordsOf(l.text)) count.set(w, (count.get(w) ?? 0) + 1);
  const rotate = (w) => { const cs = [...w]; return [...cs.slice(1), cs[0]].join(""); };
  const candidates = [...count].filter(([w, n]) => n >= 2 && rotate(w) !== w && [...w].every((c) => printed.has(c))).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const rare = RARE.find((c) => !printed.has(c));
  if (candidates.length === 0 || rare === undefined) return null;
  const query = candidates[0][0];
  return { query, replacement: rotate(query), missing: [...[...query].slice(0, -1), rare].join(""), count: candidates[0][1] };
}
