// 그림 사전의 사실(5단계 B2 과제 1a — 가리기 논리가 없는 일반 부품). 풀기 전에 사전만으로 크기·깊이·성분 수·색 갈래·필터 겹을 읽고,
// 풀린 크기가 상한을 넘으면 풀지 않는다(GC18 — 사전의 Width·Height·입력 BitsPerComponent·성분 수로 셈한다).
// 성분 수 규칙: Gray 1·RGB 3·CMYK 4·CalGray 1·CalRGB 3·ICCBased /N(1·3·4 만)·Lab 3·Indexed 1·Separation 1·DeviceN 이름 수. Pattern 과 모르는 것은 unsupported.
import { PDFArray, PDFBool, PDFDict, PDFName, PDFNumber, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { MAX_IMAGE_DECODE_PIXELS } from "../core/limits.ts";
import { REDACT_DECODE_MAX_BYTES } from "../core/redact-limits.ts";
import type { ImageFamily } from "../core/redact-image-fill.ts";

export type { ImageFamily };
export interface ImageFacts {
  readonly width: number; readonly height: number;
  readonly bpc: 1 | 2 | 4 | 8 | 16;
  /**
   * 스텐실 1, Indexed 1. 색 공간 없는 JPX 는 imageFactsOf 단계에서 0(자리 값) — decodeImage 가 풀린 성분 수로 채운
   * DecodedImage.facts 를 쓰는 쪽은 본다(comps·family·decode 모두 채워져 있다)
   */
  readonly comps: number;
  /** 색 공간 없는 JPX 는 imageFactsOf 단계에서 자리 값 "rgb" — 위와 같이 DecodedImage.facts 를 본다 */
  readonly family: ImageFamily;
  /** 길이 2·comps, 없으면 갈래 기본값으로 채움(색 공간 없는 JPX 는 imageFactsOf 단계에서 사전 값 그대로 또는 빈 배열 — 위와 같다) */
  readonly decode: readonly number[];
  /** 필터 전체 이름, 차례대로(인라인 줄임말 펼치기는 부르는 쪽 몫) */
  readonly filters: readonly string[];
  readonly parms: readonly (PDFDict | undefined)[];
  /** Indexed 의 hival */
  readonly hival: number | null;
  /** JPX 는 없을 수 있다 */
  readonly hasColorSpace: boolean;
  /** 스트림인 것만(색 키 배열 /Mask 는 null) */
  readonly smask: PDFRef | null; readonly mask: PDFRef | null;
  readonly smaskInData: number;
  /** 색 키 /Mask 배열이 있는가(날값 범위라 깊이가 바뀌면 뜻이 바뀐다 — 5단계 B2 고침 1 I5) */
  readonly colorKeyMask: boolean;
}
export type FactsResult = { readonly ok: true; readonly facts: ImageFacts } | { readonly ok: false; readonly reason: "unsupported" | "too-large" };

const N = (s: string): PDFName => PDFName.of(s);
const UNSUPPORTED: FactsResult = Object.freeze({ ok: false, reason: "unsupported" });
const TOO_LARGE: FactsResult = Object.freeze({ ok: false, reason: "too-large" });
const DEPTHS: ReadonlySet<number> = new Set([1, 2, 4, 8, 16]);
const SIMPLE: ReadonlyMap<string, [ImageFamily, number]> = new Map([
  ["DeviceGray", ["gray", 1]], ["DeviceRGB", ["rgb", 3]], ["DeviceCMYK", ["cmyk", 4]], ["CalGray", ["gray", 1]], ["CalRGB", ["rgb", 3]],
]);
const ICC: ReadonlyMap<number, [ImageFamily, number]> = new Map([[1, ["gray", 1]], [3, ["rgb", 3]], [4, ["cmyk", 4]]]);

interface Space { readonly family: ImageFamily; readonly comps: number; readonly hival: number | null; readonly labRange?: readonly number[] }

const intOf = (ctx: PDFContext, v: PDFObject | undefined): number | null => {
  const o = ctx.lookup(v);
  return o instanceof PDFNumber && Number.isInteger(o.asNumber()) ? o.asNumber() : null;
};

/** 색 공간 값 → 갈래·성분 수. 이름은 장치 이름이거나 자원 이름(colorSpaces 로 한 번 더 푼다) */
function spaceOf(ctx: PDFContext, value: PDFObject | undefined, colorSpaces: PDFDict | undefined, depth = 0): Space | null {
  const v = ctx.lookup(value);
  if (v instanceof PDFName) {
    const simple = SIMPLE.get(v.decodeText());
    if (simple !== undefined) return { family: simple[0], comps: simple[1], hival: null };
    if (depth > 0 || colorSpaces === undefined || v === N("Pattern")) return null;
    return spaceOf(ctx, colorSpaces.get(v), undefined, depth + 1);
  }
  if (!(v instanceof PDFArray) || v.size() === 0) return null;
  const kind = ctx.lookup(v.get(0));
  if (!(kind instanceof PDFName)) return null;
  const name = kind.decodeText();
  const simple = SIMPLE.get(name);
  if (simple !== undefined) return { family: simple[0], comps: simple[1], hival: null };
  if (name === "ICCBased") {
    const s = ctx.lookup(v.get(1));
    const icc = s instanceof PDFStream ? ICC.get(intOf(ctx, s.dict.get(N("N"))) ?? -1) : undefined;
    return icc === undefined ? null : { family: icc[0], comps: icc[1], hival: null };
  }
  if (name === "Lab") return { family: "lab", comps: 3, hival: null, labRange: labRange(ctx, v) };
  if (name === "Separation") return { family: "separation", comps: 1, hival: null };
  if (name === "DeviceN") {
    const names = ctx.lookup(v.get(1));
    return names instanceof PDFArray && names.size() > 0 ? { family: "devicen", comps: names.size(), hival: null } : null;
  }
  if (name === "Indexed") {
    const hival = intOf(ctx, v.get(2));
    return hival === null || hival < 0 || hival > 255 ? null : { family: "indexed", comps: 1, hival };
  }
  return null;
}

/** Lab 의 /Range(a·b 범위, 기본 -100~100) */
function labRange(ctx: PDFContext, cs: PDFArray): readonly number[] {
  const d = ctx.lookup(cs.get(1));
  const r = d instanceof PDFDict ? numbers(ctx, d.get(N("Range"))) : null;
  return r !== null && r.length === 4 ? r : [-100, 100, -100, 100];
}

/** 수 배열(아니면 null) */
function numbers(ctx: PDFContext, value: PDFObject | undefined): number[] | null {
  const a = ctx.lookup(value);
  if (!(a instanceof PDFArray)) return null;
  const out: number[] = [];
  for (let i = 0; i < a.size(); i++) {
    const n = ctx.lookup(a.get(i));
    if (!(n instanceof PDFNumber)) return null;
    out.push(n.asNumber());
  }
  return out;
}

/** 갈래의 기본 /Decode */
function defaultDecode(space: Space, bpc: number): number[] {
  if (space.family === "indexed") return [0, 2 ** bpc - 1];
  if (space.family === "lab") return [0, 100, ...(space.labRange ?? [])];
  return Array.from({ length: space.comps * 2 }, (_, i) => i % 2);
}

/** /Filter 와 /DecodeParms → 이름 목록과 같은 자리의 사전(이름이 아닌 필터가 있으면 null) */
function filtersOf(ctx: PDFContext, dict: PDFDict): { filters: string[]; parms: (PDFDict | undefined)[] } | null {
  const f = ctx.lookup(dict.get(N("Filter")));
  const p = ctx.lookup(dict.get(N("DecodeParms")));
  if (f === undefined) return { filters: [], parms: [] };
  if (f instanceof PDFName) return { filters: [f.decodeText()], parms: [p instanceof PDFDict ? p : undefined] };
  if (!(f instanceof PDFArray)) return null;
  const filters: string[] = [];
  const parms: (PDFDict | undefined)[] = [];
  for (let i = 0; i < f.size(); i++) {
    const name = ctx.lookup(f.get(i));
    if (!(name instanceof PDFName)) return null;
    filters.push(name.decodeText());
    const one = p instanceof PDFArray ? ctx.lookup(p.get(i)) : undefined;
    parms.push(one instanceof PDFDict ? one : undefined);
  }
  return { filters, parms };
}

/** 스트림을 가리키는 참조만(색 키 배열·직접 객체는 null) */
function streamRef(ctx: PDFContext, v: PDFObject | undefined): PDFRef | null {
  return v instanceof PDFRef && ctx.lookup(v) instanceof PDFStream ? v : null;
}

/** 그림 사전의 사실. colorSpaces = 그리는 쪽·폼의 /ColorSpace 자원(인라인의 이름 색 공간을 푼다) */
export function imageFactsOf(ctx: PDFContext, dict: PDFDict, colorSpaces?: PDFDict): FactsResult {
  const width = intOf(ctx, dict.get(N("Width")));
  const height = intOf(ctx, dict.get(N("Height")));
  const layers = filtersOf(ctx, dict);
  if (width === null || height === null || width < 1 || height < 1 || layers === null) return UNSUPPORTED;
  const isJpx = layers.filters.at(-1) === "JPXDecode";
  const stencil = ctx.lookup(dict.get(N("ImageMask"))) === PDFBool.True;
  const rawBpc = intOf(ctx, dict.get(N("BitsPerComponent")));
  const bpc = stencil ? (rawBpc ?? 1) : (rawBpc ?? (isJpx ? 8 : -1));
  if (!DEPTHS.has(bpc) || (stencil && bpc !== 1)) return UNSUPPORTED;
  const csValue = dict.get(N("ColorSpace"));
  const hasColorSpace = !stencil && csValue !== undefined;
  const space: Space | null = stencil ? { family: "stencil", comps: 1, hival: null } : hasColorSpace ? spaceOf(ctx, csValue, colorSpaces) : null;
  if (space === null && !(isJpx && !hasColorSpace && !stencil)) return UNSUPPORTED;
  // JPX 출력은 사전 BPC 와 상관없이 성분당 8비트다(사전 BPC 를 1 로 속여 상한을 피하지 못하게). 색 공간 없는 JPX 는 성분 수를 모르므로
  // PDF.js 가 낼 수 있는 가장 큰 꼴(RGBA)로 셈한다
  const sizeComps = space?.comps ?? 4;
  const sizeBpc = isJpx ? 8 : bpc;
  if (width * height > MAX_IMAGE_DECODE_PIXELS || Math.ceil((width * sizeComps * sizeBpc) / 8) * height > REDACT_DECODE_MAX_BYTES) return TOO_LARGE;
  const given = numbers(ctx, dict.get(N("Decode")));
  let decode: number[];
  if (space === null) decode = given ?? [];
  else if (given === null) decode = defaultDecode(space, bpc);
  else if (given.length === space.comps * 2) decode = given;
  else return UNSUPPORTED;
  const smaskInData = intOf(ctx, dict.get(N("SMaskInData"))) ?? 0;
  const facts: ImageFacts = {
    width, height, bpc: bpc as ImageFacts["bpc"], comps: space?.comps ?? 0, family: space?.family ?? "rgb", decode,
    filters: layers.filters, parms: layers.parms, hival: space?.hival ?? null, hasColorSpace: space !== null && !stencil,
    smask: streamRef(ctx, dict.get(N("SMask"))), mask: streamRef(ctx, dict.get(N("Mask"))), smaskInData,
    colorKeyMask: ctx.lookup(dict.get(N("Mask"))) instanceof PDFArray,
  };
  return { ok: true, facts };
}
