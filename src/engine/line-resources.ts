// 글자 해석(line-glyphs.ts)이 동기 함수이게, 쪽(과 그 쪽이 부르는 폼)의 자원을 미리 읽어 둔 ResourceView(4단계 A 과제 4).
// 폰트는 여기서 모두 읽어 둔다(FontReader 는 비동기 — CMap 받기). 폼의 내용 바이트는 부를 때 풀고 스트림마다 한 번만 푼다.
// 자원 사전마다 뷰를 하나만 만든다(같은 사전을 여러 폼이 나눠 써도, 폼이 서로를 불러 고리를 이뤄도 한 번) — 폰트 준비는 쪽에서
// 폼 FORM_DEPTH_LIMIT 단계까지(너비 우선 — 가장 얕은 자리에서 처음 만난다). 고리는 이 사전 단위 방문 기록으로 끊기고, 해석 쪽은
// 지금 펼치는 폼들로 고리를 알아본다.
// 폰트 읽기가 실패하거나(예산 바닥 포함) 사전이 깨졌으면 FontReader 가 trouble "broken" 폰트를 준다 — 여기서 던지지 않는다.
// pdf-lib 설치본(2.11.1) 확인: PDFDict.get·has·entries, PDFArray.size·get, PDFNumber.asNumber, PDFContext.lookup(es/core/objects/*.d.ts).
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { Matrix } from "../core/coords.ts";
import { decodeContentStream } from "./content-balance.ts";
import { ownResources, subdict } from "./build-resource-graph.ts";
import { DASH_ENTRIES_LIMIT, FORM_DEPTH_LIMIT } from "./line-limits.ts";
import { fontReaderContext, type FontReader, type LineFont } from "./line-font.ts";
import { lookupAs } from "./pdf-lookup.ts";
import { exact } from "./content-ops.ts";
import { readName } from "./content-lexer.ts";

export interface FormView { readonly bytes: Uint8Array; readonly matrix: Matrix; readonly res: ResourceView }
/** ExtGState 의 획 값(4단계 B 과제 2): 사전에 있는 키만. D 는 엔진이 다시 쓴 원문 `[3 2] 0` 꼴 */
export interface GsPaint { readonly LW?: number; readonly LJ?: number; readonly D?: string; readonly CA?: number; readonly ca?: number }
/** 이름 색 공간의 갈래(4단계 B 과제 2 — 채움 지문 → 색, 계획 D12) */
export type ColorSpaceKind = "gray" | "rgb" | "cmyk" | "pattern" | "other";
export interface ResourceView {
  font(name: string): LineFont | null;
  /** ExtGState 가 폰트를 정하는가(정하면 다음 Tf 까지 찍기는 글자를 내지 않는다) */
  gsSetsFont(name: string): boolean;
  form(name: string): FormView | null;
  /** 표시 내용의 속성(이름으로 가리킨 것)에 /ActualText·/Alt·/E 가 있는가 */
  propsMarked(name: string): boolean;
  /** ExtGState 의 LW·LJ·D·CA·ca. 이름을 찾지 못했거나 그 키가 없으면 {}, 값을 읽지 못하면 "unknown" */
  gsPaint(name: string): GsPaint | "unknown";
  /**
   * 색 공간 이름(지문 원문에서 앞 빗금만 뗀 것 — PDFName.of 가 #xx 를 푼다: 자원 사전의 열쇠를 읽은 규칙과 같다)의 갈래.
   * DeviceGray·DeviceRGB·DeviceCMYK·Pattern 자체면 자원을 보지 않는다
   */
  colorSpaceKind(name: string): ColorSpaceKind;
}

const MARK_KEYS = ["ActualText", "Alt", "E"].map((k) => PDFName.of(k));
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** 사전에 /ActualText·/Alt·/E 중 하나가 있는가 */
export const dictMarked = (d: PDFDict | undefined): boolean => d !== undefined && MARK_KEYS.some((k) => d.has(k));

const N = (k: string): PDFName => PDFName.of(k);
const GS_NUMBERS = ["LW", "LJ", "CA", "ca"] as const;

/** 유한한 수 객체면 그 값 */
function finiteNumber(ctx: PDFContext, o: PDFObject | undefined): number | null {
  const v = ctx.lookup(o);
  return v instanceof PDFNumber && Number.isFinite(v.asNumber()) ? v.asNumber() : null;
}

