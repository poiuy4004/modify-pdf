// 워커 안의 보유 글꼴 선반(3단계 계획 과제 7·설계 결정 8·14). 요청에 실려 온 글꼴 바이트(protocol.ts AssetPayload["fonts"])를
// @cantoo/fontkit 으로 풀어 둔다. fontkit 은 첫 화면 번들에 넣지 않으려고 여기서만 동적 import 한다(엔진 워커 안에서도 글꼴을 처음
// 쓸 때 받는 따로 된 청크).
//
// 푼 글꼴은 워커가 사는 동안 열쇠마다 하나만 든다(같은 열쇠의 바이트는 같은 파일 — docs/fonts.md 의 sha256). 바이트가 다르면 새로 푼다.
// 결정성: 글리프 캐시의 codePoints 는 glyph-canon.ts 가 정한 글자열로 맞추고, 선반을 만들 때(요청마다) cmap 이 닿지 않는 객체를 뺀다.
// 글리프 치수·윤곽 캐시는 요청을 넘어 남는다(CFF 글리프 하나를 처음 재는 데 1ms 안팎 — 검토 I1).
import type { Font as FontkitFont } from "@cantoo/fontkit";
import type { PDFDocument } from "@cantoo/pdf-lib";
import { FONT_KEYS } from "../core/objects.ts";
import type { FontKey } from "../core/objects.ts";
import { EngineError } from "./errors.ts";
import { fontkitCall } from "./fontkit-call.ts";
import { canonicalize, forgetVariants } from "./glyph-canon.ts";
import type { GlyphCanon } from "./glyph-canon.ts";
import type { AssetPayload } from "./protocol.ts";

export type { FontkitFont };
/** pdf.registerFontkit 이 받는 것(pdf-lib 가 타입을 따로 내보내지 않는다) */
export type Fontkit = Parameters<PDFDocument["registerFontkit"]>[0];

/** 부분 글꼴의 /BaseFont 앞 여섯 글자(설계 결정 8) */
export const FONT_TAGS: Readonly<Record<FontKey, string>> = Object.freeze({
  "sans-400": "MPSNSR",
  "sans-700": "MPSNSB",
  "serif-400": "MPSRFR",
  "serif-700": "MPSRFB",
  "pen-400": "MPPENR",
});

export type FontkitModule = typeof import("@cantoo/fontkit");

interface Parsed { readonly bytes: Uint8Array; readonly font: FontkitFont; readonly canon: GlyphCanon }

/** 워커가 사는 동안의 캐시: 열쇠 → 바이트와 푼 글꼴 */
const parsedFonts = new Map<FontKey, Parsed>();
let loading: Promise<FontkitModule> | null = null;

/** fontkit 청크를 받는다(워커에서 한 번 — 실패하면 다음에 다시). 등록소 요청(font-requests.ts)도 쓴다 */
export function loadFontkit(): Promise<FontkitModule> {
  loading ??= import("@cantoo/fontkit").catch((e: unknown) => {
    loading = null; // 받지 못했으면 다음 요청에서 다시 받아 본다
    throw e;
  });
  return loading;
}

const UNAVAILABLE = "글꼴 파일이 준비되지 않았습니다";

