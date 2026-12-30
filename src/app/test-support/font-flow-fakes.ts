// 시험 전용(4단계 C 과제 10): 글꼴 흐름(line-font-flow.ts)의 가짜 엔진·판정 클라이언트·보유 글꼴 창고·이 PC 의 글꼴.
import { createDocState, type DocState } from "../../core/doc-state.ts";
import type { FontKey } from "../../core/objects.ts";
import type { FontSlot } from "../../core/line-info.ts";
import type { FaceInfo } from "../../judge/font-inspect.ts";
import type { InspectResult } from "../../judge/judge-protocol.ts";
import type { FontSample, JudgeResult, JudgeVerdict } from "../../judge/same-font.ts";
import type { FontState } from "../font-store.ts";
import { createGlyphFontStore } from "../glyph-font-store.ts";
import type { JudgeClient } from "../judge-client.ts";
import type { LineFontFlowDeps } from "../line-font-flow.ts";
import { createLineFontMemory } from "../line-font-memory.ts";
import type { LocalFontsResult } from "../local-fonts.ts";

export const STATE: DocState = createDocState({ id: "doc-1", name: "a.pdf", byteLength: 10, pageCount: 8 });
export const PAGE = "doc-1:6";

export const slot = (ref: string, baseName: string, over: Partial<FontSlot> = {}): FontSlot => ({
  key: `doc-1:${ref}`, baseName, embedded: true, kind: "type0", serif: null, bold: null, judgeable: true, ...over,
});
export const face = (index: number, postscriptName: string, over: Partial<FaceInfo> = {}): FaceInfo => ({
  index, postscriptName, fullName: postscriptName, family: postscriptName.split("-")[0]!, subfamily: "Regular", embed: "installable", variable: false, glyphs: 100, ...over,
});
const result = (verdict: JudgeVerdict): JudgeResult => ({ verdict, why: "", compared: 5, missing: 0, unreadable: 0, rescued: 0, widthMax: 0, outlineMax: 0 });
const SAMPLE: FontSample = { glyphs: [], identity: true };

/** 판정: 바이트 첫 값(글꼴을 가르는 표식) → 조각 열쇠 → 판정. 없으면 reject */
export type Verdicts = Record<number, Record<string, JudgeVerdict>>;

export function fakeJudge(verdicts: Verdicts, inspect: (bytes: Uint8Array) => InspectResult) {
  const calls = { inspect: 0, sample: [] as string[], judge: [] as { slot: string; mark: number; face: number }[] };
  let slotOfSample = new Map<FontSample, string>();
  const client: JudgeClient = {
    inspect: async (bytes) => (calls.inspect++, inspect(bytes)),
    async sample(input) {
      const s: FontSample = { ...SAMPLE };
      const key = `doc-1:${input.side.names[0]}`;
      calls.sample.push(key);
      slotOfSample.set(s, key);
      return { sample: { ok: true, sample: s, font: "f", agree: 0, total: 0 }, counts: { float16: 0, float32: 1 } };
    },
    async judge(sample, font, onStep, signal) {
      const key = slotOfSample.get(sample) ?? "?";
      calls.judge.push({ slot: key, mark: font.bytes[0]!, face: font.face });
      onStep({ at: 1, done: 0, total: 1 });
      await Promise.resolve();
      if (signal?.aborted) throw new DOMException("멈춤", "AbortError");
      return result(verdicts[font.bytes[0]!]?.[key] ?? "reject");
    },
    dispose: () => { slotOfSample = new Map(); },
  };
  return { client, calls };
}

export function fakeOwned(loaded: readonly FontKey[], ensureOk = true) {
  const bytes = new Map<FontKey, Uint8Array>(loaded.map((k, i) => [k, new Uint8Array([100 + i])]));
  const ensured: FontKey[] = [];
  return {
    ensured,
    store: {
      bytes: (k: FontKey) => bytes.get(k) ?? null,
      state: (k: FontKey): FontState => (bytes.has(k) ? { status: "ready" } : { status: "loading", received: 5, total: 10 }),
      async ensure(k: FontKey) {
        ensured.push(k);
        if (ensureOk) bytes.set(k, new Uint8Array([200 + ensured.length]));
        return ensureOk;
      },
      subscribe: () => () => {},
    },
  };
}

export function flowDeps(o: { judge: JudgeClient; owned: LineFontFlowDeps["owned"]; local?: LocalFontsResult; available?: boolean; permission?: () => Promise<string> }) {
  const engineCalls: string[] = [];
  const userFonts = createGlyphFontStore();
  const memory = createLineFontMemory();
  const deps: LineFontFlowDeps = {
    engine: {
      async lineFontSample(_sourceId, index, font) {
        engineCalls.push(`${font}@${index}`);
        const ref = font.slice(font.indexOf(":") + 1);
        return { slot: slot(ref, "x"), names: [ref], nonEmbeddedNames: [], identity: true, widths: [], unreadable: 0 };
      },
    },
    judge: () => o.judge,
    owned: o.owned,
    userFonts,
    memory,
    local: { available: () => o.available ?? true, find: async () => o.local ?? { kind: "none" }, ...(o.permission === undefined ? {} : { permission: o.permission }) },
    present: () => STATE,
    pdf: async () => ({ bytes: new Uint8Array([9]) }),
    assets: { cMapUrl: "c/", standardFontDataUrl: "s/" },
  };
  return { deps, engineCalls, userFonts, memory };
}
