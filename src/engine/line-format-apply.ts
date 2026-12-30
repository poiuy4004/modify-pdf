// 서식 단계(4단계 B 과제 3 — 계획 D4·D10·규칙 6): 글 단계(applyLineEdits → C1) 뒤에 서식이 실린 줄마다 범위를 훑고(scanSpan) 계획해(planFormat)
// 모든 줄의 패치를 C1 에 한 번에 적용(C2)하고, 다시 읽어 확인한다(verifyFormats ①~⑥). 두 단계의 패치는 원본 기준 패치 하나로 합성하고
// (composePatches) 그것을 원본에 적용한 결과가 C2 와 바이트까지 같은지 본다(⑦ — 합성의 실행 중 그물). 어디서 걸리든 그 편집(⑦ 이면 이 쪽의
// 서식 편집 모두)을 거절하고 남은 편집으로 글 단계부터 다시 한다 — 편집은 한 덩어리라 서식이 거절되면 글도 거절된다.
import { LINE_TAGS, type LineTag, type LineVerdict } from "../core/line-edits.ts";
import type { LineRefusal } from "../core/line-info.ts";
import { applyLineEdits, type ApplyResult, type EditOutcome, type PageModel } from "./line-apply.ts";
import { readGlyphs } from "./line-glyphs.ts";
import { groupLines } from "./line-group.ts";
import { applyPatches, composePatches, type Patch } from "./line-patch.ts";
import type { EditInput, Relayout } from "./line-plan.ts";
import { disjoint } from "./line-keep.ts";
import { pageCommands, scanSpan } from "./line-format-span.ts";
import { planFormat, rgbOperands } from "./line-format-plan.ts";
import { formatOverflows, verifyFormats, type FormatTarget } from "./line-format-verify.ts";
import { formatJobs, type FormatJob } from "./line-format-targets.ts";
import { checkLineEnds } from "./line-format-tail.ts";
import { spanDepths } from "./line-format-depth.ts";

/** 시험이 틀린 합성·계획을 넣는 자리(⑦ 과 확인·충돌의 거절 길을 지킨다). 기본은 composePatches·planFormat */
export interface FormatSeams { readonly compose?: typeof composePatches; readonly plan?: typeof planFormat }

/** 서식이 받아진 줄: 일과 그 서식 갈래 */
interface Planned { readonly job: FormatJob; readonly tags: readonly LineTag[]; readonly patches: readonly Patch[]; readonly outer: boolean }
/** 서식 단계 한 차례의 끝: 결과, 또는 거절할 편집들(편집 색인 → 까닭) */
type Step = { readonly done: ApplyResult } | { readonly refuse: ReadonlyMap<number, LineRefusal> };

const same = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
/** 계획이 쓰는 원문 그대로의 기대 채움 지문(D10 ④) */
const expectFill = (job: FormatJob): string | null =>
  job.format.color === undefined ? null : `DeviceRGB|rg ${rgbOperands(job.format.color)}`;

/**
 * 줄마다 범위를 훑고 계획한다(줄 차례). 거절된 줄은 refuse 에, 앞 줄 패치와 함께 적용될 수 없는 줄은 conflict. C1 의 명령은 한 번 훑어
 * (pageCommands) 줄마다 나눠 쓴다 — 줄마다 처음부터 다시 훑지 않는다(과제 6 — 과제 3 검토 Minor 3)
 */
function planJobs(model: PageModel, result: ApplyResult, jobs: readonly FormatJob[], planner: typeof planFormat): { planned: Planned[]; patches: Patch[]; refuse: Map<number, LineRefusal> } {
  const planned: Planned[] = [], patches: Patch[] = [], refuse = new Map<number, LineRefusal>();
  const kindOf = (name: string) => model.deps.res.colorSpaceKind(name);
  const cmds = jobs.length > 0 ? pageCommands(result.content) : undefined;
  for (const job of jobs) {
    const need = { color: job.format.color !== undefined, bold: job.format.bold === true, size: job.format.scale !== undefined };
    const span = scanSpan(result.content, result.after, job.first, job.last, need, job.line, undefined, cmds);
    const plan = span.ok ? planner({ content: result.content, read: result.after, span: span.span, format: job.format, kindOf }) : span;
    if (!plan.ok) refuse.set(job.i, plan.reason);
    else if (!disjoint([...patches, ...plan.patches])) refuse.set(job.i, "conflict");
    else {
      // outer: 범위가 깊이 −1 로 내려가는 형제 q/Q 블록 줄 — 줄 끝 확인이 바깥 상태도 본다(과제 12a)
      planned.push({ job, tags: plan.tags, patches: plan.patches, outer: span.ok && spanDepths(span.span.ops)?.outer === true });
      patches.push(...plan.patches); // 줄 차례 — 같은 자리의 끼워 넣기는 앞 줄의 되적기가 뒤 줄의 앞 명령보다 먼저(applyPatches 의 안정 정렬)
    }
  }
  return { planned, patches, refuse };
}

