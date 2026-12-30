// 폰트 읽기(4단계 A 부품 2의 앞부분): 폰트 사전 → LineFont(코드 ↔ 글자, 폭, 내장 여부). 사전마다 한 번 읽는다.
// 원칙: 틀리게 읽느니 못 읽는다고 한다 — 근거가 없으면 null·[]·trouble 을 낸다. 어느 함수도 문서가 깨졌다고 던지지 않는다.
// 단순 폰트(Type1·TrueType·Type3)는 line-font-simple.ts, 합성 폰트(Type0)는 line-font-type0.ts, 공용 도우미는 line-font-dict.ts.
// pdf-lib 설치본(2.11.1) 확인: PDFContext.lookup(값이 없거나 참조가 비면 undefined), PDFRef.toString() = "번호 세대 R"
// (es/core/objects/PDFRef.js 의 tag).
import { PDFArray, PDFDict, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import type { CMap, CMapLoader, CodeUnit } from "./line-cmap.ts";
import { isCMapName, loadNamedCMap } from "./line-cmap.ts";
import { loadNamedToUnicode, type ToUnicode } from "./line-tounicode.ts";
import { MAX_CMAP_NAMES, MAX_READER_DECODED_BYTES, MAX_READER_ENTRIES, MAX_READER_GLYPH_WORK, MAX_READER_PROGRAM_BYTES } from "./line-font-limits.ts";
import { brokenFont, nameOf, readToUnicodeState, type FontLoaders, type FontkitModule, type ReaderWork } from "./line-font-dict.ts";
import type { InkBox } from "./line-font-ink.ts";
import { readSimpleFont } from "./line-font-simple.ts";
import { readType0Font } from "./line-font-type0.ts";
import { readFontBBox } from "./font-bbox.ts";

export type FontTrouble = "broken" | "cmap-unavailable" | "type3-matrix";
export interface LineFont {
  /** 사전의 신원: 간접 객체면 "12 0 R", 직접 사전이면 "direct:<읽은 차례>" */
  readonly id: string;
  readonly kind: "simple" | "type0" | "type3";
  /** /BaseFont 에서 부분 집합 꼬리표(^[A-Z]{6}\+)를 뺀 이름. 없으면 "" */
  readonly baseName: string;
  /** 폰트 프로그램(/FontFile·/FontFile2·/FontFile3)이 들어 있다. Type 3 은 늘 true */
  readonly embedded: boolean;
  readonly vertical: boolean;
  /** 이 폰트를 믿고 읽을 수 없는 까닭(그 글자들은 믿을 수 없음 표시를 받는다) */
  readonly trouble: FontTrouble | null;
  /**
   * 1em 이 글자 공간 1 단위(= Tf 크기)의 몇 배인가(과제 5 — 줄 묶기의 문턱·상자). Type 3 은 /FontMatrix 의 세로 배율 × 1000
   * (글리프 공간 1000 단위를 1em 으로 본다 — 음수면 뒤집힌 행렬, type3-matrix 면 1), 나머지는 1
   */
  readonly emScale: number;
  /** 폭 표가 통째로 없다 — 어느 코드의 폭도 근거가 없다(표준 14 폰트의 생략형, 읽지 못한 /W, type3-matrix·깨진 폰트) */
  readonly widthless: boolean;
  split(data: Uint8Array): CodeUnit[] | null;
  /** 코드 → 글자열(대응표 없으면 null). 한 코드가 여러 글자면 길이 2 이상 */
  text(unit: CodeUnit): string | null;
  /** 코드 → 폭(1/1000 글자 공간). 폭 표에 근거가 없으면 null */
  width(unit: CodeUnit): number | null;
  /**
   * 폰트 사전의 폭 표가 그 코드에 준 폭(1/1000 글자 공간 — 과제 6, 내장되지 않은 폰트의 7.1-0 이 근거로 본다): 단순 폰트는 /Widths 의
   * FirstChar~LastChar 안의 수, 합성 폰트는 /W 에 든 CID 의 폭이거나 /W 에 없으면 /DW(없으면 1000 — 스펙 7.1-0 이 폭 표로 셈).
   * 단순 폰트의 기술자 /MissingWidth 로 채운 폭은 폭 표가 아니라 null. 0 도 그대로 낸다(근거로 볼지는 부르는 쪽 — usableCode 는 0 보다 클 때만)
   */
  tableWidth(unit: CodeUnit): number | null;
  /**
   * 폰트 프로그램 없이 뷰어가 그 코드에 그릴 글자(과제 6 — 내장되지 않은 폰트의 7.1-0): 단순 폰트는 인코딩(+Differences)의 글리프
   * 이름이 뜻하는 글자, 합성 폰트는 문자 모음이 Adobe CJK 넷(GB1·CNS1·Japan1·Korea1)일 때 CID 의 UCS2 글자(CID 0 은 아님).
   * ToUnicode 는 보지 않는다(읽히는 글이지 그려지는 글리프가 아니다). 모르면 null
   */
  drawnText(unit: CodeUnit): string | null;
  /**
   * 글자 → 그 글자로 읽히는 코드 후보(ToUnicode 의 역, 그다음 인코딩·미리 정의된 CMap 의 역). 모든 후보 u 는 text(u) === char. 차례가 정해져 있다(코드 오름차순).
   * 글자마다 한 번만 계산하고 같은 배열(얼린 것)을 돌려준다
   */
  codesFor(char: string): readonly CodeUnit[];
  /**
   * Type 3 만(4단계 B 과제 4): 그 코드의 글리프 절차가 바깥(글자) 색으로 그려지는가 — 절차의 첫 명령이 d1(수 6개)일 때만 true. d0·다른 명령·
   * 절차를 찾지 못함·풀지 못함은 false(설치본 PDF.js 는 d1 절차에서만 색 명령을 지운다). 다른 폰트에는 없다
   */
  readonly type3UsesTextColor?: (unit: CodeUnit) => boolean;
  /** 낱말 간격(Tw)이 붙는 코드인가(1바이트 코드 32) */
  isSpace(unit: CodeUnit): boolean;
  /**
   * 그 코드가 그리는 글리프 윤곽의 경계(4단계 B 과제 12b — 줄의 잉크 상자): 글자 원점 기준, 1/1000 글자 공간(폭과 같은 단위 — Tz·크기·행렬은
   * 부르는 쪽이 곱한다). 그리는 것이 없으면(빈 글리프) "empty". 근거가 없으면(내장 안 됨·읽지 못함·대응을 모름·병적인 값) null.
   * 없으면(이 함수가 없는 폰트) 모두 null 과 같다
   */
  readonly ink?: (unit: CodeUnit) => InkBox | "empty" | null;
  /**
   * 글꼴 상자(5단계 B1 — font-bbox.ts): /FontBBox 를 1/1000 글자 공간으로(Type 3 은 /FontMatrix 를 곱한 것). 가리기의 글자 판정 상자만 쓴다.
   * 근거가 없으면(없음·깨짐·넓이 0) 이 필드가 없다
   */
  readonly bbox?: readonly [number, number, number, number];
}
export interface FontReader { read(raw: PDFObject | undefined): Promise<LineFont> }

/**
 * 이름으로 읽는 CMap·UCS2 표를 읽는 쪽(reader) 안에서 한 번만 읽고, 읽는 쪽 전체가 담는 항목 수를 MAX_READER_ENTRIES 로 묶는다
 * (표 하나의 상한은 MAX_TABLE_ENTRIES — 폰트가 많은 문서에서 표가 쌓여 워커 메모리를 넘지 않게). 예산을 넘은 표는 읽지 못한 것이다.
 * 스트림·배열은 객체마다 한 번만 읽는다(memo) — 폰트 여럿이 같은 객체를 가리키는 문서가 일을 폰트 수만큼 곱하지 않게.
 * 로더(워커에서는 같은 출처 fetch)는 이름마다 한 번만 부르고(없는 이름·usecmap 사슬의 바탕 포함), 서로 다른 이름은 MAX_CMAP_NAMES 개까지만
 * 묻는다 — 그 뒤의 새 이름은 부르지 않고 없는 것으로 본다(수정 4). CMap 이름 꼴(isCMapName)이 아니면 묻지 않는다.
 */
function cachedLoaders(load: CMapLoader): FontLoaders {
  const cmaps = new Map<string, Promise<CMap | null>>();
  const tus = new Map<string, Promise<ToUnicode | null>>();
  const work: ReaderWork = {
    entries: { used: 0, max: MAX_READER_ENTRIES }, bytes: { used: 0, max: MAX_READER_DECODED_BYTES }, cells: 0,
    programs: { used: 0, max: MAX_READER_PROGRAM_BYTES }, outlines: 0, glyphs: { used: 0, max: MAX_READER_GLYPH_WORK },
  };
  let fontkit: Promise<FontkitModule | null> | null = null;
  const left = (): number => work.entries.max - work.entries.used;
  const fetched = new Map<string, Promise<Uint8Array | null>>();
  const loadOnce: CMapLoader = (name) => {
    const hit = fetched.get(name);
    if (hit !== undefined) return hit;
    if (!isCMapName(name) || fetched.size >= MAX_CMAP_NAMES) return Promise.resolve(null);
    const p = Promise.resolve().then(() => load(name)).catch(() => null);
    fetched.set(name, p);
    return p;
  };
  const once = <T>(m: Map<string, Promise<T>>, name: string, make: () => Promise<T>): Promise<T> => {
    const hit = m.get(name);
    if (hit !== undefined) return hit;
    const p = make();
    m.set(name, p);
    return p;
  };
  const memos = new Map<string, WeakMap<object, unknown>>();
  return {
    // 예산이 바닥났으면 읽지도 않는다. 표(받는 바탕 포함)는 넣는 대로 예산에서 뺀다 — 넘치면 그 이름은 읽지 못한 것
    cmap: (name) => once(cmaps, name, async () => (left() > 0 ? loadNamedCMap(name, loadOnce, work.entries) : null)),
    toUnicode: (name) => once(tus, name, async () => (left() > 0 ? loadNamedToUnicode(name, loadOnce, [], work.entries) : null)),
    work,
    // 동적 import(첫 화면 번들에 넣지 않는다 — font-shelf.ts 와 같은 청크). 받지 못하면 그 읽는 쪽의 윤곽은 모두 모름
    fontkit: () => (fontkit ??= import("@cantoo/fontkit").then((m) => m, () => null)),
    memo<T>(kind: string, key: object, make: () => T): T {
      let m = memos.get(kind);
      if (m === undefined) memos.set(kind, (m = new WeakMap()));
      if (m.has(key)) return m.get(key) as T;
      const v = make();
      m.set(key, v);
      return v;
    },
  };
}

/** 읽는 쪽이 지금까지 한 일(시험·진단용 사본). createFontReader 가 만든 것이 아니면 null */
export function fontReaderWork(reader: FontReader): { readonly entries: number; readonly bytes: number; readonly cells: number; readonly programs: number; readonly outlines: number } | null {
  const w = WORK.get(reader);
  return w === undefined ? null : { entries: w.entries.used, bytes: w.bytes.used, cells: w.cells, programs: w.programs.used, outlines: w.outlines };
}
const WORK = new WeakMap<FontReader, ReaderWork>();

/**
 * 출처(과제 6 수정 1 — 판정을 문서에 묶는다): 리더가 낸 LineFont 와 리더 자신 → 그 리더의 문서(PDFContext). 리더가 내지 않은 폰트(시험의 가짜 등)는 없다.
 * 한계: pdf-lib(2.11.1)의 PDFRef.of 는 전역 풀(es/core/objects/PDFRef.js 의 pool)이라 참조만으로는 어느 문서의 것인지 알 수 없다 —
 * 다른 문서의 참조를 이 리더에 주면 같은 번호의 이 문서 폰트로 읽힌다(막지 못함). 사전·스트림·배열은 자기 문서(context)를 들고 있어 막는다
 * (리더가 거절, resourceView 가 다른 문서의 자원 사전을 거절).
 */
const ORIGIN = new WeakMap<object, PDFContext>();
/** 리더가 낸 폰트의 문서. 리더가 낸 것이 아니면 null */
export const fontContext = (font: LineFont): PDFContext | null => ORIGIN.get(font) ?? null;
/** createFontReader 로 만든 리더의 문서. 아니면 null */
export const fontReaderContext = (reader: FontReader): PDFContext | null => ORIGIN.get(reader) ?? null;

/** 직접 객체가 다른 문서의 것인가(PDFDict·PDFArray 는 context 를 든다 — PDFArray 의 것은 타입에서 private 이라 런타임으로 읽는다) */
function foreign(ctx: PDFContext, raw: PDFObject | undefined): boolean {
  const own = raw instanceof PDFDict ? raw.context : raw instanceof PDFStream ? raw.dict.context
    : raw instanceof PDFArray ? (raw as unknown as { context?: PDFContext }).context : undefined;
  return own !== undefined && own !== ctx;
}

async function readFont(ctx: PDFContext, raw: PDFObject | undefined, id: string, loaders: FontLoaders): Promise<LineFont> {
  const dict = ctx.lookup(raw);
  if (!(dict instanceof PDFDict)) return brokenFont(id);
  const tu = await readToUnicodeState(ctx, dict, loaders);
  const font = await (nameOf(ctx, dict, "Subtype") === "Type0" ? readType0Font(ctx, dict, id, tu, loaders) : readSimpleFont(ctx, dict, id, tu, loaders));
  // 글꼴 상자(단순·Type0·Type3 모두 — 갈래는 readFontBBox 가 가른다). 없으면 필드를 두지 않아 4단계의 결과가 그대로다
  const bbox = readFontBBox(ctx, dict);
  return bbox === null ? font : { ...font, bbox };
}

/** 문서 하나의 폰트 읽기. 같은 raw 는 같은 LineFont(같은 약속)를 돌려준다 */
export function createFontReader(ctx: PDFContext, loadCMap: CMapLoader): FontReader {
  const cache = new Map<PDFObject | undefined, Promise<LineFont>>();
  const loaders = cachedLoaders(loadCMap);
  let direct = 0;
  const reader: FontReader = {
    read(raw) {
      const hit = cache.get(raw);
      if (hit !== undefined) return hit;
      const id = raw instanceof PDFRef ? raw.toString() : `direct:${++direct}`;
      // 다른 문서의 직접 사전은 이 문서의 폰트가 아니다 — 읽지 않고 깨진 폰트로(그 글자는 판정에 쓰이지 않는다)
      const read = foreign(ctx, raw) ? Promise.resolve(brokenFont(id)) : readFont(ctx, raw, id, loaders).catch(() => brokenFont(id));
      const p = read.then((f) => {
        ORIGIN.set(f, ctx);
        return f;
      });
      cache.set(raw, p);
      return p;
    },
  };
  WORK.set(reader, loaders.work);
  ORIGIN.set(reader, ctx);
  return reader;
}
