// 엔진 글꼴 등록소(4단계 C D5·G9·G11) — 워커 모듈 전역 하나. 새 글자를 넣을 글꼴(보유·사용자)을 한 번 등록하고, 뒤 요청은 열쇠만 싣는다.
// 줄 요청·build·preview 는 편집의 font.key 를 가리키고, 세션이 요청 동안 그 열쇠들을 고정한다(pinFonts — 그동안 잊지 않는다, 사전 검토 I6).
// 모르는 열쇠가 있으면 그 요청의 모르는 열쇠를 모두 실은 EngineError("font-unknown", …, { fonts }) — 화면의 엔진 클라이언트가 묶음 등록(registerFonts)
// 한 번으로 넣고 한 번 다시 보낸다(app/glyph-font-registry-client.ts, 과제 5 수정 1 — I1). 묶음은 넣는 동안 서로 고정되어 서로를 잊지 않는다.
// 오류는 그 요청의 이미 등록된 열쇠(held)도 싣고, 묶음 등록이 그것을 keep 으로 받아 함께 고정·셈한다 — 요청 집합이 상한을 넘으면 font-limit(재검토 N2).
// 상한(glyph-font-limits.ts): 열쇠 수·바이트 합(원본 + 모음 머리 복사본 — 같은 파일의 얼굴들은 원본을 한 번만, core/font-registry-fit.ts). 넘으면 가장 오래 안 쓴 것부터 잊되 고정된 열쇠는 건너뛰고, 고정된 것만으로
// 넘으면 font-limit.
// "쓴" 차례: 등록·registeredFont·pinFonts 가 그 열쇠를 맨 뒤(가장 최근)로 옮긴다 — Map 의 넣은 차례가 곧 LRU 차례다.
import { fontFileOf, registryBytes, type FontSize } from "../core/font-registry-fit.ts";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import { REGISTRY_MAX_BYTES, REGISTRY_MAX_FONTS } from "../core/glyph-font-limits.ts";
import { EngineError } from "./errors.ts";
import { sameBytes, type Fontkit, type FontkitFont, type FontkitModule } from "./font-shelf.ts";
import { openRegistryFace } from "./font-registry-open.ts";
import type { GlyphCanon } from "./glyph-canon.ts";
import type { FontRegistration } from "./protocol.ts";

export interface RegisteredFont {
  readonly key: GlyphFontKey;
  readonly bytes: Uint8Array;
  /** canonicalize 거친 얼굴(모음이면 열쇠의 얼굴 번호) */
  readonly face: FontkitFont;
  readonly canon: GlyphCanon;
  /** 부분 집합 꼬리표 씨앗(D6): 사용자 글꼴은 파일 해시 앞 16자, 보유 글꼴은 FONT_TAGS 의 여섯 글자 */
  readonly hash16: string;
  /** 보유 글꼴 — 커닝 허용(D24) */
  readonly trusted: boolean;
}

export interface RegistryLimits { readonly fonts: number; readonly bytes: number }
const DEFAULT_LIMITS: RegistryLimits = Object.freeze({ fonts: REGISTRY_MAX_FONTS, bytes: REGISTRY_MAX_BYTES });

const UNKNOWN_TEXT = "엔진에 등록되지 않은 글꼴입니다";
const LIMIT_TEXT = "넣은 글꼴이 너무 많아 처리하지 못했습니다";
const NOT_REGISTERED_BYTES = "등록소에 없는 글꼴 바이트입니다";

/** 등록한 글꼴과 그 바이트를 나눠 쓰는 단위(file — 같은 파일의 얼굴은 원본 바이트를 한 번만 센다), 원본 말고 더 붙잡은 바이트(모음 머리 복사본) */
type Entry = RegisteredFont & { readonly file: string; readonly extra: number };
const entries = new Map<GlyphFontKey, Entry>();
/** 열쇠 → 고정한 요청 수 */
const pins = new Map<GlyphFontKey, number>();
/** 고정된 채 잊으라는 말을 받은 열쇠 — 마지막 고정이 풀릴 때 잊는다 */
const doomed = new Set<GlyphFontKey>();
let limits: RegistryLimits = DEFAULT_LIMITS;
/** 열쇠를 잊을 때 부르는 것들(과제 6 수정 1 — I1: 새 글자 조각 캐시가 잊힌 글꼴의 조각을 함께 버린다) */
const forgetListeners = new Set<(key: GlyphFontKey) => void>();

/**
 * 등록소가 열쇠를 잊을 때마다(forgetFonts·상한 밀어내기·다른 바이트로 다시 등록·고정이 풀린 뒤·resetRegistry) f(열쇠)를 부른다. 끄는 함수를 돌려준다.
 * 등록소가 조각 모듈을 들여오지 않게(엔진 모듈 순환을 피해) 조각 쪽이 여기에 건다
 */
