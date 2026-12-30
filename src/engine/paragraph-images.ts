// 그림 패치와 겹치는 문단·줄 편집 빼기(5단계 D 과제 9 — 계획 D12′·D7, 검토 I2·m2). 바깥 고리 하나로 돈다: 계산 → 겹침이 없으면 끝,
// 있으면 받아진 문단 가운데 겹친 계획을 실은 것을 image-overlap 으로 빼고, 없으면 줄 편집 가운데 겹치게 한 것(image-edit-overlap.ts 의 culprits —
// 줄 편집 줄만 고른다)을 뺀다. 줄 편집을 뺀 뒤 되살아난 문단(taken 이 풀림)이 겹치면 다음 차례에 그 문단을 뺀다. 차례마다 문단이나 줄 편집이 하나
// 이상 빠지므로 (문단 수 + 줄 편집 수 + 1)번 안에 끝나고, 던지지 않는다(겹침은 언제나 거절로 끝난다).
import { culprits, merged, patchesClash } from "./image-edit-overlap.ts";
import type { Patch } from "./line-patch.ts";
import type { Computed } from "./line-requests.ts";
import type { ParagraphOutcome } from "./paragraph-apply.ts";
import type { ParagraphInput } from "./paragraph-plan.ts";
import type { LineEditInput } from "./protocol.ts";

const IMAGE_OVERLAP: ParagraphOutcome = Object.freeze({ ok: false, reason: "image-overlap" });
const byLine = (edits: readonly LineEditInput[]): LineEditInput[] => [...edits].sort((a, b) => a.line - b.line);

/** 받아진 문단(kept 의 k 번째가 ok) 가운데 그림 패치와 겹친 계획(도장 패치 포함)을 실은 것 — 거절된 문단은 까닭을 바꾸지 않는다(m2) */
function clashingParagraphs(c: Computed, kept: readonly number[], paragraphs: readonly ParagraphInput[], images: readonly Patch[]): number[] {
  const lines = new Set(c.result!.plans.filter((p) => patchesClash(p.stamp === undefined ? p.patches : [...p.patches, p.stamp.patch], images)).map((p) => p.line));
  return kept.filter((i, k) => c.paragraphs[k]?.ok === true && paragraphs[i]!.lines.some((n) => lines.has(n)));
}

/** 이번 차례에 뺄 것: 겹친 문단 → 겹치게 한 줄 편집 → (줄 편집이 없으면) 남은 문단 모두. 아무것도 남지 않았으면 빈 것 */
function toDrop(c: Computed, alive: readonly LineEditInput[], kept: readonly number[], paragraphs: readonly ParagraphInput[], images: readonly Patch[]): { paras: number[]; lines: number[] } {
  const paras = clashingParagraphs(c, kept, paragraphs, images);
  if (paras.length > 0) return { paras, lines: [] };
  if (alive.length > 0) {
    const lines = culprits(c.result!, alive, images);
    return { paras: [], lines: lines.length > 0 ? lines : alive.map((e) => e.line) };
  }
  return { paras: [...kept], lines: [] };
}

/**
 * 그림 패치와 겹치는 문단과 줄 편집을 빼며 다시 계산한다. first = 모든 편집의 계산, compute = (줄 편집, 문단) 의 그림 없는 계산(computeRaw).
 * 결과의 outcomes 는 줄 편집의 줄 번호 차례(computeLines 와 같다), paragraphs 는 받은 차례 그대로
 */
export async function avoidImagesWithParagraphs(
  first: Computed, edits: readonly LineEditInput[], paragraphs: readonly ParagraphInput[], images: readonly Patch[],
  compute: (edits: readonly LineEditInput[], paragraphs: readonly ParagraphInput[]) => Promise<Computed>,
): Promise<Computed> {
  const refused = new Set<number>(), dropped = new Set<number>();
  let now = first, kept = paragraphs.map((_, i) => i);
  for (;;) {
    if (now.result === null || !patchesClash(now.result.patches, images)) break;
    const alive = byLine(edits.filter((e) => !refused.has(e.line)));
    const d = toDrop(now, alive, kept, paragraphs, images);
    if (d.paras.length === 0 && d.lines.length === 0) break; // 남은 편집이 없다 — 패치도 없어야 하므로 닿지 않는다(겹 안전장치: 던지지 않는다)
    for (const i of d.paras) dropped.add(i);
    for (const n of d.lines) refused.add(n);
    kept = kept.filter((i) => !dropped.has(i));
    now = await compute(edits.filter((e) => !refused.has(e.line)), kept.map((i) => paragraphs[i]!));
  }
  const at = new Map(kept.map((i, k) => [i, k] as const));
  const outcomes = paragraphs.map((_, i) => (at.has(i) ? now.paragraphs[at.get(i)!]! : IMAGE_OVERLAP));
  if (refused.size === 0) return { ...now, paragraphs: outcomes };
  return { ...now, result: merged(now.view, now.result, edits, refused), paragraphs: outcomes };
}
