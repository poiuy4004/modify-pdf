// 찾기의 본문 접기: 쪽의 글자 항목을 이어 붙여 "맞출 글자"(접은 본문)로 바꾸고, 접은 글자마다 원래 위치를 기억한다.
// DOM 없는 순수 함수. 접는 규칙(검색어의 prepareQuery 와 같아야 한다 — foldText 를 함께 쓴다):
//  - NFC 로 모으고 소문자로(toLowerCase), 그리스어 끝 시그마 ς 는 σ 로(문맥에 따라 소문자가 달라지는 유일한 흔한 글자).
//  - 공백 묶음(공백·탭·줄바꿈·NBSP 등 \s)은 한 칸. 항목 끝에 hasEOL 이 있으면 공백 한 칸을 넣는다.
//  - 항목은 그대로 이어 붙인다(['계약', '서'] → '계약서').
// 위치 대응표: 접기는 글자 묶음(기준 글자 + 뒤따르는 결합 부호·한글 중성·종성 자모) 단위로 한다. 묶음을 접은 결과의 글자는
// 모두 그 묶음의 원래 [시작, 끝)을 가리킨다. 그래서 NFC·소문자가 길이를 바꿔도(한글 NFD 자모 3개 → 음절 1개, 터키어
// İ 1개 → 'i̇' 2개) 일치 위치를 원래 항목의 글자 위치로 되돌릴 수 있다. 묶음 안 일부만 맞으면 묶음 전체를 가리킨다.
// 가운뎃점: 한글 문서는 가운뎃점 자리에 여러 글자를 섞어 쓴다(아래아 ᆞ U+119E·호환 자모 ㆍ U+318D 는 한글 입력기의
// 가운뎃점, ․ U+2024 는 한글 2007 의 "가운뎃점", • 는 글머리). 따로 서 있는 이 글자들은 모두 · (U+00B7)로 접는다 — 한 글자 →
// 한 글자라 위치 대응표는 그대로다. 옛한글 음절 안의 ᆞ(초성 뒤)는 모음이라 접지 않는다.
// 한글 자모의 묶음 판정: 중성(U+1160–11A7·D7B0–D7C6)은 초성 뒤에서만, 종성(U+11A8–11FF·D7CB–D7FB)은 중성이나 받침 없는
// 완성 음절 뒤에서만 앞 글자와 묶는다 — 완성 음절 뒤의 ᆞ 를 묶으면 강조가 한 글자 넓어진다. 공백 뒤 결합 부호는 공백 묶음에 든다.
// 한계(시험으로 고정): 전각·반각은 같게 보지 않는다(NFKC 는 쓰지 않는다 — PDF.js 기본 정규화가 일부 호환 글자를 이미
// 바꾼다). 줄 끝 하이픈('계약-' + 줄 넘김 + '서')은 잇지 않는다. 묶음 경계를 넘어 앞 글자와 합쳐지는 드문 조합은 모으지 않는다
// (항목 경계에서 잘린 NFD 음절 ['하', 'ᆫ글'] 포함 — 묶음은 항목 안에서만 만든다).

export interface TextItem {
  str: string;
  hasEOL: boolean;
}

/** 접은 쪽 본문. from·to 는 접은 글자 k 가 온 원래 위치(쪽의 항목 문자열을 이어 붙인 전역 위치)의 [시작, 끝) */
export interface PreparedText {
  readonly text: string;
  readonly from: Int32Array;
  readonly to: Int32Array;
  /** 항목 i 의 전역 시작 위치. 길이 = 항목 수 + 1(마지막은 전체 길이) */
  readonly itemStarts: Int32Array;
}

/**
 * 따로 서 있으면 · 로 접는 가운뎃점 변종 9종: · ᆞ ㆍ ・ ･ ‧ ․ ∙ •.
 * ⋅(U+22C5)는 뺀다 — 수학 점 연산자이고 공개 표본 61개에서 0건이었다(과제 13 Ruling).
 * • 는 글머리가 많아 "·" 한 글자 검색 결과가 늘지만(kostat +130) 낱말 검색 이득으로 남긴다.
 */
const MIDDLE_DOTS = new Set(["·", "ᆞ", "ㆍ", "・", "･", "‧", "․", "∙", "•"]);
const SPACE = /^\s$/u;
const COMBINING = /^\p{M}$/u;

