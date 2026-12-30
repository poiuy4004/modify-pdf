// CFF 글리프의 문(4단계 B 최종 검토 C1): fontkit 에 윤곽을 묻기 전에 Type2 charstring 을 우리가 훑어 callsubr·callgsubr 를 따라간다.
// 설치본 @cantoo/fontkit 2.0.12 src/glyph/CFFGlyph.js _getPath 확인(이 훑기는 그 해석기의 피연산자 스택만 그대로 따라 한다 — 좌표는 셈하지 않는다):
//  - 읽는 바이트: CharStrings[id] 의 {offset, length}(스트림 처음부터 센 자리), 지역 Subrs = privateDictForGlyph(id).Subrs 에서 {offset, length}
//    꼴만 거른 배열(그래서 번호가 당겨질 수 있다), 전역 = globalSubrIndex(거르지 않고 부를 때 꼴을 본다). bias 는 개수로(107·1131·32768).
//  - 스택은 연산 뒤에 비우지 않는다 — 연산마다 꺼내는 수가 스택 길이로만 정해진다(좌표에 따라 갈리지 않는다). 폭(width)은 처음 한 번만 꺼낸다.
//  - callsubr: 꼭대기를 꺼내 + bias 한 번호의 서브루틴을 깊이·횟수 상한 없이 되부른다. return(11)은 지금 부름을 끝낸다(CFF 1). endchar 는 끝내지 않는다.
//  - 스택에서 꺼낸 값이 undefined 면 던진다(빈 스택). 모르는 연산자·vsindex·blend(CFF 1)도 던진다.
// 우리가 따라 하지 않는 것은 확실하지 않음(모름)으로 둔다: seac(endchar 앞 피연산자 넷 이상 — 다른 글리프 둘을 그리고, 이름 찾기가 글리프 수에 비례),
// random(값을 알 수 없다), roll(스택 밖 자리까지 옮긴다 — 일이 피연산자에 비례), 스택이 CFF_STACK_LIMIT 를 넘음, 부름 깊이가 CFF_SUBR_DEPTH_LIMIT 를
// 넘음, 파일 밖 읽기. 일 = 훑은 연산자·수(되부름 포함) + 글리프마다 fontkit 이 지역 Subrs 를 거르는 일(개수/SUBRS_PER_UNIT).
import type { Font as FontkitFont } from "@cantoo/fontkit";
import { Unsure, type FontWork, type GlyphGate } from "./line-font-gate.ts";
import { CFF_STACK_LIMIT, CFF_SUBR_DEPTH_LIMIT, GLYPH_WORK_LIMIT } from "./line-font-limits.ts";

interface CharString { readonly offset: number; readonly length: number }
interface CffTables {
  readonly buf: Uint8Array;
  readonly charStrings: readonly unknown[];
  readonly gsubrs: readonly unknown[];
  privateDictForGlyph(gid: number): unknown;
}

/** 거르기 비교는 연산자 하나 훑기보다 싸다 — 이만큼을 일 1 로 센다 */
const SUBRS_PER_UNIT = 16;

const isCharString = (v: unknown): v is CharString =>
  typeof v === "object" && v !== null && typeof (v as CharString).offset === "number" && typeof (v as CharString).length === "number";
const bias = (n: number): number => (n < 1240 ? 107 : n < 33900 ? 1131 : 32768);

/** fontkit 이 쓰는 CFF 값(꼴이 맞지 않으면 null — 그 폰트의 글리프는 모두 모름) */
function tablesOf(font: FontkitFont): CffTables | null {
  try {
    const c = (font as unknown as Record<string, unknown>)["CFF "] as
      | { stream?: { buffer?: unknown }; topDict?: { CharStrings?: unknown }; globalSubrIndex?: unknown; privateDictForGlyph?: unknown; version?: unknown }
      | undefined;
    const buf = c?.stream?.buffer, cs = c?.topDict?.CharStrings, g = c?.globalSubrIndex ?? [];
    if (c === undefined || !(buf instanceof Uint8Array) || !Array.isArray(cs) || !Array.isArray(g) || typeof c.privateDictForGlyph !== "function") return null;
    if (typeof c.version === "number" && c.version >= 2) return null;
    const priv = c.privateDictForGlyph as (n: number) => unknown;
    // fontkit 이 FDSelect 를 읽다 던지면 fontkit 의 윤곽 읽기도 던진다 — 모름
    const privateDictForGlyph = (gid: number): unknown => {
      try {
        return priv.call(c, gid);
      } catch {
        throw new Unsure();
      }
    };
    return { buf, charStrings: cs, gsubrs: g, privateDictForGlyph };
  } catch {
    return null;
  }
}