/** /D [[수…] 위상] → "[수 …] 위상"(exact). 꼴이 틀리면 null */
function dashOf(ctx: PDFContext, raw: PDFObject): string | null {
  const d = lookupAs(ctx, raw, PDFArray);
  const arr = d !== undefined && d.size() === 2 ? lookupAs(ctx, d.get(0), PDFArray) : undefined;
  const phase = d === undefined ? null : finiteNumber(ctx, d.get(1));
  if (arr === undefined || phase === null || arr.size() > DASH_ENTRIES_LIMIT) return null;
  const nums: string[] = [];
  for (let i = 0; i < arr.size(); i++) {
    const v = finiteNumber(ctx, arr.get(i));
    if (v === null) return null;
    nums.push(exact(v));
  }
  return `[${nums.join(" ")}] ${exact(phase)}`;
}

/** ExtGState 사전의 획 값. 다섯 키 가운데 있는 것의 값을 하나라도 읽지 못하면 "unknown"(설치본 PDF.js 는 수가 아닌 LW 를 건너뛰지만 엔진은 모름으로 둔다) */
function readGsPaint(ctx: PDFContext, gs: PDFDict): GsPaint | "unknown" {
  const out: { -readonly [K in keyof GsPaint]: GsPaint[K] } = {};
  for (const key of GS_NUMBERS) {
    const raw = gs.get(N(key));
    if (raw === undefined) continue;
    const v = finiteNumber(ctx, raw);
    if (v === null) return "unknown";
    out[key] = v;
  }
  const rawDash = gs.get(N("D"));
  if (rawDash !== undefined) {
    const d = dashOf(ctx, rawDash);
    if (d === null) return "unknown";
    out.D = d;
  }
  return out;
}

/** 이름 자체로 정해지는 색 공간(자원을 보지 않는다 — 설치본 PDF.js ColorSpaceUtils #parse 의 이름 갈래) */
const DEVICE_SPACES: ReadonlyMap<PDFName, ColorSpaceKind> = new Map([
  [N("DeviceGray"), "gray"], [N("DeviceRGB"), "rgb"], [N("DeviceCMYK"), "cmyk"], [N("Pattern"), "pattern"],
]);
/** 내용에서 푼 이름 글 → 장치 색 공간 */
const DEVICE_SPACE_NAMES: ReadonlyMap<string, ColorSpaceKind> = new Map([["DeviceGray", "gray"], ["DeviceRGB", "rgb"], ["DeviceCMYK", "cmyk"], ["Pattern", "pattern"]]);
/** 찾지 못한 gs(바꾸지 않음) */
const NO_GS_PAINT: GsPaint = Object.freeze({});
/** latin1 글 → 바이트(지문 원문은 latin1 로 읽은 바이트다) */
const latin1Bytes = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

/** 배열 색 공간 [/갈래 …] 의 갈래(ICCBased 는 따로) */
const ARRAY_SPACES: ReadonlyMap<PDFName, ColorSpaceKind> = new Map([
  ...DEVICE_SPACES, [N("CalGray"), "gray"], [N("CalRGB"), "rgb"],
]);
const ICC_COMPONENTS: ReadonlyMap<number, ColorSpaceKind> = new Map([[1, "gray"], [3, "rgb"], [4, "cmyk"]]);

/** 자원 /ColorSpace 의 값 → 갈래. 이름 값은 장치 이름·Pattern 만, 배열은 첫 원소의 갈래(ICCBased 는 스트림의 /N). 그 밖(Separation·DeviceN·Indexed·Lab·모름)은 other */
function spaceKind(ctx: PDFContext, value: PDFObject | undefined): ColorSpaceKind {
  const v = ctx.lookup(value);
  if (v instanceof PDFName) return DEVICE_SPACES.get(v) ?? "other";
  if (!(v instanceof PDFArray) || v.size() === 0) return "other";
  const family = ctx.lookup(v.get(0));
  if (!(family instanceof PDFName)) return "other";
  if (family !== N("ICCBased")) return ARRAY_SPACES.get(family) ?? "other";
  const s = v.size() > 1 ? lookupAs(ctx, v.get(1), PDFStream) : undefined;
  const n = s === undefined ? null : finiteNumber(ctx, s.dict.get(N("N")));
  return n === null ? "other" : (ICC_COMPONENTS.get(n) ?? "other");
}

