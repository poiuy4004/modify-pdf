// CMap 의 공용 표: 내장 CMap 글(line-cmap-text.ts)·bcmap 이진(line-bcmap.ts)이 같은 꼴로 채우고, line-cmap.ts(코드 → CID)와
// line-tounicode.ts(코드 → 글자열)가 읽는다.
// PDF.js(6.5.438 src/core/cmap.js 의 CMap)는 코드 값만으로 찾지만 여기서는 (바이트 수, 코드)로 찾는다 — 1바이트 41 과
// 2바이트 0041 은 다른 코드다(바이트 수가 어긋나게 적힌 대응은 쓰지 않는다: 틀리게 읽느니 못 읽는다). ToUnicode 만 예외로
// 코드 값으로도 찾는다(line-tounicode.ts).
import type { CodeUnit } from "./line-cmap.ts";
import { MAX_BF_RANGE_DST_BYTES, MAX_CODESPACE_RANGES, MAX_TABLE_ENTRIES } from "./line-font-limits.ts";

/** CID(수) 또는 글자 바이트(한 글자 = 한 바이트인 latin1 글자열 — bfchar·bfrange 의 목적값) */
export type CodeValue = number | string;

export interface CodeTable {
  vertical: boolean;
  /** 바이트 수(1~4) - 1 자리마다 [lo, hi] 범위들 */
  readonly codespace: [number, number][][];
  /** codeKey(code, bytes) → 값. 뒤에 적힌 항목이 앞의 것을 덮는다(PDF.js 와 같다) */
  readonly entries: Map<number, CodeValue>;
  /** 이 표가 usecmap 으로 받는 CMap 이름(없으면 null) */
  useName: string | null;
  /** 지금까지 넣은 항목 수(상한 검사용) */
  count: number;
  /** codespace 범위 수(상한 검사용) */
  ranges: number;
  /** 읽는 쪽(문서 하나)의 항목 예산 — 넣는 항목·codespace 범위를 넣는 대로 뺀다(표가 끝내 실패해도 뺀 것은 그대로) */
  readonly budget: Budget;
}


const SPAN = 0x100000000;
export const codeKey = (code: number, bytes: number): number => bytes * SPAN + code;
export const unitOfKey = (key: number): CodeUnit => ({ code: key % SPAN, bytes: Math.floor(key / SPAN) });

/** 쓰는 양(used)과 상한(max). 읽는 쪽이 하나를 만들어 그 문서의 모든 표가 함께 쓴다 */
export interface Budget { used: number; readonly max: number }

/** 예산 없이 읽을 때(설치본 bcmap·시험) — 표 상한만 */
export const unlimitedBudget = (): Budget => ({ used: 0, max: Infinity });

export const newTable = (budget: Budget = unlimitedBudget()): CodeTable =>
  ({ vertical: false, codespace: [[], [], [], []], entries: new Map(), useName: null, count: 0, ranges: 0, budget });

/** 바이트 열(앞 n 바이트)을 큰 자리부터 읽은 수 */
export function bytesToInt(bytes: ArrayLike<number>, n = bytes.length): number {
  let v = 0;
  for (let i = 0; i < n; i++) v = v * 256 + (bytes[i] ?? 0);
  return v;
}

/** codespace 범위 하나(예산에서는 항목 하나로 센다). 범위 수가 MAX_CODESPACE_RANGES 를 넘으면 RangeError(그 표는 읽지 못한 것) */
export function addCodespace(t: CodeTable, bytes: number, lo: number, hi: number): void {
  if (++t.ranges > MAX_CODESPACE_RANGES) throw new RangeError("codespace 범위가 너무 많음");
  spend(t.budget, 1);
  if (bytes >= 1 && bytes <= 4) t.codespace[bytes - 1]!.push([lo, hi]);
}

/**
 * 예산에서 n 을 뺀다. 남은 것보다 많으면 빼지 않고 RangeError — 그 줄은 펼치지 않으므로 일이 생기지 않고, 그 표 하나만 읽지 못한 것이 된다.
 * 예산은 실제로 넣은 만큼만 줄어, 넘친 표 뒤에도 남은 예산에 드는 작은 표는 읽힌다(수정 4 — 수정 3 은 넘치면 예산을 바닥냈다).
 */
