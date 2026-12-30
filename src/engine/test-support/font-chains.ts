// 엔진 시험 전용(4단계 B 최종 검토 C1): 윤곽 읽기에 지수 일을 시키는 작은 폰트 프로그램을 바이트로 짓는다 — 글꼴을 내려받지 않는다.
//  - ttfProgram: 표 넷(head·maxp·loca·glyf)짜리 TrueType. 글리프마다 점 n 개짜리 단순 글리프이거나 부품 번호 목록의 복합 글리프.
//  - cffProgram: 글리프 "a"(SID 66) 하나의 이름으로 짠 맨 CFF(Type1C). 글리프는 서브루틴 0 을 부르고, 서브루틴 i 는 i + 1 을 fan 번 부른다.
//  - 두 프로그램을 단 한 글자 쪽(Type0 + CIDFontType2 + /FontFile2 — 내용 <0000>, Type1 + /FontFile3 /Type1C — 내용 (a)).
// 제품 코드가 import 하지 않는다.
import { PDFDict, PDFName, type PDFContext } from "@cantoo/pdf-lib";
import { lineDoc, simpleFont, toUnicodeCMap, type0Font } from "./line-docs.ts";
import { withTables } from "./truetype-docs.ts";

const be16 = (v: number): number[] => [(v >> 8) & 0xff, v & 0xff];
const be32 = (v: number): number[] => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];

/** 단순 글리프(점 points 개 — 윤곽 하나, 짧은 양수 좌표) 또는 복합 글리프(부품 글리프 번호들, 바이트 이동 0. scale2x2 면 첫 부품에 2×2 배율 1.0) */
export type TtfGlyph = { readonly points: number } | { readonly parts: readonly number[]; readonly scale2x2?: boolean };

function glyphBytes(g: TtfGlyph): number[] {
  if ("points" in g) {
    const n = g.points;
    // 윤곽 1, 상자, 끝점 n − 1, 명령 0, 깃발(곡선 위·x·y 짧은 양수)·x·y 바이트
    return [...be16(1), 0, 0, 0, 0, 0, 100, 0, 100, ...be16(n - 1), 0, 0].concat(new Array<number>(n).fill(0x37), new Array<number>(2 * n).fill(1));
  }
  const out = [...be16(0xffff), 0, 0, 0, 0, 0, 100, 0, 100];
  g.parts.forEach((gid, i) => {
    const scaled = g.scale2x2 === true && i === 0;
    out.push(...be16((i < g.parts.length - 1 ? 0x20 : 0) | 0x02 | (scaled ? 0x80 : 0)), ...be16(gid), 0, 0);
    if (scaled) out.push(0x40, 0, 0, 0, 0, 0, 0x40, 0); // F2Dot14 1.0, 0, 0, 1.0
  });
  return out;
}

