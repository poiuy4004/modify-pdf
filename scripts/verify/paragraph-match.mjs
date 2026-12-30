// 문단 후보 선행 측정의 순수 부분(5단계 D 과제 2 — 스펙 8.4): pdftotext 빈 줄 문단과의 견주기, 씨앗 고정 표본, 잇기 규칙 근거 세기.
// 견주는 규칙(스펙 8.4): 엔진 줄과 pdftotext 줄을 공백을 무시한 글로 맞대고, 후보의 줄 집합이 pdftotext 문단 하나의 줄 집합과 같으면 일치
// (차례는 보지 않는다. 같은 줄이 두 번 나오면 두 번으로 센다 — 다중집합).

/** 모든 공백 글자(\s 는 NBSP·전각 공백을 포함한다)를 뺀 글 */
export const squash = (s) => s.replace(/\s+/gu, "");

/** pdftotext 출력 → 빈 줄(쪽 나눔 \f 포함)로 가른 문단마다 줄 글(squash) 목록 */
export function textParagraphs(text) {
  const out = [];
  let cur = [];
  for (const raw of text.replace(/\f/g, "\n\n").split("\n")) {
    const line = squash(raw);
    if (line !== "") { cur.push(line); continue; }
    if (cur.length > 0) out.push(cur);
    cur = [];
  }
  if (cur.length > 0) out.push(cur);
  return out;
}

const sorted = (lines) => [...lines].sort();
/** 후보 줄 글들의 다중집합이 pdftotext 문단 하나의 줄 다중집합과 같은가(차례 무시) */
export function matches(candidate, paragraphs) {
  const want = sorted(candidate.map(squash));
  return paragraphs.some((p) => p.length === want.length && sorted(p).every((line, i) => line === want[i]));
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 씨앗 고정 무작위로 count 개(피셔-예이츠). 입력 차례를 바꾸지 않는다 */
export function pickSeeded(items, count, seed) {
  const pool = [...items], rand = mulberry32(seed);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, pool.length));
}

const HANGUL = /[가-힣]/u;
/** 줄 경계(pairs)마다: 앞 줄이 한글로 끝나고 뒷줄이 한글로 시작(낱말 중간 줄바꿈 후보), 앞 줄이 하이픈으로 끝나고 뒷줄이 라틴 소문자로 시작 */
export function joinEvidence(lines) {
  let koreanMid = 0, hyphenEnd = 0;
  for (let i = 0; i + 1 < lines.length; i++) {
    const a = lines[i].trimEnd(), b = lines[i + 1].trimStart();
    if (HANGUL.test(a.slice(-1)) && HANGUL.test(b.slice(0, 1))) koreanMid++;
    if (a.endsWith("-") && /^[a-z]/u.test(b)) hyphenEnd++;
  }
  return { pairs: Math.max(0, lines.length - 1), koreanMid, hyphenEnd };
}

/** 조정자 판정 1: 공백을 뺀 글자(코드 포인트) 가운데 한글 음절이 과반이면 한글 후보 */
export function hangulMajority(lines) {
  const chars = [...squash(lines.join(""))];
  return chars.length > 0 && chars.filter((c) => HANGUL.test(c)).length * 2 > chars.length;
}

/**
 * 조정자 판정 1: 후보(hangul·justify — paragraph-measure-child.mjs)를 한글 과반과 그 밖으로 갈라 센다. justified = 양쪽 맞춤으로 막힘,
 * byEnds·byTcTw = 막힌 갈래, flat = 오른쪽 끝이 모여 막혔고 Tc=Tw=0 인 것(늘리지 않고 꽉 찬 본문일 수 있는 경우 — 계획 위험 1·D20),
 * flatEdge·flatInner = 그 후보들의 오른쪽 끝 0.5pt 안 줄 수·마지막 줄을 뺀 줄 수의 합
 */
export function justifiedByScript(candidates) {
  const zero = () => ({ candidates: 0, justified: 0, byEnds: 0, byTcTw: 0, flat: 0, flatEdge: 0, flatInner: 0 });
  const out = { hangul: zero(), other: zero() };
  for (const c of candidates) {
    const s = c.hangul ? out.hangul : out.other, j = c.justify;
    s.candidates++;
    if (j === null) continue;
    s.justified++;
    if (j.by === "tctw") { s.byTcTw++; continue; }
    s.byEnds++;
    if (j.tc === 0 && j.tw === 0) { s.flat++; s.flatEdge += j.edge; s.flatInner += j.inner; }
  }
  return out;
}