/** 글 갈래 ∪ 서식 갈래(LINE_TAGS 차례) */
const unionTags = (a: readonly LineTag[], b: readonly LineTag[]): LineTag[] => LINE_TAGS.filter((t) => a.includes(t) || b.includes(t));

/** 서식 단계 한 차례: 글 단계 결과 result(keep[j] = result.outcomes[j] 의 edits 색인) 위에 서식을 건다 */
function formatStep(model: PageModel, edits: readonly EditInput[], keep: readonly number[], result: ApplyResult, outcomes: EditOutcome[], seams: FormatSeams): Step {
  const { ranges, jobs } = formatJobs(model, edits, keep, result);
  const { planned, patches, refuse } = planJobs(model, result, jobs, seams.plan ?? planFormat);
  if (refuse.size > 0) return { refuse };
  const all = (reason: LineRefusal): Step => ({ refuse: new Map(planned.map((p) => [p.job.i, reason] as const)) });
  if (planned.length === 0) return { done: { ...result, outcomes, ranges } };
  const content = applyPatches(result.content, patches);
  const after = readGlyphs(content, model.deps.res);
  if (after === null) return { refuse: new Map([[planned[0]!.job.i, "format-check"]]) };
  const targets: FormatTarget[] = planned.map(({ job }) => ({ line: job.line, first: job.first, last: job.last, format: job.format, expectFill: expectFill(job) }));
  const check = verifyFormats(result.after, after, groupLines(result.after, model.deps.rotate), targets, model.deps.rotate);
  // ⑤ 의 틈: 줄이 끝난 직후의 그래픽 상태(줄 뒤에 글자가 없어도 — line-format-tail.ts)
  const tail = check.ok ? checkLineEnds(result.content, content, result.after, model.deps.res, planned.map((p) => ({ line: p.job.line, last: p.job.last, patches: p.patches, outer: p.outer }))) : check;
  // ⑥ 의 이어짐(이웃 줄과 한 줄로 — 다시 묶은 결과로 판별)은 넘침 까닭: 사용자가 크기를 줄여 볼 수 있다(과제 5 수정 1, 검토 I1)
  if (!tail.ok) return { refuse: new Map([[planned.find((p) => p.job.line === tail.line)!.job.i, tail.joined === true ? "format-overflow" : "format-check"]]) };
  let joined: Patch[];
  try {
    joined = (seams.compose ?? composePatches)(model.content, result.patches, patches);
    if (!same(applyPatches(model.content, joined), content)) return all("format-check"); // ⑦
  } catch (e) {
    if (e instanceof RangeError) return all("format-check");
    throw e;
  }
  for (const { job, tags } of planned) {
    const was = outcomes[job.i]!;
    if (!was.ok) continue;
    // 넘침(D11): 글 단계의 넘침 또는 크기 줄의 밀린 끝이 같은 기준선 다음 줄·쪽을 넘음(C2 의 끝 글자 — 서식은 글자 수를 바꾸지 않는다)
    const overflow = was.verdict.overflow || (job.format.scale !== undefined && formatOverflows(model, after, job.line, job.last));
    const verdict: LineVerdict = { ...was.verdict, tags: unionTags(was.verdict.tags, tags), overflow }; // added·fontName 은 그대로 이어받는다
    outcomes[job.i] = { ok: true, verdict, unchanged: false, ...(was.text !== undefined ? { text: was.text } : {}) };
  }
  return { done: { content, patches: joined, outcomes, after, plans: result.plans, ranges } };
}

/**
 * 쪽 하나의 편집 목록에 글과 서식을 함께 적용한다. 서식이 실린 편집이 없으면 applyLineEdits 의 결과를 그대로(같은 객체) 돌려준다.
 * 서식이 거절된 편집은 그 까닭(format-* 또는 conflict)으로 정하고 그 편집을 뺀 목록으로 다시 한다 — 다시 하기는 많아야 서식 편집 수만큼.
 * 서식 편집은 글이 원본과 같아도 unchanged 가 아니다(D3). ranges 에 받아들인 모든 편집의 C2 범위를 싣는다(서식은 글자 수를 바꾸지 않는다).
 * seams 는 시험이 틀린 합성·계획을 넣는 자리다
 */
export function applyLineFormats(model: PageModel, edits: readonly EditInput[], relayout: Relayout, seams: FormatSeams = {}): ApplyResult {
  const refused = new Map<number, EditOutcome>();
  for (;;) {
    const keep = edits.map((_, i) => i).filter((i) => !refused.has(i));
    const result = applyLineEdits(model, keep.map((i) => edits[i]!), relayout);
    if (refused.size === 0 && !edits.some((e) => e.format !== undefined)) return result;
    const at = new Map(keep.map((i, j) => [i, j] as const));
    const outcomes = edits.map((_, i) => refused.get(i) ?? result.outcomes[at.get(i)!]!);
    const step = formatStep(model, edits, keep, result, outcomes, seams);
    if ("done" in step) return step.done;
    for (const [i, reason] of step.refuse) refused.set(i, { ok: false, reason });
  }
}