/** 표 넷짜리 TrueType(unitsPerEm 1000, 긴 loca) */
export function ttfProgram(glyphs: readonly TtfGlyph[]): Uint8Array {
  const glyf: number[] = [], loca: number[] = [];
  for (const g of glyphs) {
    loca.push(...be32(glyf.length));
    for (const b of glyphBytes(g)) glyf.push(b); // 큰 글리프는 펼쳐 넣으면 호출 스택을 넘는다
    while (glyf.length % 4 !== 0) glyf.push(0);
  }
  loca.push(...be32(glyf.length));
  const head = new Uint8Array(54);
  head.set([0, 1, 0, 0], 0);
  head.set([0x5f, 0x0f, 0x3c, 0xf5], 12);
  head.set(be16(1000), 18);
  head.set(be16(1), 50);
  const maxp = Uint8Array.from([0, 1, 0, 0, ...be16(glyphs.length), ...new Array(26).fill(0)]);
  return withTables(Uint8Array.from([0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), { head, maxp, loca: Uint8Array.from(loca), glyf: Uint8Array.from(glyf) });
}

/** 글리프 i 가 i + 1 을 fan 번 부르는 사슬(깊이 depth — 마지막은 점 하나) */
export const ttfChain = (depth: number, fan = 2): Uint8Array =>
  ttfProgram(Array.from({ length: depth }, (_, i): TtfGlyph => (i === depth - 1 ? { points: 1 } : { parts: new Array<number>(fan).fill(i + 1) })));

/** CFF INDEX(offSize 4) */
function cffIndex(items: readonly (readonly number[])[]): number[] {
  if (items.length === 0) return [0, 0];
  const out = [...be16(items.length), 4];
  let off = 1;
  out.push(...be32(off));
  for (const it of items) out.push(...be32((off += it.length)));
  for (const it of items) out.push(...it);
  return out;
}
const dictInt = (v: number): number[] => [29, ...be32(v)];
const csNum = (v: number): number[] => [28, ...be16(v & 0xffff)];

export interface CffChainOptions {
  /** 서브루틴 사슬의 깊이(서브루틴 수) */
  readonly depth: number;
  /** 서브루틴 하나가 다음 것을 부르는 번 */
  readonly fan: number;
  /** 전역 서브루틴(callgsubr)으로 짓는다(기본은 지역 Subrs — callsubr) */
  readonly global?: boolean;
  /** 마지막 서브루틴이 첫 서브루틴을 부른다(순환) */
  readonly cycle?: boolean;
  /** 글리프 a 의 charstring 을 이것으로 바꾼다(기본: 0 0 rmoveto, 서브루틴 0, endchar) */
  readonly glyph?: readonly number[];
}

/** charstring 의 수(shortint 28) */
export const csNumber = (v: number): number[] => [28, ...be16(v & 0xffff)];

/** 서브루틴 사슬 CFF: 글리프 a = "0 0 rmoveto, 서브루틴 0, endchar". 서브루틴 수 < 1240 이라 bias 107 */
export function cffProgram(o: CffChainOptions): Uint8Array {
  const call = o.global === true ? 29 : 10;
  const subrs = Array.from({ length: o.depth }, (_, i): number[] => {
    const next = i < o.depth - 1 ? i + 1 : o.cycle === true ? 0 : null;
    const body = next === null ? [...csNum(10), ...csNum(10), 5] : new Array(o.fan).fill(0).flatMap(() => [...csNum(next - 107), call]);
    return [...body, 11];
  });
  const glyph = o.glyph ?? [...csNum(0), ...csNum(0), 21, ...csNum(-107), call, 14];
  const header = [1, 0, 4, 4];
  const name = cffIndex([[...new TextEncoder().encode("Chain")]]);
  const charset = [0, ...be16(66)];
  const charStrings = cffIndex([[14], glyph]);
  const local = o.global === true ? cffIndex([]) : cffIndex(subrs);
  const global = o.global === true ? cffIndex(subrs) : cffIndex([]);
  const priv = [...dictInt(6), 19]; // Subrs: Private 사전 처음에서 6바이트 뒤(사전 자신의 길이)
  // 위 사전: charset(15)·CharStrings(17)·Private(18) — 자리는 정해진 길이(5바이트 정수)
  const topLen = 5 + 1 + 5 + 1 + 5 + 5 + 1;
  const base = header.length + name.length + (2 + 1 + 8 + topLen) + 2 + global.length; // + String INDEX(빈) + Global Subr INDEX
  const csAt = base, stringsAt = base + charset.length, privAt = stringsAt + charStrings.length;
  const top = [...dictInt(csAt), 15, ...dictInt(stringsAt), 17, ...dictInt(priv.length), ...dictInt(privAt), 18];
  return Uint8Array.from([...header, ...name, ...cffIndex([top]), 0, 0, ...global, ...charset, ...charStrings, ...priv, ...local]);
}

/** 기술자에 프로그램 스트림을 단다(/FontFile2 또는 /FontFile3 /Subtype /Type1C) */
function attach(ctx: PDFContext, key: "FontFile2" | "FontFile3", program: Uint8Array): void {
  for (const [, o] of ctx.enumerateIndirectObjects()) {
    if (o instanceof PDFDict && o.get(PDFName.of("Type"))?.toString() === "/FontDescriptor") {
      o.set(PDFName.of(key), ctx.register(ctx.stream(program, key === "FontFile3" ? { Subtype: "Type1C" } : {})));
    }
  }
}

/** Type0(Identity-H) + CIDFontType2 + /FontFile2 = program 으로 <0000>(글리프 0, ToUnicode "A") 한 글자를 찍은 쪽 */
export async function type0ProgramDoc(program: Uint8Array): Promise<Uint8Array> {
  const doc = await lineDoc(["BT /F1 20 Tf 100 700 Td <0000> Tj ET"], (c) => ({ F1: type0Font(c, { w: [0, [500]], toUnicode: toUnicodeCMap({ 0: "A" }, 2) }) }));
  attach(doc.context, "FontFile2", program);
  return doc.save({ useObjectStreams: false });
}

/** Type1 + /FontFile3 /Type1C = program 으로 (a) 한 글자를 찍은 쪽(WinAnsi — 코드 97 = 이름 a) */
export async function type1cProgramDoc(program: Uint8Array): Promise<Uint8Array> {
  const doc = await lineDoc(["BT /F1 20 Tf 100 700 Td (a) Tj ET"], (c) => ({ F1: simpleFont(c, { first: 97, last: 97, widths: [500] }) }));
  attach(doc.context, "FontFile3", program);
  return doc.save({ useObjectStreams: false });
}
