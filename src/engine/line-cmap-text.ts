// CMap 글(PostScript 꼴) 읽기 — 내장 인코딩 CMap 과 ToUnicode CMap 이 함께 쓴다.
// 읽는 것: /WMode, usecmap 앞의 이름, codespacerange·cidchar·cidrange·bfchar·bfrange(끝 값 하나 꼴·배열 꼴), endcmap.
// 동작의 기준은 설치본 PDF.js(6.5.438 build/pdf.worker.mjs 의 parseCMap·parseBfRange 등)다: 깨진 항목은 던지지 않고 건너뛰며
// (PDF.js 는 경고 뒤 다음 토큰부터 잇는다 — 여기서는 그 블록의 나머지를 버린다), 읽은 항목은 그대로 쓴다. notdefrange 는 무시한다.
import { addBfRange, addCidRange, addCodespace, bytesToInt, newTable, setEntry, type Budget, type CodeTable } from "./line-cmap-table.ts";
import { isDelimiter, isWhite, STRING_ESCAPES } from "./content-lexer.ts";

type Token =
  | { readonly t: "str"; readonly v: string }
  | { readonly t: "num"; readonly v: number }
  | { readonly t: "name"; readonly v: string }
  | { readonly t: "cmd"; readonly v: string }
  | { readonly t: "arr"; readonly v: readonly Token[] };

const HEX = (b: number): number => (b >= 48 && b <= 57 ? b - 48 : b >= 65 && b <= 70 ? b - 55 : b >= 97 && b <= 102 ? b - 87 : -1);

/** 괄호 문자열(탈출 풀기). i 는 "(" 다음 자리. 결과와 다음 자리 */
function literal(d: Uint8Array, i: number): [string, number] {
  let depth = 1;
  let out = "";
  while (i < d.length) {
    const b = d[i++]!;
    if (b === 0x28) depth++;
    else if (b === 0x29 && --depth === 0) break;
    if (b !== 0x5c) { out += String.fromCharCode(b); continue; }
    const e = d[i++];
    if (e === undefined) break;
    if (e >= 0x30 && e <= 0x37) {
      let v = e - 0x30;
      for (let k = 0; k < 2 && d[i] !== undefined && d[i]! >= 0x30 && d[i]! <= 0x37; k++) v = v * 8 + d[i++]! - 0x30;
      out += String.fromCharCode(v & 0xff);
    } else if (e === 0x0d) { if (d[i] === 0x0a) i++; } // 줄 잇기
    else if (e !== 0x0a) out += String.fromCharCode(Object.hasOwn(STRING_ESCAPES, e) ? STRING_ESCAPES[e]! : e);
  }
  return [out, i];
}

/** <...> 16진 문자열. i 는 "<" 다음 자리. 16진이 아닌 글자는 건너뛰고, 홀수면 끝에 0 을 붙인다 */
function hexString(d: Uint8Array, i: number): [string, number] {
  const digits: number[] = [];
  while (i < d.length && d[i] !== 0x3e) {
    const h = HEX(d[i++]!);
    if (h >= 0) digits.push(h);
  }
  if (digits.length % 2 === 1) digits.push(0);
  let out = "";
  for (let k = 0; k < digits.length; k += 2) out += String.fromCharCode(digits[k]! * 16 + digits[k + 1]!);
  return [out, i + 1];
}

