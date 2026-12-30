// 부분 글꼴 넣기(3단계 과제 7, 설계 결정 8): /BaseFont 태그와 .notdef 의 폭·되읽기.
//
// 태그(검토 M6): 한 파일 안의 서로 다른 부분 글꼴은 태그가 달라야 한다(ISO 32000-1 9.6.4). 이 앱이 저장한 파일을 다시 열거나 끼워 넣고
// 새 글을 쓰면 같은 글꼴의 다른 부분 글꼴이 한 파일에 들어가므로, 고정 태그 대신 부분 글꼴의 글리프 차례(=부분 글꼴 내용)에서 대문자
// 여섯을 뽑는다(FNV-1a 32비트 — 같은 집합이면 같은 태그, 실행마다 같다). 계획 결정 8 의 FONT_TAGS 는 이 값의 씨앗으로 쓴다.
//
// .notdef(검토 M1·M4): pdf-lib 부분 글꼴은 글리프 0 을 /W 와 ToUnicode 에 넣지 않는다(설치본 CustomFontSubsetEmbedder 가 글리프를
// glyphs[부분 번호 − 1] 에 두므로 0 은 glyphs[-1]). 그러면 뷰어는 /DW 1000 으로 밀어 배치 폭(나눔펜 940)과 어긋나고, PDF.js 는
// U+0000 으로 되읽는다. 그 문서가 글리프 0 을 쓸 때만, embedder 의 글리프 목록(glyphCache) 앞에 글리프 0 을 U+FFFD 로 끼워
// /W 에 제 폭이, ToUnicode 에 <0000> → U+FFFD 가 들어가게 한다. pdf-lib 내부 자리(embedder·glyphCache·glyphIdMap)를 쓰므로 자리가
// 없으면 아무것도 하지 않는다(폭 시험·되읽기 시험이 알려 준다).
import type { PDFDocument, PDFFont } from "@cantoo/pdf-lib";
import type { FontKey } from "../core/objects.ts";
import { EngineError } from "./errors.ts";
import { FONT_TAGS } from "./font-shelf.ts";
import type { FontShelf } from "./font-shelf.ts";

/** 열쇠와 부분 글꼴에 넣을 글리프 번호(처음 쓰는 차례)로 대문자 여섯 */
export function subsetTag(key: FontKey, ids: readonly number[]): string {
  return glyphSubsetTag(FONT_TAGS[key], ids);
}

/**
 * 씨앗 글과 글리프 번호 차례로 대문자 여섯(4단계 C D6 — subsetTag 의 일반화). 씨앗: 보유 글꼴은 FONT_TAGS 의 여섯 글자, 사용자 글꼴은
 * 파일 해시 앞 GLYPH_TAG_HASH_CHARS 자(등록소의 hash16). 씨앗 글자는 UTF-16 단위의 아래 16비트를 먹인다(FONT_TAGS·16진 글자는 모두 ASCII)
 */
export function glyphSubsetTag(seed: string, ids: readonly number[]): string {
  let h = 0x811c9dc5;
  const feed = (n: number): void => {
    h ^= n & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
    h ^= (n >>> 8) & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const ch of seed) feed(ch.charCodeAt(0));
  for (const id of ids) feed(id);
  let tag = "";
  for (let i = 0; i < 6; i++) {
    tag += String.fromCharCode(65 + (h % 26));
    h = Math.floor(h / 26);
  }
  return tag;
}

interface GlyphStub { readonly id: number; readonly codePoints: readonly number[]; readonly advanceWidth: number }
interface CacheLike<T> { access(): T; invalidate(): void; getValue(): T | undefined }
interface EmbedderInternals { glyphCache?: CacheLike<GlyphStub[]>; glyphIdMap?: Map<number, number> }

/** 글리프 0 을 쓰는 문서에서 /W·ToUnicode 에 글리프 0 이 들어가게 한다(머리 주석) */
function includeNotdef(pdfFont: PDFFont, notdefWidth: number): void {
  const e = (pdfFont as unknown as { embedder?: EmbedderInternals }).embedder;
  const cache = e?.glyphCache, map = e?.glyphIdMap;
  if (cache === undefined || !(map instanceof Map) || typeof cache.access !== "function") return;
  const notdef: GlyphStub = { id: 0, codePoints: [0xfffd], advanceWidth: notdefWidth };
  e!.glyphCache = {
    access: () => (map.has(0) ? [notdef, ...cache.access()] : cache.access()),
    invalidate: () => cache.invalidate(),
    getValue: () => cache.getValue(),
  };
}

/** 부분 글꼴 하나를 넣는다: /BaseFont = 태그+PostScript 이름, .notdef 처리 */
export async function embedSubset(pdf: PDFDocument, shelf: FontShelf, key: FontKey, ids: readonly number[]): Promise<PDFFont> {
  const font = shelf.font(key);
  const name = font.postscriptName ?? "Font";
  let pdfFont: PDFFont;
  try {
    pdfFont = await pdf.embedFont(shelf.bytes(key), { subset: true, customName: `${subsetTag(key, ids)}+${name}` });
  } catch (e) {
    if (e instanceof EngineError) throw e;
    throw new EngineError("object-unwritable", "글꼴을 문서에 넣지 못했습니다");
  }
  includeNotdef(pdfFont, font.getGlyph(0)?.advanceWidth ?? 1000);
  return pdfFont;
}
