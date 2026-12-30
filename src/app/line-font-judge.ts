// 글꼴 흐름의 판정 걸음(4단계 C 과제 10 — D3′·D15·D19): 조각마다 판정 입력을 짓고(엔진 lineFontSample 의 조각·폭 표 + 판정 워커의 PDF.js 글자표
// — 조각·편집하는 쪽마다 한 번, 기억에 둔다), 후보 글꼴을 조각마다 판정해 (조각, 글꼴) 판정 기억에 남긴다. 기억에 판정이 있으면 다시 판정하지 않는다.
// 판정할 수 없는 조각(내장 안 됨·간접 사전 아님·Type 3 — judgeable 거짓)은 unknown 으로 둔다. 진행은 상태(judging)와 정책의 비율(0..1)로 알린다.
import type { DocState } from "../core/doc-state.ts";
import type { GlyphFontKey } from "../core/glyph-font-key.ts";
import { samplePages } from "../core/glyph-sample.ts";
import type { FontSlot, GlyphNeed } from "../core/line-info.ts";
import type { FontSample, JudgeStep, JudgeVerdict } from "../judge/same-font.ts";
import type { FontChoiceState, LineFontFlowDeps, OwnedFetch } from "./line-font-flow.ts";

/** 판정 진행의 바깥 차례: of 개 가운데 at 번째(1부터 — 과제 11 수정 1 I1) */
export interface JudgingUnit { readonly at: number; readonly of: number }
/** 살피기·찾기처럼 차례가 하나뿐인 진행 */
export const ONE_UNIT: JudgingUnit = Object.freeze({ at: 1, of: 1 });

/** 판정 입력을 모을 원본·쪽(편집하는 쪽 index, 원본 쪽 수 total) */
export interface SampleLoc { readonly sourceId: string; readonly index: number; readonly total: number }

/** 흐름 한 번의 문맥. 정책(replacePolicy)은 onState 가 아무것도 하지 않고 onProgress 로만 알린다 */
export interface Run {
  readonly deps: LineFontFlowDeps;
  readonly loc: SampleLoc | null;
  readonly signal: AbortSignal;
  readonly onState: (s: FontChoiceState) => void;
  readonly onProgress?: (ratio: number) => void;
  /** 고르고 아직 이력에 넣지 않은 사용자 글꼴을 붙잡는다(놓기가 바이트를 놓지 않게 — glyph-font-release.ts 의 extraKeep) */
  readonly hold: (key: GlyphFontKey) => void;
}

/** 쪽을 모를 때(정책·start 없이 부른 흐름): 첫 조각 열쇠의 원본(`${원본 번호}:${참조}`)의 앞 쪽(index 0 — 앞 5쪽) */
export function slotLoc(state: DocState | undefined, needs: readonly GlyphNeed[]): SampleLoc | null {
  const key = needs[0]?.slot.key ?? "";
  const sourceId = key.slice(0, Math.max(0, key.lastIndexOf(":")));
  const total = state?.sources[sourceId]?.pageCount;
  return total === undefined ? null : { sourceId, index: 0, total };
}

const UNJUDGEABLE = { ok: false, why: "판정할 수 없는 조각" } as const;

/** 조각의 판정 입력. 지을 수 없으면 null(원본을 화면이 놓았으면 기억하지 않는다 — 다음에 다시) */
async function sampleFor(run: Run, slot: FontSlot): Promise<FontSample | null> {
  const { deps, loc, signal } = run;
  if (loc === null) return null;
  const key = `${slot.key}@${loc.index}`;
  const have = deps.memory.sample(key);
  if (have !== undefined) return have.ok ? have.sample : null;
  const side = await deps.engine.lineFontSample(loc.sourceId, loc.index, slot.key, signal);
  if (!side.slot.judgeable) {
    deps.memory.setSample(key, UNJUDGEABLE);
    return null;
  }
  const pdf = await deps.pdf(loc.sourceId);
  if (pdf === null) return null;
  const { sample } = await deps.judge().sample({
    pdf: pdf.bytes, ...(pdf.password === undefined ? {} : { password: pdf.password }), pages: samplePages(loc.index, loc.total),
    side: { names: side.names, nonEmbeddedNames: side.nonEmbeddedNames, identity: side.identity, widths: side.widths }, assets: deps.assets,
  }, signal);
  deps.memory.setSample(key, sample);
  return sample.ok ? sample.sample : null;
}

/** 판정 단계(1~3)의 진행을 조각 하나 안의 0..1 로 */
const stepRatio = (s: JudgeStep): number => (s.at - 1 + (s.total > 0 ? Math.min(1, s.done / s.total) : 0)) / 3;

async function judgeOne(run: Run, slot: FontSlot, key: GlyphFontKey, font: { bytes: Uint8Array; face: number }, report: (s: JudgeStep) => void): Promise<JudgeVerdict> {
  if (!slot.judgeable || !slot.embedded) return "unknown";
  const sample = await sampleFor(run, slot);
  if (sample === null) return "unknown";
  const r = await run.deps.judge().judge(sample, font, report, run.signal);
  run.deps.memory.setVerdict(slot.key, key, r.verdict); // 취소는 클라이언트가 AbortError 로 던진다(판정 워커는 신호 없이 판정) — 여기까지 오면 끝난 판정
  return r.verdict;
}

/**
 * 글꼴 하나를 모든 조각에 판정한다(기억에 있으면 그것). name: 진행 문구의 글꼴 이름. outer: 이 글꼴이 후보 몇 개 가운데 몇 번째인가(보유 후보 차례 —
 * 진행 상태의 unit 은 후보 × 조각으로 센다, 과제 11 수정 1 I1). fetch: 보유 후보면 받은 그 글꼴(진행 상태에 실어 받기 몫을 채운다 — 과제 13 수정 1)
 */
export async function judgeSlots(
  run: Run, slots: readonly FontSlot[], key: GlyphFontKey, font: { bytes: Uint8Array; face: number }, name: string, outer: JudgingUnit = ONE_UNIT, fetch?: OwnedFetch,
): Promise<void> {
  for (let i = 0; i < slots.length; i++) {
    const slot = slots[i]!;
    if (run.deps.memory.verdict(slot.key, key) !== undefined) continue;
    const report = (s: JudgeStep): void => {
      const unit = { at: (outer.at - 1) * slots.length + i + 1, of: outer.of * slots.length };
      run.onState({ step: "judging", at: s.at, done: s.done, total: s.total, name, unit, ...(fetch === undefined ? {} : { fetch }) });
      run.onProgress?.((i + stepRatio(s)) / slots.length);
    };
    report({ at: 1, done: 0, total: 0 });
    const v = await judgeOne(run, slot, key, font, report);
    if (!slot.judgeable || !slot.embedded) run.deps.memory.setVerdict(slot.key, key, v);
  }
}
