// 새 글자 조각(4단계 C D6·D8·D9): 등록소 글꼴 하나의 글리프 몇 개를 담은 부분 집합 Type0 폰트를 "옆 문서"에 만든다.
// 옆 문서 = PDFDocument.create({ updateMetadata: false }) — 날짜 메타데이터가 끼지 않고, 만든 뒤에는 읽기만 한다(저장은 과제 8 이 복사기로 옮긴다).
// 글리프는 encodeText(글 → fontkit layout → GSUB/GPOS)를 쓰지 않고 embedder 내부 자리에 글리프 번호 오름차순으로 한 번씩 넣는다 — 신뢰하지
// 않는 글꼴의 GSUB 를 엔진 워커에서 조회하지 않고, cmap 이 고른 번호가 곧 든 번호다.
// 설치본 @cantoo/pdf-lib 2.11.1 cjs/core/embedders/CustomFontSubsetEmbedder.js 확인: 생성자가 subset(= font.createSubset())·glyphs(배열)·
// glyphCache(Cache.populatedBy(() => glyphs))·glyphIdMap(Map)을 만들고, encodeText 는 subset.includeGlyph(glyph) 가 준 번호 n 에 대해
// glyphs[n − 1] = glyph, glyphIdMap.set(glyph.id, n) 뒤 glyphCache.invalidate(). /W 와 ToUnicode 는 glyphCache 의 글리프(advanceWidth·
// codePoints)로 만든다. fontkit 2.0.12 dist/main.cjs Subset: 생성자가 includeGlyph(0)(.notdef), 그 뒤 처음 넣은 차례로 1, 2, …
// .notdef: 프로그램에는 fontkit 이 늘 글리프 0 을 넣는다. /W·ToUnicode 에는 넣지 않는다 — B 의 includeNotdef 는 문서가 코드 0 을 찍을 때만
// 그 폭·되읽기를 채우는 것인데(glyphIdMap 에 0 이 있을 때만 동작), 새 글자는 코드 0 을 찍지 않는다(과제 6 수정 1 — m1).
// 얼굴: 등록소의 열쇠 꾸러미(registryFontkit(열쇠))가 embedFont 의 create(같은 바이트 배열)에 등록소가 푼 그 얼굴(모음이면 열쇠의 얼굴)을 준다.
// 윤곽 문(과제 6 수정 1 — I2): fontkit 은 조각을 만들며(폭 = cbox = 윤곽, CFF 부분 집합의 서브루틴 훑기) 넣는 글리프와 .notdef 의 윤곽을 상한 없이
// 해석한다(CFF callsubr 는 깊이·횟수 상한 없이 되부른다). 그래서 사용자 글꼴은 만들기 전에 B 의 문(cffGate·trueTypeGate, FontWork 예산)을
// [0, …ids] 에 돌려 하나라도 닫히면 거절한다. 보유 글꼴은 저장소에 든 믿는 파일이라 돌리지 않는다.
// 메모리(I1): 만든 뒤 옆 문서에서 PDFFont(embedder — 원본 바이트·얼굴·글리프 캐시)를 떼어, 조각은 써 넣은 PDF 객체만 쥔다. 캐시는 등록소가 열쇠를
// 잊을 때(onFontsForgotten) 그 열쇠의 조각을 함께 버린다 — 조각 캐시가 등록소 상한 밖에서 커지지 않게.
// 오류: 쓸 수 없는 번호·문 거절·fontkit/pdf-lib 실패는 모두 object-unwritable(이 글꼴로 넣지 못함), 등록소에 없는(잊힌) 글꼴 객체는 font-unknown — 만드는 사이에
// 잊혀도 열쇠 꾸러미가 font-unknown 을 던져 그대로 올라간다(수정 2 — n1, 화면이 다시 등록해 다시 보낸다).
import { PDFDocument } from "@cantoo/pdf-lib";
import type { PDFFont, PDFRef } from "@cantoo/pdf-lib";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import { SUBSET_CACHE } from "../core/glyph-font-limits.ts";
import { EngineError } from "./errors.ts";
import { onFontsForgotten, registeredFont, registryFontkit, type RegisteredFont } from "./font-registry.ts";
import { cffGate } from "./line-font-cff-gate.ts";
import { FontWork } from "./line-font-gate.ts";
import { trueTypeGate } from "./line-font-ttf-gate.ts";
import { glyphSubsetTag } from "./subset-font.ts";

