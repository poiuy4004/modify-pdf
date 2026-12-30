// XMP 글 뽑기(계획 D9, 파서 없음): 꼬리표는 공백으로, 꼬리표 속성 값과 꼬리표 밖 글을 글로, 엔티티를 푼다.
// 남은 것을 놓치지 않는 쪽으로 읽는다 — CDATA·주석 안의 글도, 닫히지 않은 꼬리표의 나머지도 글로 넣는다.
//  - CDATA 글은 제자리에 둔다(엔티티와 CDATA 가 나눈 말도 이어지게 — 과제 7 고침 1 M4). 엔티티 풀기를 거치지 않는 따로 된 조각이라
//    앞 글의 미완성 "&#4" 와 CDATA 안 "5;" 가 이어져 엔티티가 생기지 않는다(고침 2 m9).
//  - 주석 글은 제자리에 아무것도 넣지 않고(앞뒤 글이 이어지게 — "홍길<!--a-->동") 끝에 덧붙인다(고침 2 I2). 엔티티는 풀지 않는다.
// 신뢰하지 않는 XMP(최대 REMNANT_XMP_MAX_BYTES)를 읽으므로 정규식 되짚기 없이 한 번 훑는다(입력 길이에 비례).

const ENTITY = /&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/giu;
/** "<" 뒤에 이 글자가 오면 표시(꼬리표·CDATA·주석·처리 지시)로 본다. 아니면 이스케이프하지 않은 "<" 라 글로 둔다(검토 M3) */
const MARKUP_START = /[\p{L}_:/?!]/u;
const NAMED: Readonly<Record<string, string>> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function unescape(s: string): string {
  return s.replace(ENTITY, (m, e: string) => {
    if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? m;
    const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  });
}

/** 모으는 곳: 다 된 조각(out), 엔티티를 풀 글(buf — 꼬리표 밖 글·속성 값), 끝에 덧붙일 주석 글(notes) */
interface Sink { readonly out: string[]; readonly buf: string[]; readonly notes: string[] }

/** buf 를 풀어 out 에 옮긴다 */
function flush(k: Sink): void {
  k.out.push(unescape(k.buf.join("")));
  k.buf.length = 0;
}

/** 여는 말 open 에서 닫는 말 close 까지의 속(닫는 말이 없으면 끝까지)과 다음 자리 */
function literal(xml: string, at: number, open: string, close: string): [string, number] {
  const end = xml.indexOf(close, at + open.length);
  return [xml.slice(at + open.length, end < 0 ? xml.length : end), end < 0 ? xml.length : end + close.length];
}

/** at 의 "<" 로 시작하는 표시 하나를 건너뛰며 글을 모은다. 꼬리표 자리는 공백, 꼬리표 안 따옴표 속(속성 값)은 풀 글로. 다음 자리를 낸다 */
function skipMarkup(xml: string, at: number, k: Sink): number {
  if (xml.startsWith("<![CDATA[", at)) {
    const [inner, next] = literal(xml, at, "<![CDATA[", "]]>");
    flush(k);
    k.out.push(inner);
    return next;
  }
  if (xml.startsWith("<!--", at)) {
    const [inner, next] = literal(xml, at, "<!--", "-->");
    k.notes.push(inner);
    return next;
  }
  const values: string[] = [];
  for (let j = at + 1; j < xml.length; ) {
    const c = xml[j];
    if (c === ">") {
      k.buf.push(" ");
      for (const v of values) k.buf.push(v, " ");
      return j + 1;
    }
    if (c !== '"' && c !== "'") {
      j++;
      continue;
    }
    const e = xml.indexOf(c, j + 1);
    if (e < 0) break;
    values.push(xml.slice(j + 1, e));
    j = e + 1;
  }
  k.buf.push(" ", xml.slice(at)); // 닫히지 않은 꼬리표: 나머지를 통째로 글로(놓치지 않게)
  return xml.length;
}

/** XML 글 → 찾을 글(꼬리표 밖 글과 속성 값은 엔티티를 풀고, CDATA 글은 제자리에 그대로, 꼬리표 자리는 공백으로, 주석 글은 끝에) */
export function xmlText(xml: string): string {
  const k: Sink = { out: [], buf: [], notes: [] };
  for (let i = 0; i < xml.length; ) {
    const lt = xml.indexOf("<", i);
    if (lt < 0) {
      k.buf.push(xml.slice(i));
      break;
    }
    const next = xml.codePointAt(lt + 1);
    if (next === undefined || !MARKUP_START.test(String.fromCodePoint(next))) {
      k.buf.push(xml.slice(i, lt + 1)); // 꼬리표가 아닌 "<": 글로 두고 다음 자리로
      i = lt + 1;
      continue;
    }
    k.buf.push(xml.slice(i, lt));
    i = skipMarkup(xml, lt, k);
  }
  flush(k);
  return `${k.out.join("")} ${k.notes.join(" ")}`;
}
