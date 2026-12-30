// src/engine/paragraph-apply.ts
// 한 쪽의 줄 편집 + 문단 편집을 함께 계산한다(5단계 D — 계획 D7, GC19). 문단마다 계획(planParagraph)을 세워 그 지우기·도장 편집들을 줄 편집과 한 목록으로
// 4단계 길(applyLineFormats — 재시도·서식 단계 포함)에 넣는다. 문단은 전부 쓰이거나 전혀 쓰이지 않는다: 문단의 편집 가운데 하나라도 거절되면(계획 때든
// 적용·확인 때든) 그 문단의 편집을 모두 빼고 다시 계산한다. 문단이 이미 받은 줄 편집을 밀어내면(줄 편집만이면 받아지던 것의 결과가 달라짐) 범인 문단을
// conflict 로 뺀다(D7 — paragraph-displace.ts). 차례마다 문단이 하나 이상 빠지므로 (문단 수 + 1)번 안에 끝난다.
import type { ParagraphVerdict } from "../core/paragraph-edits.ts";
import type { Box4, ParagraphFlowLine } from "../core/paragraph-info.ts";
import { relayoutLine, type ApplyResult, type EditOutcome, type PageModel } from "./line-apply.ts";
import { applyLineFormats } from "./line-format-apply.ts";
import type { NeedEntry } from "./line-glyph-plan.ts";
import type { EditInput } from "./line-plan.ts";
import { culpritOf, displaced, outcomesBy } from "./paragraph-displace.ts";
import { intersects } from "./paragraph-grow.ts";
import { planParagraph, type ParagraphInput, type ParagraphPlan, type ParagraphRefused, type PlanEnv } from "./paragraph-plan.ts";
import { shapeOf } from "./paragraph-shape.ts";

export type ParagraphOutcome =
  | { readonly ok: true; readonly verdict: ParagraphVerdict; readonly unchanged: boolean; readonly flow: readonly ParagraphFlowLine[]; readonly overlaps: readonly Box4[]; readonly box: Box4 }
  | ParagraphRefused;

/**
 * 문단의 글자를 새 글자 모으기에 넘긴다(열쇠 = 첫 줄): 본뜰 글자는 마지막 줄 첫 글자(planParagraph 와 같다). 도장 편집은 글꼴 선택을 싣지 않으므로
 * 문단 글의 새 글자는 이 항목으로만 모인다. 지문이 어긋나거나 꼴이 서지 않는 문단, 줄 편집과 줄을 함께 쓰거나 앞 문단과 첫 줄이 같은 문단은 넘기지 않는다(계획이 거절한다)
 */
export function paragraphNeedEntries(model: PageModel, paragraphs: readonly ParagraphInput[], lineEdits: readonly EditInput[] = []): NeedEntry[] {
  const out: NeedEntry[] = [];
  const taken = new Set(lineEdits.map((e) => e.line)); // planEach 의 taken 과 같다: 줄 편집과 줄을 함께 쓰는 문단은 넘기지 않는다(m1 — needs 열쇠 부딪힘)
  const keys = new Set<number>();
  for (const p of paragraphs) {
    if (p.lines.some((n) => taken.has(n)) || keys.has(p.lines[0]!)) continue; // 같은 첫 줄의 둘째 문단은 planEach 에서 taken 이다
    keys.add(p.lines[0]!);
    if (p.prints.length !== p.lines.length || p.lines.some((n, i) => model.lines[n]?.print !== p.prints[i])) continue;
    const s = shapeOf(model, p.lines);
    if (!s.ok) continue;
    const lineGlyphs = s.shape.geoms.flatMap((g) => model.read.glyphs.slice(g.line.first, g.line.last + 1));
    out.push({ key: p.lines[0]!, ...(p.font !== undefined ? { font: p.font } : {}), chars: [...new Set(p.text)].map((char) => ({ base: s.shape.base, char })), lineGlyphs });
  }
  return out;
}

const UNCHANGED_BOX: Box4 = [0, 0, 0, 0];
/** 판정이 그대로인 문단은 verdict.lines 0 — 화면은 unchanged 를 먼저 보고 편집을 없앤다(저장되는 값이 아니다) */
const accepted = (plan: ParagraphPlan | null): ParagraphOutcome =>
  plan === null ? { ok: true, verdict: { lines: 0, grown: 0, overlap: false }, unchanged: true, flow: [], overlaps: [], box: UNCHANGED_BOX }
    : { ok: true, verdict: plan.verdict, unchanged: false, flow: plan.flow, overlaps: plan.overlaps, box: plan.box };

type Slots = (ParagraphOutcome | undefined)[];