export function onFontsForgotten(f: (key: GlyphFontKey) => void): () => void {
  forgetListeners.add(f);
  return () => forgetListeners.delete(f);
}

/** 열쇠를 지우고, 있었으면 알린다 */
function drop(key: GlyphFontKey): void {
  if (!entries.delete(key)) return;
  for (const f of forgetListeners) f(key);
}

function touch(key: GlyphFontKey): Entry | undefined {
  const e = entries.get(key);
  if (e !== undefined) {
    entries.delete(key);
    entries.set(key, e);
  }
  return e;
}

const sizeOf = (e: Entry): FontSize => ({ bytes: e.bytes.byteLength, file: e.file });
/** 붙잡은 바이트 합: 원본은 파일마다 한 번(5단계 A 과제 8 — D24), 머리 복사본은 얼굴마다 */
const heldBytes = (list: readonly Entry[], more: readonly FontSize[] = []): number =>
  registryBytes([...list.map(sizeOf), ...more]) + list.reduce((n, e) => n + e.extra, 0);

function over(): boolean {
  if (entries.size > limits.fonts) return true;
  return heldBytes([...entries.values()]) > limits.bytes;
}

/** 상한 안으로 줄인다: 오래된 것부터, 고정된 것과 방금 넣은 keep 은 건너뛴다. 그래도 넘으면 방금 넣은 keep 을 빼고 font-limit */
function shrink(keep: GlyphFontKey): void {
  for (const k of [...entries.keys()]) {
    if (!over()) return;
    if (k !== keep && !pins.has(k)) drop(k);
  }
  if (!over()) return;
  drop(keep);
  throw new EngineError("font-limit", LIMIT_TEXT, { fonts: [keep] });
}

/**
 * 같은 파일(모음의 다른 얼굴)이 같은 바이트로 이미 등록돼 있으면 그 배열을 돌려준다(없으면 받은 것). 셈이 파일마다 한 번이므로 실제로도 한 벌만
 * 붙잡아야 한다 — 워커는 요청마다 따로 된 사본을 받는다(5단계 A 과제 8 수정 1). 잊힌 얼굴이 있어도 남은 얼굴이 같은 배열을 가리킨다
 */
function sharedBytes(file: string, bytes: Uint8Array): Uint8Array {
  for (const e of entries.values()) if (e.file === file && sameBytes(e.bytes, bytes)) return e.bytes;
  return bytes;
}

/** 등록한다. 같은 열쇠·같은 바이트면 다시 풀지 않는다. 거절은 font-unavailable(font-registry-open.ts), 상한은 font-limit */
export async function registerFont(key: GlyphFontKey, bytes: Uint8Array, fk: FontkitModule): Promise<void> {
  const known = entries.get(key);
  if (known !== undefined && sameBytes(known.bytes, bytes)) {
    touch(key);
    doomed.delete(key);
    return;
  }
  const file = fontFileOf(key);
  const shared = sharedBytes(file, bytes);
  const { extraBytes, ...opened } = await openRegistryFace(key, shared, fk); // 얼굴도 나눠 쓰는 배열로 연다 — 받은 사본을 붙잡지 않게
  drop(key); // 다른 바이트로 등록돼 있었으면 옛 등록을 잊는다(알림)
  entries.set(key, { key, bytes: shared, ...opened, file, extra: extraBytes });
  doomed.delete(key);
  shrink(key);
}

/**
 * 묶음 등록(font-register 요청 하나): 같은 열쇠는 처음 것만. keep 은 다시 보낼 요청이 가리키는 이미 등록된 열쇠들(재검토 N2)이다.
 * 묶음 + keep 중 등록된 것(묶음에 없는 것)이 열쇠 수·바이트 상한을 넘으면 아무것도 넣지 않고 font-limit — 그 요청은 어차피 다 담을 수 없다.
 * 넣는 동안 묶음과 keep 열쇠를 모두 고정해, 뒤에 넣는 것이 앞에 넣은 묶음 식구나 요청이 가리키는 열쇠를 잊게 하지 못한다.
 * 하나가 거절되면 그 오류를 던진다(앞에 넣은 것은 남는다)
 */
