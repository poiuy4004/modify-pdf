// 보유 글꼴 후보 판정(4단계 C D16·D19 ②): 모든 조각의 이름에 맞는 보유 글꼴(ownedCandidates — 첫 조각의 차례, 굵기는 조각의 꼴 정보)을 차례로 받아
// (3단계 받기 — 아직 없으면 판정 일의 받기 걸음, 받기가 취소·실패하면 거기서 멈추고, signal 이 끊기면 기다림만 멈춘다) 판정 워커로 판정한다. 판정 기억으로 imported 가 되는 첫 후보를 고른다.
import { fallbackFor, ownedCandidates } from "../core/font-name-fold.ts";
import { ownedKey, type LineFontChoice } from "../core/glyph-font-key.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import type { FontKey } from "../core/objects.ts";
import { FONT_FILES } from "./font-manifest.ts";
import { decideTag } from "./line-font-decide.ts";
import { judgeSlots, type JudgingUnit, type Run } from "./line-font-judge.ts";
import { untilAborted } from "./until-aborted.ts";

/** 모든 조각의 후보에 드는 보유 글꼴(첫 조각의 차례) */
function candidates(needs: readonly GlyphNeed[]): FontKey[] {
  const lists = needs.map((n) => ownedCandidates(n.slot.baseName, n.slot.bold));
  return [...(lists[0] ?? [])].filter((k) => lists.every((l) => l.includes(k)));
}

/**
 * 보유 글꼴 바이트를 받는다(이미 있으면 곧바로). 받는 동안 화면에는 판정 일의 받기 걸음(judging + fetch — 받은 바이트 / 글꼴 파일 크기, 과제 13 수정 1)을,
 * 정책에는 받은 비율의 절반까지를 알린다(나머지 절반은 판정). [취소]가 받기까지 끊는 것은 화면 몫(fetchToCancel — 끊긴 동작만으로는 공유 받기를 끊지 않는다)
 */
async function ownedBytes(run: Run, k: FontKey, name: string, unit: JudgingUnit): Promise<Uint8Array | null> {
  const { owned } = run.deps;
  const have = owned.bytes(k);
  if (have !== null) return have;
  const total = FONT_FILES[k].bytes;
  const step = (received: number) => run.onState({ step: "judging", at: 1, done: 0, total: 0, name, unit, fetch: { key: k, received: Math.min(received, total), total } });
  step(0);
  let shown = 0;
  const off = owned.subscribe(() => {
    const s = owned.state(k);
    if (s.status !== "loading" || s.total <= 0) return;
    const r = Math.min(1, s.received / s.total);
    run.onProgress?.(r / 2);
    const received = Math.floor(r * total);
    if (received > shown && received < total) step((shown = received)); // 단조 — 끝(total)은 판정 상태가 채운다
  });
  try {
    if (await untilAborted(owned.ensure(k), run.signal)) return owned.bytes(k); // 끊기면 AbortError(흐름은 ask, 정책은 던진다)
    if (owned.state(k).status === "failed") throw new OwnedFetchError(k); // 받기 실패는 오류(흐름은 failed + 다시 시도) — 취소면 null
    return null;
  } finally {
    off();
  }
}

/** 보유 글꼴 후보를 받지 못했다(실패 — 취소가 아니다). 흐름은 "글꼴을 받지 못했습니다" + [다시 시도](과제 11 수정 1 Minor 1) */
export class OwnedFetchError extends Error {
  readonly font: FontKey;
  constructor(font: FontKey) {
    super(`보유 글꼴을 받지 못했습니다: ${font}`);
    this.font = font;
  }
}

/** imported 가 되는 첫 보유 후보. 없거나 받기가 취소되면 null, 받기가 실패하면 OwnedFetchError */
export async function tryOwned(run: Run, needs: readonly GlyphNeed[]): Promise<LineFontChoice | null> {
  const list = candidates(needs);
  for (const [ci, k] of list.entries()) {
    const name = FONT_FILES[k].label;
    const bytes = await ownedBytes(run, k, name, { at: ci * needs.length + 1, of: list.length * needs.length }); // 그 후보의 첫 칸(judgeSlots 와 같은 셈)
    if (bytes === null || run.signal.aborted) return null;
    const key = ownedKey(k);
    const progress = run.onProgress;
    const fetched = { key: k, received: FONT_FILES[k].bytes, total: FONT_FILES[k].bytes };
    await judgeSlots({ ...run, ...(progress ? { onProgress: (r: number) => progress(0.5 + r / 2) } : {}) }, needs.map((n) => n.slot), key, { bytes, face: 0 }, name, { at: ci + 1, of: list.length }, fetched);
    if (decideTag(needs, key, [], run.deps.memory) === "imported") return { key, tag: "imported", name };
  }
  return null;
}

/** 대체 글꼴(D16 — 첫 조각의 꼴 정보) */
export function fallbackChoice(needs: readonly GlyphNeed[]): LineFontChoice {
  const k = needs.length > 0 ? fallbackFor(needs[0]!.slot) : "sans-400";
  return { key: ownedKey(k), tag: "fallback", name: FONT_FILES[k].label };
}
