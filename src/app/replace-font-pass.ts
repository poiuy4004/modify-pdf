// [모두 바꾸기] 요약의 둘째 걸음(4단계 C 과제 9 — 계획 D23·D23a). 첫 걸음의 쪽 답에서 glyph-missing 곳의 needs(D20)를 모아 조각마다 글꼴 정책에
// 한 번 묻고(곳들의 글자를 모아), 고른 선택으로 풀리는 곳(조각이 모두 같은 선택 — core/glyph-font-choice.ts, 엔진과 같은 규칙, 수정 1 m2)이 있는 쪽만
// 그 쪽 조각의 선택(fonts)과 함께 다시 묻는다. 정책이 대체를 주어도 allowFallback 이 꺼져 있으면 쓰지 않는다. 사용자에게 묻지 않는다.
// 진행(수정 1 m4 — D23a): 둘째 단계 띠를 처음에 정한 일의 양(조각 수 M + 글꼴 필요 쪽 수 K₀ — 늘리지 않는다)으로 나눠, 조각 걸음 "조각 n/M"(정책의
// 조각 하나 안 진행도 그 조각 몫에 환산 — 수정 1 I1) 다음 쪽 걸음 "쪽 n/K"(다시 묻지 않는 쪽은 쪽 걸음에 들어갈 때 곧바로 센다).
// 끊김·상태 바뀜은 deps.check 가 던진다(정책을 묻기 앞뒤·다시 묻기 앞마다, 정책이 던졌을 때). 정책에는 요약의 signal 을 넘긴다. 다시 묻는 일(ask)은
// 쪽 답을 갈아 끼운다 — 넣는 일은 적용(apply)뿐이다.
import { choiceFor } from "../core/glyph-font-choice.ts";
import { isLineFontChoice, type LineFontChoice } from "../core/glyph-font-key.ts";
import type { PageId } from "../core/doc-state.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import type { ReplaceResultShape } from "../core/line-replace-summary.ts";
import type { ReplaceFontPolicy } from "./replace-font-policy.ts";
import type { ProgressTracker } from "./replace-progress.ts";

export interface FontPassDeps {
  readonly policy: ReplaceFontPolicy;
  /** 요약의 [취소] — 정책에 넘긴다 */
  readonly signal: AbortSignal;
  /** 그 쪽을 fonts 와 함께 다시 묻고 쪽 답을 갈아 끼운다 */
  readonly ask: (page: PageId, fonts: Readonly<Record<string, LineFontChoice>>) => Promise<void>;
  /** 둘째 단계 진행(걸음·n/N·띠 안 비율) */
  readonly progress: ProgressTracker["fonts"];
  /** 끊겼거나 상태가 바뀌었으면 던진다 */
  readonly check: () => void;
}

/** 쪽마다 glyph-missing 곳들의 needs(곳 하나 = 목록 하나). needs 가 없는 곳은 뺀다 */
function placeNeeds(results: ReadonlyMap<PageId, ReplaceResultShape>): Map<PageId, (readonly GlyphNeed[])[]> {
  const out = new Map<PageId, (readonly GlyphNeed[])[]>();
  for (const [page, r] of results) {
    const lists = r.places.flatMap((p) => (p.outcome?.ok === false && p.outcome.reason === "glyph-missing" && (p.outcome.needs?.length ?? 0) > 0 ? [p.outcome.needs!] : []));
    if (lists.length > 0) out.set(page, lists);
  }
  return out;
}

/** 조각마다 한 need(처음 나온 차례, 글자는 곳들의 것을 모아 처음 차례로 한 번씩) */
function slotNeeds(byPage: ReadonlyMap<PageId, (readonly GlyphNeed[])[]>): GlyphNeed[] {
  const out = new Map<string, { slot: GlyphNeed["slot"]; chars: string[] }>();
  for (const lists of byPage.values()) {
    for (const n of lists.flat()) {
      const g = out.get(n.slot.key) ?? { slot: n.slot, chars: [] };
      for (const c of n.chars) if (!g.chars.includes(c)) g.chars.push(c);
      out.set(n.slot.key, g);
    }
  }
  return [...out.values()];
}

/** 둘째 걸음. glyph-missing 곳(needs 있음)이 없으면 아무것도 하지 않는다(진행도 내지 않는다 — 둘째 단계가 없다) */
export async function fontPass(results: ReadonlyMap<PageId, ReplaceResultShape>, deps: FontPassDeps): Promise<void> {
  const byPage = placeNeeds(results);
  const slots = slotNeeds(byPage);
  if (slots.length === 0) return;
  const units = slots.length + byPage.size;
  const chosen = await chooseSlots(slots, deps, units);
  const again = [...byPage].filter(([, lists]) => lists.some((l) => choiceFor(l, (k) => chosen.get(k)) !== null));
  const base = slots.length + byPage.size - again.length;
  deps.progress("font-pages", 0, again.length, base / units);
  for (const [i, [page, lists]] of again.entries()) {
    deps.check();
    const keys = new Set(lists.flat().map((n) => n.slot.key));
    await deps.ask(page, Object.fromEntries([...chosen].filter(([k]) => keys.has(k))));
    deps.progress("font-pages", i + 1, again.length, (base + i + 1) / units);
  }
}

/** 조각 걸음: 조각마다 정책에 묻는다(진행 "조각 n/M" — 정책의 조각 안 진행 r 은 (n + r)/units 로). 쓸 수 있는 선택만 남긴다 */
async function chooseSlots(slots: readonly GlyphNeed[], deps: FontPassDeps, units: number): Promise<Map<string, LineFontChoice>> {
  const chosen = new Map<string, LineFontChoice>();
  const m = slots.length;
  deps.progress("font-slots", 0, m, 0);
  for (const [i, need] of slots.entries()) {
    deps.check();
    let c: LineFontChoice | null;
    // 진행 콜백은 이 choose 호출 동안만 산다(수정 2 n2 — 끝난 뒤·끊긴 뒤 늦게 온 진행이 문구를 "조각"으로 되돌리거나 이벤트를 더 내지 않게).
    // 유한하지 않은 값은 0 으로(수정 2 n1)
    let live = true;
    const onProgress = (r: number) => {
      if (live && !deps.signal.aborted) deps.progress("font-slots", i, m, (i + (Number.isFinite(r) ? Math.min(1, Math.max(0, r)) : 0)) / units);
    };
    try {
      c = await deps.policy.choose([need], deps.signal, onProgress);
    } catch (e) {
      deps.check(); // 끊겨서 던졌으면 cancelled 로
      throw e;
    } finally {
      live = false;
    }
    deps.check();
    if (c !== null && isLineFontChoice(c) && (c.tag !== "fallback" || deps.policy.allowFallback)) chosen.set(need.slot.key, c);
    deps.progress("font-slots", i + 1, m, (i + 1) / units);
  }
  return chosen;
}
