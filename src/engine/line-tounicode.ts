// ToUnicode CMap: 코드 → 글자열, 그리고 글자열 → 코드(역방향). 미리 정의된 UCS2 CMap(Adobe-Korea1-UCS2 등 — CID → 글자열)도
// 같은 꼴로 읽는다(loadNamedToUnicode).
// 목적값은 UTF-16BE 바이트다(PDF.js 6.5.438 PartialEvaluator.readToUnicode 와 같이 홀수 바이트면 앞에 0 을 붙이고 대리 쌍을 잇는다).
// 다른 점: 짝 없는 대리 값·빈 목적값은 글자가 아니다(null). 코드는 (바이트 수, 코드)로 먼저 찾고, 없으면 코드 값만으로 찾는다
// (PDF.js 는 코드 값만 본다 — 단순 폰트에 <0041> 처럼 2바이트로 적은 ToUnicode 가 흔하다).
import type { CMapLoader, CodeUnit } from "./line-cmap.ts";
import { isCMapName } from "./line-cmap.ts";
import { byCode, codeKey, unitOfKey, type Budget, type CodeTable, type CodeValue } from "./line-cmap-table.ts";
import { parseCMapText } from "./line-cmap-text.ts";
import { readBinaryCMap } from "./line-bcmap.ts";
import { MAX_USE_DEPTH } from "./line-font-limits.ts";

/** ToUnicode CMap → 코드(바이트 수 포함) → 글자열 */
export interface ToUnicode { text(code: number, bytes: number): string | null; codesOf(text: string): readonly CodeUnit[] }


/** 목적값 → 글자열. 읽을 수 없으면 null */
function decodeValue(v: CodeValue): string | null {
  if (typeof v === "number") return Number.isInteger(v) && v >= 0 && v <= 0x10ffff && (v < 0xd800 || v > 0xdfff) ? String.fromCodePoint(v) : null;
  const s = v.length % 2 === 1 ? `\u0000${v}` : v;
  const units: number[] = [];
  for (let k = 0; k < s.length; k += 2) units.push((s.charCodeAt(k) << 8) | s.charCodeAt(k + 1));
  let out = "";
  for (let k = 0; k < units.length; k++) {
    const w = units[k]!;
    if (w < 0xd800 || w > 0xdfff) { out += String.fromCharCode(w); continue; }
    const low = units[k + 1];
    if (w > 0xdbff || low === undefined || low < 0xdc00 || low > 0xdfff) return null;
    out += String.fromCharCode(w, low);
    k++;
  }
  return out === "" ? null : out;
}

/** 글자열마다 보관하는 codesOf 답의 수 상한 */
const MAX_ANSWERS = 4096;