function spend(b: Budget, n: number): void {
  if (n > b.max - b.used) throw new RangeError("읽는 쪽의 항목 예산을 넘음");
  b.used += Math.max(0, n);
}

/** 항목 n 개를 넣기 전에 센다. MAX_TABLE_ENTRIES 나 남은 예산을 넘으면 RangeError(그 표는 읽지 못한 것) — 넘는 줄은 펼치지 않는다 */
function charge(t: CodeTable, n: number): void {
  if (n > MAX_TABLE_ENTRIES - t.count) throw new RangeError("CMap 항목이 너무 많음");
  spend(t.budget, n);
  t.count += Math.max(0, n);
}

export function setEntry(t: CodeTable, bytes: number, code: number, value: CodeValue): void {
  charge(t, 1);
  t.entries.set(codeKey(code, bytes), value);
}

export function addCidRange(t: CodeTable, bytes: number, lo: number, hi: number, cid: number): void {
  charge(t, hi - lo + 1);
  for (let c = lo; c <= hi; c++) t.entries.set(codeKey(c, bytes), cid + (c - lo));
}

/**
 * bfrange 의 끝 값 하나 꼴: 목적 바이트의 끝 바이트를 하나씩 올린다. 0xFF 를 넘으면 앞 바이트를 올리고 끝을 0 으로(PDF.js mapBfRange 와 같다).
 * 칸마다 목적값 길이의 글자열이 생기므로 목적값이 MAX_BF_RANGE_DST_BYTES 보다 길면 RangeError(그 표는 읽지 못한 것) — 8KB 목적값 × 65,536 칸이
 * 폰트 하나로 힙을 다 썼다(2026-12-21 실측).
 */
export function addBfRange(t: CodeTable, bytes: number, lo: number, hi: number, dstLow: string): void {
  if (dstLow.length > MAX_BF_RANGE_DST_BYTES) throw new RangeError("bfrange 목적값이 너무 김");
  charge(t, hi - lo + 1);
  if (dstLow.length === 0) return;
  const last = dstLow.length - 1;
  let dst = dstLow;
  for (let c = lo; c <= hi; c++) {
    t.entries.set(codeKey(c, bytes), dst);
    const next = dst.charCodeAt(last) + 1;
    dst = next > 0xff
      ? dst.substring(0, last - 1) + String.fromCharCode((dst.charCodeAt(last - 1) + 1) & 0xff) + "\x00"
      : dst.substring(0, last) + String.fromCharCode(next);
  }
}

/**
 * 데이터 바이트를 codespace 로 코드들로 나눈다(PDF.js CMap.readCharCode 와 같은 규칙: 지금 자리에서 1바이트 범위부터 길이를 늘려
 * 가며 처음 맞는 길이). 어느 길이에도 맞지 않으면 null — PDF.js 는 1바이트 코드 0 으로 넘어가지만 그 글자는 믿을 수 없다.
 */
export function splitCodes(codespace: readonly (readonly [number, number][])[], data: Uint8Array): CodeUnit[] | null {
  const out: CodeUnit[] = [];
  let i = 0;
  while (i < data.length) {
    let c = 0;
    let hit = 0;
    for (let n = 0; n < 4 && i + n < data.length; n++) {
      c = c * 256 + data[i + n]!;
      if (codespace[n]!.some(([lo, hi]) => c >= lo && c <= hi)) {
        hit = n + 1;
        break;
      }
    }
    if (hit === 0) return null;
    out.push({ code: c, bytes: hit });
    i += hit;
  }
  return out;
}

/** 코드를 바이트 열로(큰 자리부터) */
export function unitBytes(u: CodeUnit): Uint8Array {
  const out = new Uint8Array(u.bytes);
  let v = u.code;
  for (let i = u.bytes - 1; i >= 0; i--) {
    out[i] = v % 256;
    v = Math.floor(v / 256);
  }
  return out;
}

/** 코드 오름차순(같으면 바이트 수 오름차순) */
export const byCode = (a: CodeUnit, b: CodeUnit): number => a.code - b.code || a.bytes - b.bytes;
