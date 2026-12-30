// 글꼴 흐름 묶음(4단계 C 과제 10): 사용자 글꼴 창고·흐름 기억·판정 워커 클라이언트(처음 고를 때 띄운다)·글꼴 고르는 흐름을 만들고,
// 놓기(glyph-font-release.ts — 이력 + 흐름이 붙잡은 글꼴)와 문서 바뀜(창고·기억을 비우고 판정 워커를 끝낸다)을 잇는다. wire-app.ts 가 부른다
// (잇기를 시험할 수 있게 모듈로 둔다 — line-parts.ts 와 같은 까닭). 엔진 다시 등록의 바이트 출처(glyphFontSource)는 wire-app 이 엔진을 만들 때 넘긴다.
import { parseGlyphFontKey } from "../core/glyph-font-key.ts";
import type { FontKey } from "../core/objects.ts";
import type { EngineClient } from "../engine/client.ts";
import type { PdfAssets } from "../judge/pdf-glyph-table.ts";
import { onDocumentChange } from "./asset-release.ts";
import type { AppStore } from "./app-store.ts";
import type { FontStore } from "./font-store.ts";
import type { FontBytesSource } from "./glyph-font-registry-client.ts";
import { resetGlyphFonts, watchGlyphFontRelease } from "./glyph-font-release.ts";
import { createGlyphFontStore, type GlyphFontStore } from "./glyph-font-store.ts";
import { createJudgeLanes, type JudgeClient, type JudgeLanes } from "./judge-client.ts";
import { createLineFontFlow, type LineFontFlow, type LineFontFlowDeps } from "./line-font-flow.ts";
import { createLineFontMemory, type LineFontMemory } from "./line-font-memory.ts";

export interface GlyphFontParts {
  readonly userFonts: GlyphFontStore;
  readonly memory: LineFontMemory;
  readonly fontFlow: LineFontFlow;
  /** 줄 고르기의 판정 워커 클라이언트(처음 부를 때 만든다. [모두 바꾸기] 정책은 같은 워커의 다른 소유자) */
  readonly judge: () => JudgeClient;
  /** 원본 바이트와 암호(흐름이 판정 워커에 넘긴다) */
  readonly pdf: LineFontFlowDeps["pdf"];
  dispose(): void;
}

export interface GlyphFontPartsDeps {
  readonly store: Pick<AppStore, "getState" | "subscribe">;
  readonly engine: Pick<EngineClient, "lineFontSample" | "forgetFonts" | "passwordOf">;
  readonly owned: LineFontFlowDeps["owned"];
  /** 화면이 쥔 원본 파일을 다시 읽는다(open-flow reload) */
  readonly reload: (sourceId: string) => Promise<ArrayBuffer | null>;
  readonly local: LineFontFlowDeps["local"];
  readonly assets: PdfAssets;
  /** 판정 워커 묶음을 만든다(시험용 — 기본은 createJudgeLanes) */
  readonly judgeLanes?: () => JudgeLanes;
}

/** 엔진 다시 등록(withFontRetry)의 바이트 출처: 보유 글꼴은 보유 창고(받은 것만), 사용자 글꼴은 사용자 글꼴 창고 */
export function glyphFontSource(owned: { bytes(key: FontKey): Uint8Array | null }, user: Pick<GlyphFontStore, "bytes">): FontBytesSource {
  return {
    bytes(key) {
      const parsed = parseGlyphFontKey(key);
      if (parsed === null) return null;
      return parsed.kind === "owned" ? owned.bytes(parsed.font) : user.bytes(key);
    },
  };
}

export function createGlyphFontParts(deps: GlyphFontPartsDeps): GlyphFontParts {
  const userFonts = createGlyphFontStore();
  const memory = createLineFontMemory();
  // 판정 워커 하나를 줄 고르기와 [모두 바꾸기] 정책이 서로 다른 소유자로 함께 쓴다(judge-client.ts 머리말 — 최종 수정 2)
  let lanes: JudgeLanes | null = null;
  let lineJudge: JudgeClient | null = null;
  let replaceJudge: JudgeClient | null = null;
  const pool = (): JudgeLanes => (lanes ??= (deps.judgeLanes ?? createJudgeLanes)());
  const judge = (): JudgeClient => (lineJudge ??= pool().lane());
  const pdf: LineFontFlowDeps["pdf"] = async (sourceId) => {
    const buf = await deps.reload(sourceId);
    if (buf === null) return null;
    const password = deps.engine.passwordOf(sourceId);
    return { bytes: new Uint8Array(buf), ...(password === undefined ? {} : { password }) };
  };
  const present = () => deps.store.getState().doc?.history.present;
  const fontFlow = createLineFontFlow({ engine: deps.engine, judge, replaceJudge: () => (replaceJudge ??= pool().lane()), owned: deps.owned, userFonts, memory, local: deps.local, present, pdf, assets: deps.assets });
  const forget = (keys: Parameters<EngineClient["forgetFonts"]>[0]) => deps.engine.forgetFonts(keys);
  const offRelease = watchGlyphFontRelease(deps.store, userFonts, { forget, memory, extraKeep: fontFlow.pending, extraChanged: fontFlow.onPendingChange });
  const offDoc = onDocumentChange(deps.store, () => {
    fontFlow.clearPending();
    resetGlyphFonts(userFonts, memory, forget);
    lanes?.dispose();
  });
  return {
    userFonts, memory, fontFlow, judge, pdf,
    dispose() {
      offRelease();
      offDoc();
      lanes?.dispose();
    },
  };
}
