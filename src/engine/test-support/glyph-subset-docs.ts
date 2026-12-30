// 시험 전용(4단계 C 과제 6): 등록한 글꼴에서 글자의 글리프 번호를 찾고, 옆 문서의 폰트 객체를 읽는다.
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { RegisteredFont } from "../font-registry.ts";

/** canonicalize 가 그 글자 하나로 정한 글리프 번호(등록소 얼굴에 fontkit 찾기를 부르지 않는다 — N4). 없으면 던진다 */
export function gidOf(font: RegisteredFont, ch: string): number {
  const cp = ch.codePointAt(0)!;
  for (const [id, cps] of font.canon) if (cps.length === 1 && cps[0] === cp) return id;
  throw new Error(`글리프 없음: ${ch}`);
}

/** 객체 안(사전·배열·스트림 사전)의 간접 참조 */
function refsIn(o: PDFObject | undefined, out: PDFRef[]): void {
  if (o instanceof PDFRef) out.push(o);
  else if (o instanceof PDFStream) refsIn(o.dict, out);
  else if (o instanceof PDFDict) for (const [, v] of o.entries()) refsIn(v, out);
  else if (o instanceof PDFArray) for (let i = 0; i < o.size(); i++) refsIn(o.get(i), out);
}

/** root 에서 닿는 간접 객체만 "번호 세대 R = 바이트" 로 이어 붙인 글(너비 우선 — 문서의 다른 객체·메타데이터는 들지 않는다) */
export function reachableBytes(ctx: PDFContext, root: PDFRef): string {
  const seen = new Set<string>();
  const queue = [root];
  let out = "";
  while (queue.length > 0) {
    const r = queue.shift()!;
    if (seen.has(r.tag)) continue;
    seen.add(r.tag);
    const o = ctx.lookup(r);
    if (o === undefined) continue;
    const buf = new Uint8Array(o.sizeInBytes());
    o.copyBytesInto(buf, 0);
    out += `${r.tag}=${Buffer.from(buf).toString("latin1")}\n`;
    const kids: PDFRef[] = [];
    refsIn(o, kids);
    queue.push(...kids);
  }
  return out;
}

/** Type0 사전의 자손 CIDFont 사전 */
export function descendantOf(ctx: PDFContext, fontRef: PDFRef): PDFDict {
  const type0 = ctx.lookup(fontRef, PDFDict);
  return ctx.lookup(type0.lookup(PDFName.of("DescendantFonts"), PDFArray).get(0), PDFDict);
}

/** 자손 /W 를 직접 읽은 CID → 폭(꼴 [첫 [w…]] 만 — pdf-lib 가 쓰는 꼴) */
export function widthTable(ctx: PDFContext, fontRef: PDFRef): Map<number, number> {
  const w = descendantOf(ctx, fontRef).lookup(PDFName.of("W"), PDFArray);
  const out = new Map<number, number>();
  for (let i = 0; i + 1 < w.size(); i += 2) {
    const first = (ctx.lookup(w.get(i)) as PDFNumber).asNumber();
    const ws = ctx.lookup(w.get(i + 1), PDFArray);
    for (let j = 0; j < ws.size(); j++) out.set(first + j, (ctx.lookup(ws.get(j)) as PDFNumber).asNumber());
  }
  return out;
}

/**
 * root 에서 JS 값 그래프(자기 속성 값·Map·Set·배열)를 따라 targets 중 하나(또는 그 ArrayBuffer 를 보는 배열)에 닿는가. 클로저 안은 보지 못한다.
 * 원형은 따라가지 않는다(클래스 원형은 모듈 전역이라 문서와 무관하다)
 */
export function reaches(root: unknown, targets: readonly object[], limit = 5_000_000): boolean {
  const want = new Set<unknown>(targets);
  const seen = new Set<object>();
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const v = stack.pop();
    if ((typeof v !== "object" && typeof v !== "function") || v === null) continue;
    if (want.has(v) || (ArrayBuffer.isView(v) && want.has(v.buffer))) return true;
    if (seen.has(v)) continue;
    seen.add(v);
    if (seen.size > limit) throw new Error("그래프가 너무 크다");
    if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) continue;
    if (v instanceof Map) for (const [k, x] of v) stack.push(k, x);
    else if (v instanceof Set) for (const x of v) stack.push(x);
    for (const k of Reflect.ownKeys(v)) {
      const d = Object.getOwnPropertyDescriptor(v, k);
      if (d !== undefined && "value" in d) stack.push(d.value);
    }
  }
  return false;
}

/** Type2 수(28 hi lo — −32768~32767) */
const int16 = (n: number): number[] => [28, (n >> 8) & 0xff, n & 0xff];

/**
 * 순환 없는 지수 서브루틴 사슬을 심은 CFF 글꼴 사본(4단계 C 과제 6 수정 1 — I2): 전역 서브루틴 depth 개가 저마다 다음 것을 두 번 부르고, 글리프 gid 의
 * charstring 이 첫 서브루틴을 부른다 — fontkit 은 깊이·횟수 상한 없이 되불러 2^depth 번 해석한다. 자리는 fontkit 이 푼 CFF 값(파일 처음부터 센 자리)
 * 그대로이고, 길이가 넉넉한 서브루틴의 앞을 덮어쓴다(return 뒤 바이트는 읽히지 않는다)
 */
export function cffSubrBomb(fk: { create(b: Uint8Array): unknown }, src: Uint8Array, gid: number, depth: number): Uint8Array {
  const out = src.slice();
  const cff = (fk.create(src.slice()) as Record<string, unknown>)["CFF "] as {
    globalSubrIndex: readonly { offset: number; length: number }[];
    topDict: { CharStrings: readonly { offset: number; length: number }[] };
  };
  const g = cff.globalSubrIndex;
  const bias = g.length < 1240 ? 107 : g.length < 33900 ? 1131 : 32768;
  const picks = g.map((s, i) => ({ ...s, i })).filter((s) => s.length >= 9).slice(0, depth + 1);
  if (picks.length < depth + 1) throw new Error("서브루틴이 모자람");
  const call = (k: number): number[] => [...int16(picks[k]!.i - bias), 29];
  picks.forEach((s, k) => out.set(k < depth ? [...call(k + 1), ...call(k + 1), 11] : [11], s.offset));
  const cs = cff.topDict.CharStrings[gid]!;
  if (cs.length < 5) throw new Error("charstring 이 짧음");
  out.set([...call(0), 14], cs.offset);
  return out;
}