/** 폼의 /Matrix: 수 여섯이 아니면(없음 포함) 단위 행렬 — 설치본 PDF.js 와 같다(lookupMatrix(…, null) 이면 변환 없이 그린다, 검토 m3) */
function formMatrix(ctx: PDFContext, s: PDFStream): Matrix {
  const a = lookupAs(ctx, s.dict.get(PDFName.of("Matrix")), PDFArray);
  if (a === undefined || a.size() !== 6) return IDENTITY;
  const out: number[] = [];
  for (let i = 0; i < 6; i++) {
    const v = ctx.lookup(a.get(i));
    if (!(v instanceof PDFNumber) || !Number.isFinite(v.asNumber())) return IDENTITY;
    out.push(v.asNumber());
  }
  return out as unknown as Matrix;
}

/** 스트림 하나를 푸는 함수(넘거나 풀지 못하면 던진다). 기본은 decodeContentStream */
export type StreamDecoder = (s: PDFStream) => Uint8Array;

/** 문서 안에서 자원 사전마다 뷰 하나, 폼 스트림마다 풀린 바이트 하나 */
class Views {
  readonly byDict = new Map<PDFDict | undefined, View>();
  readonly bytes = new Map<PDFStream, Uint8Array | null>();
  readonly ctx: PDFContext;
  private readonly decode: StreamDecoder;
  constructor(ctx: PDFContext, decode: StreamDecoder) {
    this.ctx = ctx;
    this.decode = decode;
  }

  view(res: PDFDict | undefined): View {
    let v = this.byDict.get(res);
    if (v === undefined) this.byDict.set(res, (v = new View(this, res)));
    return v;
  }

  decoded(s: PDFStream): Uint8Array | null {
    if (!this.bytes.has(s)) {
      let b: Uint8Array | null;
      try {
        b = this.decode(s);
      } catch {
        b = null; // 풀지 못한 폼은 부르지 않는다(폼은 q…Q 로 감싸여 쪽의 글자 자리에 닿지 않는다)
      }
      this.bytes.set(s, b);
    }
    return this.bytes.get(s) ?? null;
  }
}

/** 폼 뷰 → 그 폼 스트림(해석 쪽이 지금 펼치는 폼으로 고리를 알아보는 열쇠 — 같은 스트림을 다른 자원으로 불러도 같은 폼이다) */
const sources = new WeakMap<FormView, PDFStream>();
export const formSource = (v: FormView): object | undefined => sources.get(v);

class View implements ResourceView {
  readonly fonts = new Map<string, LineFont>();
  /** 스트림마다 한 번 만든 폼 뷰(같은 이름을 거듭 불러도 같은 객체) */
  private readonly forms = new Map<PDFStream, FormView | null>();
  /** 이름마다 한 번 읽은 gs 획 값(수정 1 — 내용의 gs 수만큼 사전을 다시 훑지 않게. 같은 이름이면 같은 객체). 사전에서 찾은 이름만 남긴다 */
  private readonly gsPaints = new Map<string, GsPaint | "unknown">();
  private readonly all: Views;
  readonly res: PDFDict | undefined;
  constructor(all: Views, res: PDFDict | undefined) {
    this.all = all;
    this.res = res;
  }

