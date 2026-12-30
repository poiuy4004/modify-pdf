// 사용자 글꼴 창고(4단계 C D21): 사용자가 올린·이 PC 에서 읽은 글꼴 파일 바이트를 열쇠(user:<sha256>:<얼굴>)마다 한 벌 세션 메모리에 둔다.
// 브라우저 저장소에 남기지 않는다(스펙 4). 무엇을 놓을지는 glyph-font-release.ts 가 정한다(이력 어디서도 가리키지 않게 된 열쇠).
// 엔진 등록은 엔진 클라이언트의 다시 등록(glyph-font-registry-client.ts withFontRetry)이 bytes 로 한다 — 창고는 등록을 부르지 않는다.
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import type { FaceInfo } from "../judge/font-inspect.ts";

/** 얼굴 정보(살피기 결과)와 화면·편집 값에 쓰는 표시 이름(가족 이름 + 하위 가족 — D2) */
export interface UserFontInfo { readonly face: FaceInfo; readonly name: string }

export interface GlyphFontStore {
  /** 같은 열쇠가 이미 있으면 그대로 둔다(같은 해시 = 같은 바이트) */
  put(key: GlyphFontKey, bytes: Uint8Array, info: UserFontInfo): void;
  bytes(key: GlyphFontKey): Uint8Array | null;
  info(key: GlyphFontKey): UserFontInfo | undefined;
  keys(): readonly GlyphFontKey[];
  /** keep 에 없는 것을 놓고 놓은 열쇠를 돌려준다 */
  release(keep: ReadonlySet<GlyphFontKey>): GlyphFontKey[];
  /** 모두 놓고 놓은 열쇠를 돌려준다(문서가 바뀔 때) */
  clear(): GlyphFontKey[];
  subscribe(listener: () => void): () => void;
}

export function createGlyphFontStore(): GlyphFontStore {
  const items = new Map<GlyphFontKey, { readonly bytes: Uint8Array; readonly info: UserFontInfo }>();
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const l of [...listeners]) l();
  };
  const drop = (keys: GlyphFontKey[]): GlyphFontKey[] => {
    for (const k of keys) items.delete(k);
    if (keys.length > 0) notify();
    return keys;
  };
  return {
    put(key, bytes, info) {
      if (items.has(key)) return;
      items.set(key, { bytes, info });
      notify();
    },
    bytes: (key) => items.get(key)?.bytes ?? null,
    info: (key) => items.get(key)?.info,
    keys: () => [...items.keys()],
    release: (keep) => drop([...items.keys()].filter((k) => !keep.has(k))),
    clear: () => drop([...items.keys()]),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