export interface GlyphSubset {
  readonly key: GlyphFontKey;
  /** 옆 문서(고치지 않는다 — 만든 뒤 읽기만. 글꼴 바이트·얼굴은 쥐지 않는다) */
  readonly doc: PDFDocument;
  /** 옆 문서 안의 Type0 사전 */
  readonly fontRef: PDFRef;
  /** 원래 글리프 번호 오름차순 */
  readonly ids: readonly number[];
  /** 원래 글리프 번호 → 부분 집합 코드(2바이트, Identity-H) — embedder 의 glyphIdMap 에서 만든다 */
  readonly codeOf: ReadonlyMap<number, number>;
}

const UNWRITABLE = "새 글자 조각을 만들지 못했습니다";
const unwritable = (cause?: unknown): EngineError => new EngineError("object-unwritable", UNWRITABLE, undefined, cause);

/** fontkit·pdf-lib 호출: 우리 EngineError 는 그대로, 그 밖의 예외는 object-unwritable */
function guarded<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (e instanceof EngineError) throw e;
    throw unwritable(e);
  }
}

/** 열쇠 + 글리프 번호 목록 → 옆 문서. Map 의 넣은 차례가 LRU 차례(쓰면 맨 뒤로) */
const cache = new Map<string, Promise<GlyphSubset>>();
/** 옆 문서 → 꼬리표(glyphFontId 가 읽는다) */
const tags = new WeakMap<GlyphSubset, string>();
const cacheId = (key: GlyphFontKey, ids: readonly number[]): string => `${key}|${ids.join(",")}`;

// 등록소가 열쇠를 잊으면 그 열쇠의 조각을 버린다(I1). 만드는 중인 것도 빠진다 — 끝나도 다시 들어오지 않는다
onFontsForgotten((key) => {
  for (const id of [...cache.keys()]) if (id.startsWith(`${key}|`)) cache.delete(id);
});

/** 중복을 빼고 오름차순. 정수가 아니거나 1 ≤ id < numGlyphs 밖이거나 cmap 이 닿지 않는(canonicalize 가 모르는) 번호, 빈 목록은 거절 */
function checkedIds(font: RegisteredFont, ids: readonly number[]): number[] {
  const n = guarded(() => font.face.numGlyphs);
  const sorted = [...new Set(ids)].sort((a, b) => a - b);
  if (sorted.length === 0 || sorted.some((id) => !Number.isInteger(id) || id < 1 || id >= n || !font.canon.has(id))) throw unwritable();
  return sorted;
}

/** 사용자 글꼴: fontkit 이 해석할 윤곽([0, …ids])이 모두 B 의 문을 지나는가(머리 주석). 문을 만들지 못하거나 하나라도 닫히면 거절 */
function passOutlineGates(font: RegisteredFont, ids: readonly number[]): void {
  if (font.trusted) return;
  const tables = guarded(() => (font.face as unknown as { directory?: { tables?: Record<string, unknown> } }).directory?.tables);
  const work = new FontWork();
  const gate = tables !== undefined && "CFF " in tables ? cffGate(font.face, work) : trueTypeGate(font.face, work);
  if (gate === null || ![0, ...ids].every((id) => gate(id))) throw unwritable();
}

interface SubsetGlyph { readonly id: number }
interface Internals {
  readonly subset: { includeGlyph(g: SubsetGlyph): unknown };
  readonly glyphs: SubsetGlyph[];
  readonly glyphIdMap: Map<number, number>;
  readonly glyphCache: { invalidate(): void };
}

/** embedder 내부 자리(머리 주석). 꼴이 다르면 null */
function internals(pdfFont: PDFFont): Internals | null {
  const e = (pdfFont as unknown as { embedder?: Partial<Record<keyof Internals, unknown>> }).embedder;
  if (e === undefined) return null;
  const { subset, glyphs, glyphIdMap, glyphCache } = e;
  const ok = typeof (subset as { includeGlyph?: unknown } | undefined)?.includeGlyph === "function" && Array.isArray(glyphs) &&
    glyphIdMap instanceof Map && glyphIdMap.size === 0 && typeof (glyphCache as { invalidate?: unknown } | undefined)?.invalidate === "function";
  return ok ? (e as unknown as Internals) : null;
}

/** 글리프를 번호 차례로 한 번씩 넣는다(encodeText 의 넣기 부분과 같다 — layout 없이) */
function includeGlyphs(e: Internals, font: RegisteredFont, ids: readonly number[]): void {
  for (const id of ids) {
    const glyph = guarded(() => font.face.getGlyph(id) as SubsetGlyph | null);
    if (glyph === null || glyph.id !== id) throw unwritable();
    const sid = guarded(() => e.subset.includeGlyph(glyph));
    if (typeof sid !== "number" || sid < 1) throw unwritable();
    e.glyphs[sid - 1] = glyph;
    e.glyphIdMap.set(id, sid);
  }
  e.glyphCache.invalidate();
}

