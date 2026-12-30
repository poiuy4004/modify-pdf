// [모두 바꾸기]의 글꼴 정책(4단계 C D23·D23a — 과제 9 의 ReplaceFontPolicy 를 글꼴 흐름으로 구현): ① 세션 기억 ② 보유 글꼴 후보 판정 통과
// ③ allowFallback 일 때만 대체(보유 글꼴 바이트를 스스로 받는다). 사용자에게 묻지 않는다 — 상태를 내지 않고 비율(0..1, 유한한 값으로 묶음)만 알린다.
// 판정 입력을 모을 쪽: GlyphNeed 에는 쪽이 없어 원본 앞 쪽(index 0 — samplePages 가 앞 5쪽)만 본다. 조각이 뒤쪽에만 찍혔으면 판정 입력이
// 비어 unknown(자동 선택 없음 — 안전 쪽). 끊기면(signal) 던진다. 엔진·판정 워커 오류는 그 조각의 자동 선택을 하지 않는다(null).
// 판정 워커는 줄 고르기와 함께 쓰되 다른 소유자(deps.replaceJudge)로 묻는다 — 줄 고르기가 시작돼도 정책의 판정이 끊기지 않는다(최종 수정 2).
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import { parseGlyphFontKey } from "../core/glyph-font-key.ts";
import type { FlowCore } from "./line-font-flow.ts";
import { namesOf, remember, remembered } from "./line-font-decide.ts";
import { slotLoc, type Run } from "./line-font-judge.ts";
import { fallbackChoice, tryOwned } from "./line-font-owned.ts";
import type { ReplaceFontPolicy } from "./replace-font-policy.ts";
import { abortError, untilAborted } from "./until-aborted.ts";

const clamp = (r: number): number => (Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0);

async function automatic(core: FlowCore, r: Run, needs: readonly GlyphNeed[]): Promise<LineFontChoice | null> {
  try {
    const c = await tryOwned(r, needs);
    if (c !== null) remember(core.deps.memory, needs, c);
    return c;
  } catch (e) {
    if (r.signal.aborted) throw abortError();
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    return null;
  }
}

/** 대체 글꼴: 보유 글꼴 바이트를 받은 뒤에만(엔진 다시 등록이 창고에서 읽는다). 기억에는 남기지 않는다(사용자가 고르지 않았다) */
async function fallbackReady(core: FlowCore, needs: readonly GlyphNeed[], signal: AbortSignal): Promise<LineFontChoice | null> {
  const c = fallbackChoice(needs);
  const parsed = parseGlyphFontKey(c.key);
  if (parsed?.kind !== "owned") return null;
  return core.deps.owned.bytes(parsed.font) !== null || (await untilAborted(core.deps.owned.ensure(parsed.font), signal)) ? c : null;
}

/** 정책은 줄 고르기와 다른 판정 소유자(replaceJudge)로 판정한다(최종 수정 2) */
function policyDeps(core: FlowCore): FlowCore["deps"] {
  const judge = core.deps.replaceJudge;
  return judge === undefined ? core.deps : { ...core.deps, judge };
}

export function createReplacePolicy(core: FlowCore, allowFallback: boolean): ReplaceFontPolicy {
  return {
    allowFallback,
    async choose(needs, signal, onProgress) {
      if (signal.aborted) throw abortError();
      const mem = remembered(needs, core.deps.memory, namesOf(core.deps.userFonts));
      if (mem !== null) return mem;
      const report = onProgress === undefined ? undefined : (x: number) => onProgress(clamp(x));
      const r: Run = { deps: policyDeps(core), loc: slotLoc(core.deps.present(), needs), signal, onState: () => {}, hold: () => {}, ...(report ? { onProgress: report } : {}) };
      const c = await automatic(core, r, needs);
      if (signal.aborted) throw abortError();
      if (c !== null || !allowFallback) return c;
      return fallbackReady(core, needs, signal);
    },
  };
}