/** 묶음 하나를 접는다: 공백 묶음 → " ", 가운뎃점 → "·", 그 밖은 NFC → 소문자 → ς 를 σ 로 */
function foldCluster(c: string): string {
  const code = c.charCodeAt(0);
  if (c.length === 1 && code < 0x80) {
    if (code >= 65 && code <= 90) return String.fromCharCode(code + 32);
    return code <= 0x20 && SPACE.test(c) ? " " : c;
  }
  if (SPACE.test(c[0] ?? "")) return " ";
  if (MIDDLE_DOTS.has(c)) return "·";
  return c.normalize("NFC").toLowerCase().replaceAll("ς", "σ");
}

const isL = (cp: number) => (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0xa960 && cp <= 0xa97c);
const isV = (cp: number) => (cp >= 0x1160 && cp <= 0x11a7) || (cp >= 0xd7b0 && cp <= 0xd7c6);
const isT = (cp: number) => (cp >= 0x11a8 && cp <= 0x11ff) || (cp >= 0xd7cb && cp <= 0xd7fb);
const isLV = (cp: number) => cp >= 0xac00 && cp <= 0xd7a3 && (cp - 0xac00) % 28 === 0;

/** 앞 글자(prev)에 붙는 글자인가: 결합 부호, 초성 뒤 중성, 중성·받침 없는 음절 뒤 종성 */
function joins(cp: number, prev: number): boolean {
  if (cp < 0x300) return false;
  if (isV(cp)) return isL(prev);
  if (isT(cp)) return isV(prev) || isLV(prev);
  return COMBINING.test(String.fromCodePoint(cp));
}

const width = (cp: number) => (cp > 0xffff ? 2 : 1);

/** s[i] 에서 시작하는 묶음의 끝 위치 */
function clusterEnd(s: string, i: number): number {
  let prev = s.codePointAt(i) ?? 0;
  let j = i + width(prev);
  for (let cp = s.codePointAt(j) ?? 0; j < s.length && joins(cp, prev); cp = s.codePointAt(j) ?? 0) {
    j += width(cp);
    prev = cp;
  }
  return j;
}

/** 검색어 전체를 본문과 같은 규칙(묶음 단위)으로 접는다 */
export function foldText(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; ) {
    const j = clusterEnd(s, i);
    out += foldCluster(s.slice(i, j));
    i = j;
  }
  return out;
}

interface Builder {
  parts: string[];
  from: number[];
  to: number[];
  lastSpace: boolean;
}

function push(b: Builder, folded: string, start: number, end: number): void {
  b.parts.push(folded);
  for (let k = 0; k < folded.length; k++) {
    b.from.push(start);
    b.to.push(end);
  }
  b.lastSpace = false;
}

function pushSpace(b: Builder, start: number, end: number): void {
  if (b.lastSpace) return;
  push(b, " ", start, end);
  b.lastSpace = true;
}

/** 쪽의 글자 항목 → 접은 본문과 위치 대응표 */
export function prepareText(items: readonly TextItem[]): PreparedText {
  const b: Builder = { parts: [], from: [], to: [], lastSpace: true }; // 맨 앞 공백은 버린다
  const itemStarts = new Int32Array(items.length + 1);
  let base = 0;
  items.forEach((item, n) => {
    itemStarts[n] = base;
    const s = item.str;
    for (let i = 0; i < s.length; ) {
      const j = clusterEnd(s, i);
      const folded = foldCluster(s.slice(i, j));
      if (folded === " ") pushSpace(b, base + i, base + j);
      else push(b, folded, base + i, base + j);
      i = j;
    }
    base += s.length;
    if (item.hasEOL) pushSpace(b, base, base);
  });
  itemStarts[items.length] = base;
  return { text: b.parts.join(""), from: Int32Array.from(b.from), to: Int32Array.from(b.to), itemStarts };
}

/** 전역 위치 → 항목 번호. atEnd 면 끝 위치(그 앞 글자가 든 항목), 아니면 시작 위치(그 글자가 든 항목). 이분 탐색 */
export function itemAt(itemStarts: Int32Array, g: number, atEnd: boolean): number {
  let lo = 0;
  let hi = itemStarts.length - 2; // 마지막 항목 번호
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const s = itemStarts[mid] ?? 0;
    if (atEnd ? s < g : s <= g) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