/** 다 쓴 옆 문서에서 PDFFont 를 뗀다(I1 — embedder 가 원본 바이트·얼굴을 쥔다). 자리 꼴이 다르면 거절(붙잡은 채 캐시에 두지 않는다) */
function detachFont(doc: PDFDocument, pdfFont: PDFFont): void {
  const fonts = (doc as unknown as { fonts?: unknown }).fonts;
  if (!Array.isArray(fonts) || fonts.length !== 1 || fonts[0] !== pdfFont) throw unwritable();
  fonts.length = 0;
}

/** 옆 문서를 만든다 */
async function build(font: RegisteredFont, ids: readonly number[]): Promise<GlyphSubset> {
  passOutlineGates(font, ids);
  const doc = await PDFDocument.create({ updateMetadata: false });
  doc.registerFontkit(registryFontkit(font.key));
  const tag = glyphSubsetTag(font.hash16, ids);
  const ps = guarded(() => font.face.postscriptName) || "Font";
  let pdfFont: PDFFont;
  try {
    pdfFont = await doc.embedFont(font.bytes, { subset: true, customName: `${tag}+${ps}` });
  } catch (e) {
    throw e instanceof EngineError ? e : unwritable(e);
  }
  const e = internals(pdfFont);
  if (e === null) throw unwritable();
  includeGlyphs(e, font, ids);
  try {
    await doc.flush();
  } catch (err) {
    throw err instanceof EngineError ? err : unwritable(err);
  }
  detachFont(doc, pdfFont);
  const subset: GlyphSubset = Object.freeze({ key: font.key, doc, fontRef: pdfFont.ref, ids: Object.freeze([...ids]), codeOf: new Map(e.glyphIdMap) });
  tags.set(subset, tag);
  return subset;
}

/**
 * 등록소 글꼴 font 의 글리프 ids 로 만든 부분 집합(차례는 상관없다 — 오름차순으로 고정). 같은 (열쇠, 번호 집합)은 캐시의 같은 객체(LRU SUBSET_CACHE 개,
 * 등록소가 열쇠를 잊으면 함께 버린다). font 는 지금 등록소에 든 그 객체여야 한다(아니면 font-unknown — 부르는 쪽이 요청 동안 열쇠를 고정한다).
 * 그 밖의 거절은 object-unwritable(머리 주석)
 */
export async function glyphSubset(font: RegisteredFont, ids: readonly number[]): Promise<GlyphSubset> {
  if (registeredFont(font.key) !== font) throw new EngineError("font-unknown", "엔진에 등록되지 않은 글꼴입니다", { fonts: [font.key] });
  const sorted = checkedIds(font, ids);
  const id = cacheId(font.key, sorted);
  let p = cache.get(id);
  if (p !== undefined) cache.delete(id);
  else p = build(font, sorted);
  cache.set(id, p);
  while (cache.size > SUBSET_CACHE) cache.delete(cache.keys().next().value!);
  p.catch(() => {
    if (cache.get(id) === p) cache.delete(id); // 실패한 것은 남기지 않는다
  });
  return p;
}

/** 덮개 LineFont 의 id(D9): "glyph:<GlyphFontKey>:<꼬리표>" — 옆 문서마다 같은 차례로 나는 참조 번호와 달리 원본·다른 조각과 겹치지 않는다 */
export function glyphFontId(subset: GlyphSubset): string {
  const tag = tags.get(subset);
  if (tag === undefined) throw new Error("glyphSubset 이 만들지 않은 조각");
  return `glyph:${subset.key}:${tag}`;
}

/** 새 폰트의 자원 이름(D8): 열쇠 문자열 오름차순으로, 지금 이름과 겹치지 않는 MPFg + 1 부터 센 가장 작은 k. 같은 열쇠는 한 번 */
export function newFontNames(existing: ReadonlySet<string>, keys: readonly GlyphFontKey[]): ReadonlyMap<GlyphFontKey, string> {
  const out = new Map<GlyphFontKey, string>();
  let k = 1;
  for (const key of [...new Set(keys)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    while (existing.has(`MPFg${k}`)) k++;
    out.set(key, `MPFg${k++}`);
  }
  return out;
}

/** 시험용: 캐시를 비운다 */
export function resetGlyphSubsets(): void {
  cache.clear();
}
