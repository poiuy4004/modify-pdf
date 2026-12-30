// 사용자 글꼴 놓기(4단계 C D21 — 3단계 asset-release.ts 의 꼴): 이력(past·present·future·saved·base)의 어느 칸도, 그리고 extraKeep(흐름이
// 고르고 아직 이력에 넣지 않은 글꼴 — 입력 칸이 판정·끝내기를 기다리는 사이)도 가리키지 않게 된 열쇠만 창고에서 놓고, 엔진 등록소에서 잊게
// 하고(font-forget), 그 열쇠를 고른 기억(D19 ①)을 지운다. 판정 기억은 남긴다. 판정은 이력 객체나 extraKeep 의 내용이 바뀐 뒤에만 한다.
// 문서가 바뀌면(onDocumentChange) wire-app 이 resetGlyphFonts 로 모두 비운다.
import { glyphFontsInHistory } from "../core/asset-usage.ts";
import type { DocState } from "../core/doc-state.ts";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import type { History } from "../core/history.ts";
import type { AppStore } from "./app-store.ts";
import type { GlyphFontStore } from "./glyph-font-store.ts";
import type { LineFontMemory } from "./line-font-memory.ts";

export interface GlyphFontReleaseDeps {
  /** 엔진 등록소에서 잊게 한다(engine.forgetFonts). 실패는 삼킨다 — 등록소 상한이 언젠가 잊는다 */
  readonly forget: (keys: readonly GlyphFontKey[]) => Promise<void>;
  readonly memory: Pick<LineFontMemory, "forgetChoices">;
  readonly extraKeep: () => ReadonlySet<GlyphFontKey>;
  readonly extraChanged?: (listener: () => void) => () => void;
}

const sameMembers = (a: ReadonlySet<GlyphFontKey>, b: ReadonlySet<GlyphFontKey>): boolean =>
  a === b || (a.size === b.size && [...a].every((k) => b.has(k)));

function forgetAll(keys: readonly GlyphFontKey[], forget: GlyphFontReleaseDeps["forget"]): void {
  if (keys.length > 0) forget(keys).catch(() => {});
}

export function watchGlyphFontRelease(store: Pick<AppStore, "getState" | "subscribe">, fonts: GlyphFontStore, deps: GlyphFontReleaseDeps): () => void {
  let seen: History<DocState> | null = null;
  let seenExtra: ReadonlySet<GlyphFontKey> | null = null;
  const check = (): void => {
    const history = store.getState().doc?.history ?? null;
    if (history === null) return;
    const extra = deps.extraKeep();
    if (history === seen && seenExtra !== null && sameMembers(extra, seenExtra)) return;
    seen = history;
    seenExtra = extra;
    const keep = new Set([...glyphFontsInHistory(history), ...extra]);
    const released = fonts.release(keep);
    deps.memory.forgetChoices(released);
    forgetAll(released, deps.forget);
  };
  check();
  const offStore = store.subscribe(check);
  const offExtra = deps.extraChanged?.(check);
  return () => {
    offStore();
    offExtra?.();
  };
}

/** 문서가 바뀌었다: 사용자 글꼴·기억을 모두 비우고 엔진에 잊게 한다 */
export function resetGlyphFonts(fonts: GlyphFontStore, memory: Pick<LineFontMemory, "clear">, forget: GlyphFontReleaseDeps["forget"]): void {
  memory.clear();
  forgetAll(fonts.clear(), forget);
}