/** 두 바이트 배열의 내용이 같은가(등록소 font-registry.ts 도 쓴다) */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true;
  if (a.byteLength !== b.byteLength) return false;
  const n = a.byteLength;
  // 4 바이트씩(둘 다 4 의 배수 자리에서 시작할 때) — 7.9MB 를 바이트마다 견주는 것보다 빠르다
  let i = 0;
  if (a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0) {
    const words = Math.floor(n / 4);
    const wa = new Uint32Array(a.buffer, a.byteOffset, words);
    const wb = new Uint32Array(b.buffer, b.byteOffset, words);
    for (let k = 0; k < words; k++) if (wa[k] !== wb[k]) return false;
    i = words * 4;
  }
  for (; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** 풀고 글리프 글자열을 맞춘다. fontkit 이 던지는 오류(잘린 파일 등)만 font-unavailable(검토 M7·재검토 m4) */
function parse(fk: FontkitModule, bytes: Uint8Array): Parsed {
  const font = fontkitCall((): unknown => fk.create(bytes));
  // 글꼴 모음(TTC 등)이나 이상한 결과는 받지 않는다 — 보유 글꼴은 모두 글꼴 하나짜리 파일이다
  const ok = typeof font === "object" && font !== null && typeof (font as FontkitFont).layout === "function" && fontkitCall(() => (font as FontkitFont).unitsPerEm > 0);
  if (!ok) throw new EngineError("font-unavailable", UNAVAILABLE);
  const f = font as FontkitFont;
  return { bytes, font: f, canon: canonicalize(f) };
}

export class FontShelf {
  private readonly entries: ReadonlyMap<FontKey, Parsed>;
  private readonly fk: FontkitModule | null;

  private constructor(entries: ReadonlyMap<FontKey, Parsed>, fk: FontkitModule | null) {
    this.entries = entries;
    this.fk = fk;
  }

  /**
   * 짐의 글꼴을 푼다(열쇠마다 워커에서 한 번 — 같은 바이트면 캐시를 쓴다). 짐이 비면 fontkit 을 받지 않는다.
   * 풀지 못하는 바이트 → EngineError("font-unavailable")
   */
  static async create(payload: AssetPayload["fonts"]): Promise<FontShelf> {
    const keys = FONT_KEYS.filter((k) => Object.hasOwn(payload, k) && payload[k] !== undefined);
    if (keys.length === 0) return new FontShelf(new Map(), null);
    let fk: FontkitModule;
    try {
      fk = await loadFontkit();
    } catch {
      throw new EngineError("font-unavailable", "글꼴 해석기를 불러오지 못했습니다");
    }
    const entries = new Map<FontKey, Parsed>();
    for (const key of keys) {
      const bytes = payload[key];
      if (!(bytes instanceof Uint8Array)) throw new EngineError("font-unavailable", UNAVAILABLE);
      const known = parsedFonts.get(key);
      let entry: Parsed;
      if (known !== undefined && sameBytes(known.bytes, bytes)) {
        entry = known;
        forgetVariants(entry.font, entry.canon); // 앞 요청이 남긴 GSUB 전용 글리프를 뺀다(draw-text.ts prepare 의 주석 — 보유 글꼴에서는 겹친 방어)
      } else {
        entry = parse(fk, bytes);
        parsedFonts.set(key, entry);
      }
      entries.set(key, entry);
    }
    return new FontShelf(entries, fk);
  }

  /** 이번 짐에 있는 열쇠인가(워커 캐시에만 있는 열쇠는 아니다 — 결과가 요청에 실린 것에만 기대게) */
  has(key: FontKey): boolean {
    return this.entries.has(key);
  }

  private entry(key: FontKey): Parsed {
    const e = this.entries.get(key);
    if (e === undefined) throw new EngineError("font-unavailable", UNAVAILABLE);
    return e;
  }

  font(key: FontKey): FontkitFont {
    return this.entry(key).font;
  }

  bytes(key: FontKey): Uint8Array {
    return this.entry(key).bytes;
  }

  /** cmap 이 닿지 않는(GSUB 만 내는) 글리프 객체를 캐시에서 뺀다 — 쓰기 직전(draw-text prepare)에 불러 재기 순서가 남지 않게 */
  forgetVariants(): void {
    for (const e of this.entries.values()) forgetVariants(e.font, e.canon);
  }

  /** pdf.registerFontkit 에 줄 것: 이 선반의 바이트(같은 배열)를 받으면 푼 글꼴을 그대로 돌려준다(pdf-lib 가 다시 풀지 않게) */
  fontkit(): Fontkit {
    const fk = this.fk;
    const entries = [...this.entries.values()];
    return {
      create(buffer: Uint8Array, postscriptName?: string) {
        if (postscriptName === undefined) {
          const hit = entries.find((e) => e.bytes === buffer);
          if (hit !== undefined) return hit.font;
        }
        if (fk === null) throw new EngineError("font-unavailable", UNAVAILABLE);
        return postscriptName === undefined ? fk.create(buffer) : fk.create(buffer, postscriptName);
      },
    };
  }
}