/** 글리프 하나의 훑기 상태(fontkit 해석기의 stack·trans·width·nStems 와 같다) */
class Skim {
  readonly stack: (number | undefined)[] = [];
  readonly trans: (number | undefined)[] = [];
  width = false;
  nStems = 0;
  steps = 0;
  depth = 0;
  shift(): number {
    const v = this.stack.shift();
    if (v === undefined) throw new Unsure();
    return v;
  }
  pop(): number {
    const v = this.stack.pop();
    if (v === undefined) throw new Unsure();
    return v;
  }
  push(...vs: (number | undefined)[]): void {
    this.stack.push(...vs);
    if (this.stack.length > CFF_STACK_LIMIT) throw new Unsure();
  }
  shiftN(n: number): void {
    for (let i = 0; i < n; i++) this.shift();
  }
  checkWidth(): void {
    if (!this.width) {
      this.shift();
      this.width = true;
    }
  }
  parseStems(): void {
    if (this.stack.length % 2 !== 0) this.checkWidth();
    this.nStems += this.stack.length >> 1;
    this.stack.length = 0;
  }
}

/** 그리기 연산자(1~31, 12 빼고)가 스택에서 꺼내는 일 — fontkit 의 꺼냄 차례와 같다. 서브루틴·return·endchar·hintmask·shortint 는 따로 */
const DRAW: ReadonlyMap<number, (s: Skim) => void> = new Map<number, (s: Skim) => void>([
  ...[1, 3, 18, 23].map((op) => [op, (s: Skim) => s.parseStems()] as const),
  [4, (s) => { if (s.stack.length > 1) s.checkWidth(); s.shiftN(1); }],
  [5, (s) => { while (s.stack.length >= 2) s.shiftN(2); }],
  ...[6, 7].map((op) => [op, (s: Skim) => { while (s.stack.length >= 1) s.shiftN(1); }] as const),
  [8, (s) => { while (s.stack.length > 0) s.shiftN(6); }],
  [21, (s) => { if (s.stack.length > 2) s.checkWidth(); s.shiftN(2); }],
  [22, (s) => { if (s.stack.length > 1) s.checkWidth(); s.shiftN(1); }],
  [24, (s) => { while (s.stack.length >= 8) s.shiftN(6); s.shiftN(2); }],
  [25, (s) => { while (s.stack.length >= 8) s.shiftN(2); s.shiftN(6); }],
  ...[26, 27].map((op) => [op, (s: Skim) => { if (s.stack.length % 2) s.shiftN(1); while (s.stack.length >= 4) s.shiftN(4); }] as const),
  ...[30, 31].map((op) => [op, (s: Skim) => { while (s.stack.length >= 4) { s.shiftN(4); if (s.stack.length === 1) s.shiftN(1); } }] as const),
]);

/** 12 뒤 연산자 — 값을 셈하는 것은 fontkit 과 같은 JS 식으로(서브루틴 번호가 셈한 값일 수 있다). random·roll 은 없다(모름) */
const ESCAPE: ReadonlyMap<number, (s: Skim) => void> = new Map<number, (s: Skim) => void>([
  [3, (s) => { const a = s.pop(), b = s.pop(); s.push(a && b ? 1 : 0); }],
  [4, (s) => { const a = s.pop(), b = s.pop(); s.push(a || b ? 1 : 0); }],
  [5, (s) => s.push(s.pop() ? 0 : 1)],
  [9, (s) => s.push(Math.abs(s.pop()))],
  [10, (s) => { const a = s.pop(), b = s.pop(); s.push(a + b); }],
  [11, (s) => { const a = s.pop(), b = s.pop(); s.push(a - b); }],
  [12, (s) => { const a = s.pop(), b = s.pop(); s.push(a / b); }],
  [14, (s) => s.push(-s.pop())],
  [15, (s) => { const a = s.pop(), b = s.pop(); s.push(a === b ? 1 : 0); }],
  [18, (s) => void s.pop()],
  [20, (s) => { const val = s.pop(), idx = s.pop(); s.trans[idx] = val; }],
  [21, (s) => s.push(s.trans[s.pop()] || 0)],
  [22, (s) => { const s1 = s.pop(), s2 = s.pop(), v1 = s.pop(), v2 = s.pop(); s.push(v1 <= v2 ? s1 : s2); }],
  [24, (s) => { const a = s.pop(), b = s.pop(); s.push(a * b); }],
  [26, (s) => s.push(Math.sqrt(s.pop()))],
  [27, (s) => { const a = s.pop(); s.push(a, a); }],
  [28, (s) => { const a = s.pop(), b = s.pop(); s.push(b, a); }],
  [29, (s) => { let idx = s.pop(); if (idx < 0) idx = 0; else if (idx > s.stack.length - 1) idx = s.stack.length - 1; s.push(s.stack[idx]); }],
  [34, (s) => s.shiftN(7)],
  [35, (s) => s.shiftN(13)],
  [36, (s) => s.shiftN(9)],
  [37, (s) => s.shiftN(11)],
]);