  font(name: string): LineFont | null {
    return this.fonts.get(name) ?? null;
  }
  gsSetsFont(name: string): boolean {
    const gs = lookupAs(this.all.ctx, subdict(this.all.ctx, this.res, "ExtGState")?.get(PDFName.of(name)), PDFDict);
    return gs?.has(PDFName.of("Font")) ?? false;
  }
  /** 이름이 가리키는 폼 스트림(그림 등 폼이 아니면 undefined) */
  formStream(name: string): PDFStream | undefined {
    const s = lookupAs(this.all.ctx, subdict(this.all.ctx, this.res, "XObject")?.get(PDFName.of(name)), PDFStream);
    return s !== undefined && s.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Form") ? s : undefined;
  }
  /** 폼이 쓰는 자원: 자기 /Resources 가 사전이면 그것, 아니면(없음 포함) 부르는 쪽의 것(설치본 PDF.js 와 같다, 검토 m3) */
  formResources(s: PDFStream): PDFDict | undefined {
    return ownResources(this.all.ctx, s) ?? this.res;
  }
  form(name: string): FormView | null {
    const s = this.formStream(name);
    if (s === undefined) return null;
    if (!this.forms.has(s)) {
      const bytes = this.all.decoded(s);
      const v = bytes === null ? null : { bytes, matrix: formMatrix(this.all.ctx, s), res: this.all.view(this.formResources(s)) };
      if (v !== null) sources.set(v, s);
      this.forms.set(s, v);
    }
    return this.forms.get(s) ?? null;
  }
  gsPaint(name: string): GsPaint | "unknown" {
    let p = this.gsPaints.get(name);
    if (p === undefined) {
      const gs = lookupAs(this.all.ctx, subdict(this.all.ctx, this.res, "ExtGState")?.get(PDFName.of(name)), PDFDict);
      // 찾지 못한 이름은 메모하지 않는다 — 찾기는 O(1) 이고, 남기면 메모가 사전 크기가 아니라 내용의 서로 다른 이름 수만큼 자란다(과제 2 재검토 m1)
      if (gs === undefined) return NO_GS_PAINT;
      p = readGsPaint(this.all.ctx, gs);
      this.gsPaints.set(name, p);
    }
    return p;
  }
  colorSpaceKind(name: string): ColorSpaceKind {
    // 원문을 내용 렉서(readName — PDF.js Lexer.getName 처럼 대소문자 없는 #xx 한 번)로 풀고, 장치 이름은 그 글로 견준다(PDF.js #parse).
    // 자원 열쇠는 그 글을 PDFName.of 에 넘겨 찾는다 — pdf-lib 파서가 열쇠를 PDFName.of(decodePdfNameEscapes(원문)) 로 만든 길과 같다(gs·폰트와 같은 셈)
    const decoded = readName({ bytes: latin1Bytes(`/${name}`), pos: 0 });
    return DEVICE_SPACE_NAMES.get(decoded) ?? spaceKind(this.all.ctx, lookupAs(this.all.ctx, this.res?.get(N("ColorSpace")), PDFDict)?.get(PDFName.of(decoded)));
  }
  propsMarked(name: string): boolean {
    const props = lookupAs(this.all.ctx, this.res?.get(PDFName.of("Properties")), PDFDict);
    return dictMarked(lookupAs(this.all.ctx, props?.get(PDFName.of(name)), PDFDict));
  }
}

/** 뷰의 폰트를 모두 읽는다 */
async function loadFonts(all: Views, v: View, reader: FontReader): Promise<void> {
  const fonts = subdict(all.ctx, v.res, "Font");
  if (fonts === undefined) return;
  for (const [key, raw] of fonts.entries()) v.fonts.set(key.decodeText(), await reader.read(raw as PDFObject));
}

/**
 * 쪽(또는 폼)의 자원을 읽어 폰트를 미리 준비한다(폼 안의 자원까지 — 깊이 FORM_DEPTH_LIMIT, 되돌아오는 고리는 끊는다).
 * decode 를 넘기면 폼 스트림을 그것으로 푼다(찍힌 글자 집합이 문서 단위로 한 번만 풀고 푼 양을 세게 — 과제 6 수정 1). 기본은 decodeContentStream.
 * 자원 사전이나 리더가 ctx 와 다른 문서의 것이면 던진다(프로그래밍 오류 — 다른 문서의 폰트를 이 문서의 이름으로 읽지 않게, 과제 6 수정 1)
 */
export async function resourceView(ctx: PDFContext, resources: PDFDict | undefined, reader: FontReader, decode: StreamDecoder = decodeContentStream): Promise<ResourceView> {
  const readerCtx = fontReaderContext(reader);
  if ((resources !== undefined && resources.context !== ctx) || (readerCtx !== null && readerCtx !== ctx)) throw new Error("다른 문서의 자원·폰트 리더");
  const all = new Views(ctx, decode);
  const root = all.view(resources);
  const seen = new Set<View>([root]);
  let level: View[] = [root];
  for (let depth = 0; depth <= FORM_DEPTH_LIMIT && level.length > 0; depth++) {
    const next: View[] = [];
    for (const v of level) {
      await loadFonts(all, v, reader);
      if (depth === FORM_DEPTH_LIMIT) continue;
      const xobjects = subdict(ctx, v.res, "XObject");
      for (const [key] of xobjects?.entries() ?? []) {
        const s = v.formStream(key.decodeText());
        if (s === undefined) continue;
        const child = all.view(v.formResources(s));
        if (!seen.has(child)) {
          seen.add(child);
          next.push(child);
        }
      }
    }
    level = next;
  }
  return root;
}