/** 토큰 열. 배열 [ ... ] 은 토큰 하나(arr)로 묶는다 */
export function lexCMap(d: Uint8Array): Token[] {
  const stack: Token[][] = [[]];
  const push = (tok: Token) => stack[stack.length - 1]!.push(tok);
  let i = 0;
  while (i < d.length) {
    const b = d[i]!;
    if (isWhite(b)) { i++; continue; }
    if (b === 0x25) { while (i < d.length && d[i] !== 0x0a && d[i] !== 0x0d) i++; continue; }
    if (b === 0x28) { const [s, n] = literal(d, i + 1); push({ t: "str", v: s }); i = n; continue; }
    if (b === 0x3c && d[i + 1] !== 0x3c) { const [s, n] = hexString(d, i + 1); push({ t: "str", v: s }); i = n; continue; }
    if (b === 0x5b) { stack.push([]); i++; continue; }
    if (b === 0x5d) { if (stack.length > 1) { const arr = stack.pop()!; push({ t: "arr", v: arr }); } i++; continue; }
    if (b === 0x3c || b === 0x3e) { push({ t: "cmd", v: d[i + 1] === b ? (i++, b === 0x3c ? "<<" : ">>") : String.fromCharCode(b) }); i++; continue; }
    if (isDelimiter(b) && b !== 0x2f) { push({ t: "cmd", v: String.fromCharCode(b) }); i++; continue; }
    const start = b === 0x2f ? i + 1 : i;
    let j = start;
    while (j < d.length && !isWhite(d[j]!) && !isDelimiter(d[j]!)) j++;
    // 긴 낱말은 CMap 에 쓸모가 없다 — 펼쳐 넘기기(...)가 호출 스택을 넘지 않게 자르고 모르는 명령으로 둔다
    const word = j - start > 256 ? "\u0000" : String.fromCharCode(...d.subarray(start, j));
    if (b === 0x2f) push({ t: "name", v: word.replace(/#([0-9A-Fa-f]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16))) });
    else if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) push({ t: "num", v: Number(word) });
    else push({ t: "cmd", v: word });
    i = Math.max(j, i + 1);
  }
  while (stack.length > 1) { const arr = stack.pop()!; push({ t: "arr", v: arr }); }
  return stack[0]!;
}

const code = (tok: Token | undefined): string | null => (tok?.t === "str" && tok.v.length >= 1 && tok.v.length <= 4 ? tok.v : null);
const int = (tok: Token | undefined): number | null => (tok?.t === "num" && Number.isInteger(tok.v) && tok.v >= 0 ? tok.v : null);

/** 한 블록의 항목들을 n 개씩 처리한다. 처리기가 false 를 내면(깨진 항목) 그 블록의 나머지를 버린다 */
function eachRow(items: readonly Token[], n: number, row: (r: readonly Token[]) => boolean): void {
  for (let k = 0; k + n <= items.length; k += n) if (!row(items.slice(k, k + n))) return;
}

function bfDst(tok: Token | undefined): string | null {
  if (tok?.t === "str") return tok.v;
  return int(tok) !== null ? String.fromCharCode(int(tok)!) : null;
}

const BLOCKS: Readonly<Record<string, readonly [end: string, n: number, row: (t: CodeTable, r: readonly Token[]) => boolean]>> = {
  begincodespacerange: ["endcodespacerange", 2, (t, [a, b]) => {
    const lo = code(a), hi = code(b);
    if (lo === null || hi === null) return false;
    addCodespace(t, hi.length, bytesToInt(lo.split("").map((c) => c.charCodeAt(0))), bytesToInt(hi.split("").map((c) => c.charCodeAt(0))));
    return true;
  }],
  begincidchar: ["endcidchar", 2, (t, [a, b]) => {
    const src = code(a), cid = int(b);
    if (src === null || cid === null) return false;
    setEntry(t, src.length, strInt(src), cid);
    return true;
  }],
  begincidrange: ["endcidrange", 3, (t, [a, b, c]) => {
    const lo = code(a), hi = code(b), cid = int(c);
    if (lo === null || hi === null || cid === null) return false;
    addCidRange(t, lo.length, strInt(lo), strInt(hi), cid);
    return true;
  }],
  beginbfchar: ["endbfchar", 2, (t, [a, b]) => {
    // bfchar 의 목적값은 문자열만(PDF.js parseBfChar 의 expectString). 수는 bfrange 에서만 받는다
    const src = code(a), dst = b?.t === "str" ? b.v : null;
    if (src === null || dst === null) return false;
    setEntry(t, src.length, strInt(src), dst);
    return true;
  }],
  beginbfrange: ["endbfrange", 3, (t, [a, b, c]) => {
    const lo = code(a), hi = code(b);
    if (lo === null || hi === null) return false;
    if (c?.t === "arr") {
      const items = c.v.map(bfDst);
      const n = Math.min(strInt(hi) - strInt(lo) + 1, items.length);
      for (let k = 0; k < n; k++) if (items[k] !== null) setEntry(t, lo.length, strInt(lo) + k, items[k]!);
      return true;
    }
    const dst = bfDst(c);
    if (dst === null) return false;
    addBfRange(t, lo.length, strInt(lo), strInt(hi), dst);
    return true;
  }],
};

const strInt = (s: string): number => bytesToInt(s.split("").map((c) => c.charCodeAt(0)));

/** CMap 글을 표로 읽는다. 항목이 상한(MAX_TABLE_ENTRIES)이나 budget 을 넘으면 RangeError(그때까지 쓴 예산은 남는다) */
export function parseCMapText(data: Uint8Array, budget?: Budget): CodeTable {
  const t = newTable(budget);
  const toks = lexCMap(data);
  let previous: Token | undefined;
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i]!;
    if (tok.t === "name" && tok.v === "WMode" && toks[i + 1]?.t === "num") t.vertical = toks[i + 1]!.v !== 0;
    if (tok.t !== "cmd") { previous = tok; continue; }
    if (tok.v === "endcmap") break;
    if (tok.v === "usecmap" && previous?.t === "name") t.useName = previous.v;
    const block = Object.hasOwn(BLOCKS, tok.v) ? BLOCKS[tok.v] : undefined;
    if (block !== undefined) {
      const [end, n, row] = block;
      let j = i + 1;
      // 끝 명령을 빠뜨린 블록은 다음 블록·endcmap 앞에서 끊는다
      const stops = (x: Token): boolean => x.t === "cmd" && (x.v === end || x.v === "endcmap" || Object.hasOwn(BLOCKS, x.v));
      while (j < toks.length && !stops(toks[j]!)) j++;
      eachRow(toks.slice(i + 1, j), n, (r) => row(t, r));
      i = toks[j]?.v === end ? j : j - 1;
    }
    previous = tok;
  }
  return t;
}