/** 글리프 하나를 훑는다: fontkit 의 parse 와 같은 차례로 바이트를 읽고, 일(훑은 연산자·수)을 센다 */
class Scanner {
  private readonly t: CffTables;
  private readonly budget: FontWork;
  private readonly locals = new WeakMap<object, CharString[]>();
  constructor(t: CffTables, budget: FontWork) {
    this.t = t;
    this.budget = budget;
  }

  /** 글리프의 fontkit 일(확실하지 않으면 Unsure) */
  walk(gid: number): number {
    const str = this.t.charStrings[gid];
    if (!isCharString(str)) return 1; // fontkit 은 빈 경로
    const subrs = this.localSubrs(this.t.privateDictForGlyph(gid));
    const s = new Skim();
    try {
      this.parse(s, str.offset, str.offset + str.length, subrs);
    } finally {
      this.budget.spend(s.steps); // 걷기 일은 성공·실패와 무관하게 뺀다
    }
    return 1 + s.steps + Math.ceil(subrs.length / SUBRS_PER_UNIT);
  }

  /** fontkit 이 글리프마다 거르는 지역 Subrs(사전마다 한 번만 거른다) */
  private localSubrs(priv: unknown): CharString[] {
    const list = typeof priv === "object" && priv !== null ? (priv as { Subrs?: unknown }).Subrs : undefined;
    if (!Array.isArray(list)) return [];
    let hit = this.locals.get(list);
    if (hit === undefined) this.locals.set(list, (hit = list.filter(isCharString)));
    return hit;
  }

  private u8(p: number): number {
    if (!(p >= 0 && p < this.t.buf.length)) throw new Unsure();
    return this.t.buf[p]!;
  }

  /** [pos, end) 를 훑는다. 돌려준 값: return(11)으로 끝났는가가 아니라 다음 자리 — 부른 쪽은 자기 자리로 돌아간다 */
  private parse(s: Skim, pos: number, end: number, subrs: readonly CharString[]): void {
    while (pos < end) {
      if (++s.steps > GLYPH_WORK_LIMIT) throw new Unsure();
      const op = this.u8(pos++);
      if (op >= 32) pos = this.number(s, op, pos);
      else if (op === 11) return;
      else pos = this.operator(s, op, pos, subrs);
    }
  }

  /** 수 피연산자(32~255) — 다음 자리 */
  private number(s: Skim, op: number, pos: number): number {
    if (op < 247) return s.push(op - 139), pos;
    if (op < 251) return s.push((op - 247) * 256 + this.u8(pos) + 108), pos + 1;
    if (op < 255) return s.push(-(op - 251) * 256 - this.u8(pos) - 108), pos + 1;
    const v = (this.u8(pos) << 24) | (this.u8(pos + 1) << 16) | (this.u8(pos + 2) << 8) | this.u8(pos + 3);
    return s.push(v / 65536), pos + 4;
  }

  /** 연산자(0~31, 11 빼고) — 다음 자리 */
  private operator(s: Skim, op: number, pos: number, subrs: readonly CharString[]): number {
    const draw = DRAW.get(op);
    if (draw !== undefined) return draw(s), pos;
    switch (op) {
      case 10: case 29: return this.call(s, op === 10 ? subrs : this.t.gsubrs, subrs), pos;
      case 14:
        if (s.stack.length >= 4) throw new Unsure(); // seac
        if (s.stack.length > 0) s.checkWidth();
        return pos;
      case 19: case 20: return s.parseStems(), pos + ((s.nStems + 7) >> 3);
      case 28: return s.push(((this.u8(pos) << 24) | (this.u8(pos + 1) << 16)) >> 16), pos + 2;
      case 12: {
        const f = ESCAPE.get(this.u8(pos));
        if (f === undefined) throw new Unsure(); // fontkit 이 던지는 연산자·random·roll
        return f(s), pos + 1;
      }
      default: throw new Unsure(); // fontkit 이 던지는 연산자(0·2·9·13·17, CFF 1 의 vsindex·blend)
    }
  }

  /** callsubr·callgsubr: 꼭대기 + bias 번호의 서브루틴(없거나 꼴이 아니면 fontkit 처럼 건너뜀) */
  private call(s: Skim, list: readonly unknown[], subrs: readonly CharString[]): void {
    const subr = list[s.pop() + bias(list.length)];
    if (!isCharString(subr)) return;
    if (++s.depth > CFF_SUBR_DEPTH_LIMIT) throw new Unsure();
    this.parse(s, subr.offset, subr.offset + subr.length, subrs);
    s.depth--;
  }
}

/** CFF 폰트의 문(fontkit 의 CFF 값을 읽지 못하면 null — 그 폰트의 글리프는 모두 모름) */
export function cffGate(font: FontkitFont, budget: FontWork): GlyphGate | null {
  const t = tablesOf(font);
  if (t === null) return null;
  const scanner = new Scanner(t, budget);
  return budget.gate((gid) => scanner.walk(gid));
}