class TableToUnicode implements ToUnicode {
  private readonly exact = new Map<number, string | null>();
  /** 코드 값만으로 찾는 표 — 바이트 수가 맞는 항목이 없을 때 처음 필요해지면 만든다(메모리를 두 벌 쓰지 않게) */
  private loose: Map<number, string | null> | null = null;
  /** 글자열 → 이 표 자신의 항목 가운데 그 글자열로 읽는 코드(적힌 차례). 처음 codesOf 때 표 전체를 한 번 뒤집는다. 받은 표를 더한 답은 글자열마다 한 번 만든다 */
  private reverse: Map<string, CodeUnit[]> | null = null;
  private readonly answers = new Map<string, readonly CodeUnit[]>();
  private readonly use: ToUnicode | null;
  constructor(table: CodeTable, use: ToUnicode | null) {
    this.use = use;
    for (const [key, v] of table.entries) {
      this.exact.set(key, decodeValue(v));
    }
  }
  get empty(): boolean { return this.exact.size === 0 && (this.use === null || isEmptyToUnicode(this.use)); }
  has(code: number, bytes: number): boolean {
    return this.own(code, bytes) !== undefined || (this.use !== null && toUnicodeHas(this.use, code, bytes));
  }
  private own(code: number, bytes: number): string | null | undefined {
    const key = codeKey(code, bytes);
    if (this.exact.has(key)) return this.exact.get(key);
    if (this.loose === null) {
      this.loose = new Map();
      for (const [k, t] of this.exact) this.loose.set(unitOfKey(k).code, t);
    }
    return this.loose.get(code);
  }
  text(code: number, bytes: number): string | null {
    const t = this.own(code, bytes);
    return t !== undefined ? t : (this.use?.text(code, bytes) ?? null);
  }
  /** 같은 글자열이면 같은 배열(얼린 것)을 돌려준다 — 부를 때마다 표 전체를 훑지 않는다 */
  codesOf(text: string): readonly CodeUnit[] {
    const hit = this.answers.get(text);
    if (hit !== undefined) return hit;
    if (this.reverse === null) {
      this.reverse = new Map();
      for (const [key, t] of this.exact) {
        if (t === null) continue;
        const list = this.reverse.get(t);
        if (list === undefined) this.reverse.set(t, [unitOfKey(key)]);
        else list.push(unitOfKey(key));
      }
    }
    const out = [...(this.reverse.get(text) ?? [])];
    for (const u of this.use?.codesOf(text) ?? []) if (this.own(u.code, u.bytes) === undefined) out.push(u);
    const answer = Object.freeze(out.sort(byCode));
    // 답 보관은 상한을 두어 묻는 글자가 많아도 메모리가 늘지 않게 한다(넘으면 비우고 다시 쌓는다)
    if (this.answers.size >= MAX_ANSWERS) this.answers.clear();
    this.answers.set(text, answer);
    return answer;
  }
}

/** 이 ToUnicode 가 그 코드에 대해 무엇이든 적었는가(읽을 수 없는 목적값이라도) — 적었으면 다른 표로 대신 읽지 않는다 */
export function toUnicodeHas(tu: ToUnicode, code: number, bytes: number): boolean {
  return tu instanceof TableToUnicode ? tu.has(code, bytes) : tu.text(code, bytes) !== null;
}

/** 항목이 하나도 없는 ToUnicode 인가(PDF.js 처럼 없는 것으로 본다) */
export function isEmptyToUnicode(tu: ToUnicode): boolean {
  return tu instanceof TableToUnicode && tu.empty;
}

/** ToUnicode 스트림(풀어 둔 바이트). use 는 글 안의 usecmap 이 가리키는 것(부르는 쪽이 toUnicodeUseName 으로 찾아 준다) */
export function parseToUnicode(stream: Uint8Array, use: ToUnicode | null = null): ToUnicode {
  return new TableToUnicode(parseCMapText(stream), use);
}

/** 이미 읽은 CMap 글의 표로(같은 스트림을 두 번 읽지 않게) */
export function toUnicodeFromTable(table: CodeTable, use: ToUnicode | null): ToUnicode {
  return new TableToUnicode(table, use);
}


/** ToUnicode 글 안의 usecmap 이름(없으면 null) */
export function toUnicodeUseName(stream: Uint8Array): string | null {
  return parseCMapText(stream).useName;
}

/**
 * 미리 정의된 CMap(대개 Adobe-*-UCS2)을 코드 → 글자열 표로 읽는다. 읽지 못하면 null(던지지 않는다).
 * budget 이 있으면 사슬의 표마다 넣는 대로 센다(넘으면 null).
 */
export async function loadNamedToUnicode(name: string, load: CMapLoader, seen: readonly string[] = [], budget?: Budget): Promise<ToUnicode | null> {
  if (!isCMapName(name) || seen.includes(name) || seen.length >= MAX_USE_DEPTH) return null;
  try {
    const bytes = await load(name);
    if (bytes === null) return null;
    const table = readBinaryCMap(bytes, budget);
    const use = table.useName === null ? null : await loadNamedToUnicode(table.useName, load, [...seen, name], budget);
    if (table.useName !== null && use === null) return null;
    return new TableToUnicode(table, use);
  } catch {
    return null;
  }
}