/** 문단마다 계획한다(받은 차례). 줄 편집이나 앞 문단이 쓰는 줄이 있으면 taken, 새 줄 상자가 적용된 가리기 영역에 닿으면 blocked(redacted — D35) */
function planEach(model: PageModel, lineEdits: readonly EditInput[], paragraphs: readonly ParagraphInput[], env: PlanEnv): { out: Slots; plans: Map<number, ParagraphPlan> } {
  const out: Slots = paragraphs.map(() => undefined);
  const plans = new Map<number, ParagraphPlan>();
  const taken = new Set(lineEdits.map((e) => e.line));
  paragraphs.forEach((p, i) => {
    // 마지막 원본 줄이 그대로면 계획이 그 줄에 글이 같은 편집(도장)을 더한다 — 그 줄도 p.lines 에 들므로 줄 편집과 부딪히면 여기서 taken 이 된다
    const clash = p.lines.find((n) => taken.has(n));
    if (clash !== undefined) return void (out[i] = { ok: false, reason: "taken", line: clash });
    const r = planParagraph(model, p, env);
    if (!r.ok) return void (out[i] = r);
    for (const n of p.lines) taken.add(n);
    // D35: 새 줄 상자(옛 ∪ 새)가 적용된 가리기 영역에 닿으면 문단 통째로 막는다 — 저장 길의 가리기가 찍은 글을 조용히 자르지 않게
    if (r.plan !== null && env.areas?.some((a) => intersects(r.plan!.box, a)) === true) return void (out[i] = { ok: false, reason: "blocked", line: p.lines[0]!, block: "redacted" });
    if (r.plan === null) out[i] = accepted(null);
    else plans.set(i, r.plan);
  });
  return { out, plans };
}

/**
 * 한 문단의 편집 결과로 문단 판정을 정한다(null = 모두 받아짐). 지우기 편집(도장 없음)의 거절이 있으면 erase-refused + 그 줄의 까닭, 도장을 실은 편집만
 * verify 로 거절됐으면 도장 확인이 어긋난 것 — verify(D37). 도장 편집의 다른 까닭(그 줄 지우기 계획의 거절)은 erase-refused. line 은 원본 줄 번호
 */
function refusalOf(plan: ParagraphPlan, outcomeOf: (line: number) => EditOutcome | undefined): ParagraphRefused | null {
  const bad = plan.edits.filter((e) => outcomeOf(e.line)?.ok !== true);
  if (bad.length === 0) return null;
  const e = bad.find((x) => x.stamp === undefined) ?? bad[0]!;
  const o = outcomeOf(e.line);
  if (e.stamp !== undefined && o !== undefined && !o.ok && o.reason === "verify") return { ok: false, reason: "verify", line: e.line };
  return { ok: false, reason: "erase-refused", line: e.line, ...(o !== undefined && !o.ok ? { lineReason: o.reason } : {}) };
}

export function applyWithParagraphs(
  model: PageModel, lineEdits: readonly EditInput[], paragraphs: readonly ParagraphInput[], env: PlanEnv,
): { readonly result: ApplyResult; readonly paragraphs: readonly ParagraphOutcome[] } {
  if (paragraphs.length === 0) return { result: applyLineFormats(model, lineEdits, relayoutLine), paragraphs: [] };
  const { out, plans } = planEach(model, lineEdits, paragraphs, env);
  let alone: ApplyResult | undefined; // 줄 편집만의 계산(밀어냄 판정에 처음 필요할 때 한 번)
  for (;;) {
    const all = [...lineEdits, ...[...plans.values()].flatMap((pl) => pl.edits)].sort((a, b) => a.line - b.line);
    const r = applyLineFormats(model, all, relayoutLine);
    const outcomeOf = outcomesBy(all, r);
    let dropped = false;
    for (const [i, plan] of [...plans]) {
      const no = refusalOf(plan, outcomeOf);
      if (no === null) continue;
      out[i] = no;
      plans.delete(i);
      dropped = true;
    }
    if (dropped) continue;
    if (lineEdits.length > 0 && plans.size > 0) {
      alone ??= applyLineFormats(model, lineEdits, relayoutLine);
      if (displaced(lineEdits, alone, outcomeOf)) { // 먼저 받은 편집이 이긴다(D7) — 범인 문단을 가려 뺀다(paragraph-displace.ts)
        const culprit = culpritOf(model, lineEdits, alone, plans);
        out[culprit] = { ok: false, reason: "conflict" };
        plans.delete(culprit);
        continue;
      }
    }
    for (const [i, plan] of plans) out[i] = accepted(plan);
    return { result: { ...r, outcomes: lineEdits.map((e) => outcomeOf(e.line)!) }, paragraphs: out as ParagraphOutcome[] };
  }
}