export async function registerFonts(items: readonly FontRegistration[], fk: FontkitModule, keep: readonly GlyphFontKey[] = []): Promise<void> {
  const seen = new Set<GlyphFontKey>();
  const batch = items.filter((it) => !seen.has(it.key) && Boolean(seen.add(it.key)));
  const kept = [...new Set(keep)].filter((k) => !seen.has(k) && entries.has(k));
  const keys = [...batch.map((it) => it.key), ...kept];
  const bytes = heldBytes(kept.map((k) => entries.get(k)!), batch.map((it) => ({ bytes: it.bytes.byteLength, file: fontFileOf(it.key) })));
  if (keys.length > limits.fonts || bytes > limits.bytes) throw new EngineError("font-limit", LIMIT_TEXT, { fonts: keys });
  await hold(keys, async () => {
    for (const it of batch) await registerFont(it.key, it.bytes, fk);
  });
}

/** 잊는다. 지금 요청이 고정한 열쇠는 그 요청이 끝난 뒤 잊는다. 없는 열쇠는 조용히 지나간다 */
export function forgetFonts(keys: readonly GlyphFontKey[]): void {
  for (const k of keys) {
    if (pins.has(k)) doomed.add(k);
    else drop(k);
  }
}

/** 등록된 글꼴. 없으면 EngineError("font-unknown", …, { fonts: [key] }) */
export function registeredFont(key: GlyphFontKey): RegisteredFont {
  const e = touch(key);
  if (e === undefined) throw new EngineError("font-unknown", UNKNOWN_TEXT, { fonts: [key] });
  return e;
}

/**
 * 요청 하나 동안 keys 를 고정한다(잊지 않는다 — I6). 고정하기 전에 모두 등록되어 있는지 확인한다(없으면 font-unknown — 화면이 다시 등록한다).
 * 서로 다른 열쇠가 열쇠 수 상한보다 많으면 고정된 것만으로 상한을 넘으므로 font-limit
 */
export async function pinFonts<T>(keys: readonly GlyphFontKey[], work: () => Promise<T>): Promise<T> {
  const uniq = [...new Set(keys)];
  if (uniq.length > limits.fonts) throw new EngineError("font-limit", LIMIT_TEXT, { fonts: uniq });
  const unknown = uniq.filter((k) => touch(k) === undefined);
  if (unknown.length > 0) {
    const held = uniq.filter((k) => !unknown.includes(k));
    throw new EngineError("font-unknown", UNKNOWN_TEXT, { fonts: unknown, ...(held.length > 0 ? { held } : {}) });
  }
  return hold(uniq, work);
}

/** keys 를 work 동안 고정한다(등록되지 않은 열쇠도 — 묶음 등록이 넣는 중인 열쇠) */
async function hold<T>(uniq: readonly GlyphFontKey[], work: () => Promise<T>): Promise<T> {
  for (const k of uniq) pins.set(k, (pins.get(k) ?? 0) + 1);
  try {
    return await work();
  } finally {
    for (const k of uniq) {
      const n = (pins.get(k) ?? 1) - 1;
      if (n > 0) pins.set(k, n);
      else {
        pins.delete(k);
        if (doomed.delete(k)) drop(k);
      }
    }
  }
}

/**
 * pdf.registerFontkit 에 줄 열쇠의 꾸러미(FontShelf.fontkit() 꼴, D6): 그 열쇠의 등록 바이트(같은 배열)면 푼 얼굴(모음이면 열쇠의 얼굴)을 그대로 준다.
 * 그 열쇠가 (이제) 등록되어 있지 않으면 EngineError("font-unknown", …, { fonts: [key] }) — 조각을 만드는 사이 잊혔어도 화면이 다시 등록해 한 번
 * 다시 보낸다(과제 6 수정 2 — n1). 등록된 열쇠인데 다른 바이트 배열이면 풀지 않고 font-unavailable.
 * 꾸러미는 열쇠만 쥐고 부를 때 찾는다 — 얼굴을 붙잡지 않는다(과제 6 수정 1 — I1).
 * 열쇠를 받는 까닭(I3): 모음의 두 얼굴이 같은 바이트 배열을 나누면 바이트만으로는 얼굴을 가릴 수 없다
 */
export function registryFontkit(key: GlyphFontKey): Fontkit {
  return {
    create(buffer: Uint8Array) {
      const e = entries.get(key);
      if (e === undefined) throw new EngineError("font-unknown", UNKNOWN_TEXT, { fonts: [key] });
      if (e.bytes !== buffer) throw new EngineError("font-unavailable", NOT_REGISTERED_BYTES);
      return e.face;
    },
  } as Fontkit;
}

/** 시험용: 모두 비우고 상한을 바꾼다(기본은 glyph-font-limits.ts 의 값) */
export function resetRegistry(next: RegistryLimits = DEFAULT_LIMITS): void {
  for (const k of [...entries.keys()]) drop(k);
  pins.clear();
  doomed.clear();
  limits = next;
}
