// 쪽 하나의 줄 편집 적용(스펙 6.2 — 계획 과제 7): 모든 편집을 원본 모형에서 계획하고, 받아들인 계획의 패치를 한 번에 적용한 뒤 다시 읽어
// 확인한다(검사 3). 확인에 걸린 줄은 빼고 나머지로 다시 한다. 줄 정보(화면용)도 여기서 만든다.
import type { Rotation } from "../core/coords.ts";
import type { LineJudgement, LineInfo, LinePageInfo } from "../core/line-info.ts";
import type { LineVerdict } from "../core/line-edits.ts";
import type { GlyphSet } from "./line-glyph-set.ts";
import type { ResourceView } from "./line-resources.ts";
import type { GlyphFonts } from "./line-glyph-step.ts";
import { readGlyphs, type PageRead } from "./line-glyphs.ts";
import { groupLines, type Line, type PageRotation } from "./line-group.ts";
import { applyPatches, type Patch } from "./line-patch.ts";
import { planLineEdit, type EditInput, type LinePlan, type Relayout } from "./line-plan.ts";
import { overflows, verifyOrigins } from "./line-verify.ts";
import { foldSpaces, lineTextMismatch } from "./line-verify-text.ts";
import { PatchLedger } from "./line-conflict.ts";
import { nowRanges } from "./line-now-ranges.ts";
import { boxesOverlap, currentBox, currentInk, readingOrder } from "./line-order.ts";
import { fillHex } from "./line-fill-color.ts";
import { stampClash, stampsOf, stampTextMiss, verifyStamps } from "./paragraph-verify.ts";
/** 기본 다시 놓기(과제 8 — 다시 놓기와 지우기). applyLineEdits 의 relayout 인자로 넘긴다 */
export { relayoutLine } from "./line-relayout.ts";

/** 쪽 하나를 고치는 데 드는 것: 자원, 문서의 찍힌 글자 집합(같은 리더), 쪽 상자, 쪽의 원본 /Rotate(요약과 다른 점 — 줄 묶기·넘침이 쓴다) */
export interface PageDeps {
  readonly res: ResourceView;
  readonly set: GlyphSet;
  readonly bounds: readonly [number, number, number, number];
  readonly rotate: PageRotation;
}
/** glyph(4단계 C D11): 새 글자 조각을 얹은 덮개 모형이면 그 조각들(glyphModel — line-glyph-plan.ts 가 단다). 없으면 셋째 걸음은 찾기만 한다 */
export interface PageModel { readonly content: Uint8Array; readonly read: PageRead; readonly lines: readonly Line[]; readonly deps: PageDeps; readonly glyph?: GlyphFonts }

/** 쪽 내용을 읽어 모형을 만든다. 읽지 못하면 null */
export function pageModel(content: Uint8Array, deps: PageDeps): PageModel | null {
  const read = readGlyphs(content, deps.res);
  return read === null ? null : { content, read, lines: groupLines(read, deps.rotate), deps };
}

export type CommitResult =
  | { readonly ok: true; readonly content: Uint8Array; readonly patches: readonly Patch[]; readonly after: PageRead; readonly verdicts: ReadonlyMap<number, LineVerdict> }
  /**
   * reason: verify = 원점·글 확인(검사 3), bad-layout = 다시 묶은 줄 글이 편집 글과 다름(보강 3).
   * actual: bad-layout 일 때 편집 줄 범위가 다시 묶은 줄 하나와 꼭 맞으면 그 글(붙거나 갈렸으면 null)
   */
  | { readonly ok: false; readonly line: number; readonly reason: "verify" | "bad-layout"; readonly actual?: string | null };

/**
 * 계획들의 패치를 한 번에 적용하고 다시 읽어 확인한다(검사 3). 편집 글이 실린 모든 계획은 다시 묶은 줄 글도 편집 글과 정확히 견준다
 * (보강 3·4 — 다르면 bad-layout).
 * 어긋나면 적용하지 않고 그 줄을 알린다. 새 바이트를 읽지 못했거나 어긋난 글자 앞에
 * 계획이 없으면 쪽에서 가장 앞 줄의 계획을 알린다(applyLineEdits 가 그것을 빼고 다시 한다). 패치가 겹치면 RangeError(applyLineEdits 가 미리 막는다)
 */
export function commitPlans(model: PageModel, plans: readonly LinePlan[]): CommitResult {
  if (plans.length === 0) return { ok: true, content: model.content, patches: [], after: model.read, verdicts: new Map() };
  // 5단계 D(D5): 도장은 줄 패치 뒤에 (자리, 줄 번호) 차례로 — applyPatches 의 안정 정렬이 같은 자리 도장의 그 차례를 지킨다
  const stamps = stampsOf(plans);
  const clash = stamps.length === 0 ? null : stampClash(plans);
  if (clash !== null) return { ok: false, line: clash, reason: "verify" };
  const patches = [...plans.flatMap((p) => p.patches), ...stamps.map((p) => p.stamp!.patch)];
  const content = applyPatches(model.content, patches);
  const after = readGlyphs(content, model.deps.res);
  const head = Math.min(...plans.map((p) => p.line));
  if (after === null) return { ok: false, line: head, reason: "verify" };
  const miss = verifyOrigins(model, after, plans);
  if (miss !== null) return { ok: false, line: miss.line ?? head, reason: "verify" };
  const stampMiss = stamps.length === 0 ? null : (verifyStamps(model, after, plans) ?? stampTextMiss(model, after, plans));
  if (stampMiss !== null) return { ok: false, line: stampMiss, reason: "verify" };
  const regrouped = lineTextMismatch(model, after, plans);
  if (regrouped !== null) return { ok: false, line: regrouped.line, reason: "bad-layout", actual: regrouped.actual };
  // 새 글자 수·글꼴 이름(4단계 C D12 — 둘 다 있을 때만, 정규형)
  const verdicts = new Map(plans.map((p): [number, LineVerdict] => [p.line, {
    tags: p.tags, erased: p.erased, overflow: overflows(model, after, p, plans),
    ...(p.added !== undefined && p.fontName !== undefined ? { added: p.added, fontName: p.fontName } : {}),
  }]));
  return { ok: true, content, patches, after, verdicts };
}

export type EditOutcome = LineJudgement;
export interface ApplyResult {
  /** 받아들인 편집을 모두 적용한 내용(하나도 없으면 원본과 같은 바이트) */
  readonly content: Uint8Array;
  readonly patches: readonly Patch[];
  /** edits 와 같은 차례 */
  readonly outcomes: readonly EditOutcome[];
  readonly after: PageRead;
  /** 받아들여 적용한 계획들(요약과 다른 점 — 줄 정보가 편집 뒤 색인을 셈하는 데 쓴다) */
  readonly plans: readonly LinePlan[];
  /**
   * 서식 단계(line-format-apply.ts)가 채운다: 받아들인 편집(서식 없는 것 포함)의 원본 줄 번호 → after 의 글자 범위 [첫, 끝](줄 전부 지움이면
   * 끝 = 첫 − 1). 글 단계만 돈 결과에는 없다(4단계 B 과제 3 — 과제 6 이 줄 정보에 쓴다)
   */
  readonly ranges?: ReadonlyMap<number, readonly [number, number]>;
}

const UNCHANGED: LineVerdict = { tags: [], erased: 0, overflow: false };
/** 적용할 계획: 편집 자리 i, 계획, 공백을 접어 다시 계획했으면 그 글(folded) */
interface Live { readonly i: number; readonly plan: LinePlan; readonly folded?: string }

/** 편집마다 원본 모형에서 계획한다(준 차례). 같은 줄의 둘째 편집과 앞서 받아들인 계획과 함께 적용될 수 없는 계획은 conflict */
function planAll(model: PageModel, edits: readonly EditInput[], relayout: Relayout): { outcomes: (EditOutcome | null)[]; accepted: Live[] } {
  const outcomes: (EditOutcome | null)[] = [];
  const accepted: Live[] = [];
  const ledger = new PatchLedger(model.read.shows);
  const seen = new Set<number>();
  for (const edit of edits) {
    const r = planLineEdit(model, edit, relayout);
    if (!r.ok) {
      outcomes.push({ ok: false, reason: r.reason, ...(r.block !== undefined ? { block: r.block } : {}), ...(r.char !== undefined ? { char: r.char } : {}) });
      continue;
    }
    if (seen.has(edit.line) || (r.plan !== null && !ledger.fits(r.plan.patches))) {
      outcomes.push({ ok: false, reason: "conflict" });
      continue;
    }
    seen.add(edit.line);
    if (r.plan === null) outcomes.push({ ok: true, verdict: UNCHANGED, unchanged: true });
    else {
      ledger.add(r.plan.patches);
      accepted.push({ i: outcomes.length, plan: r.plan });
      outcomes.push(null); // 적용·확인 뒤 정한다
    }
  }
  return { outcomes, accepted };
}

/**
 * 그물에 걸린 편집을 공백을 접은 글로 다시 계획한다(보강 4): 다시 묶은 글(actual)이 편집 글의 U+0020 연속·앞뒤를 접은 글과 같고, 아직 접지
 * 않았을 때만. 접은 글이 원본과 같으면 그대로(unchanged) 판정, 다시 계획이 거절되거나 다른 계획과 함께 적용될 수 없으면 null(bad-layout 으로 둔다).
 * 한계(보강 4 검토 Minor 3 — 과제 16 에서 기록): planAll 에서 친 글의 계획에 밀려 conflict 로 정해진 다른 편집은, 접은 계획으로는 함께 들어갈 수
 * 있어도 다시 보지 않는다. 화면 판정은 편집 줄의 결과만 보고 저장은 접은 값으로 다시 계산하므로 표본에서 결과가 갈린 경우는 0건이었다.
 * ledger 검사(아래)를 지키는 시험은 없다 — 접은 계획만 남은 계획과 겹치는 합성 문서를 만들지 못했다(검토 Minor 2, 과제 16 보고서). 수정 1 에서
 * 검토자가 든 후보(같은 기준선의 두 줄이 한 TJ 를 나눠 씀)를 지어 돌렸다 — `[(A) -400 (B) -30000 (CD)] TJ` 꼴의 두 차례, "A  WB"(접힘) 와 다른
 * 줄 편집을 두 차례로: 늘 뒤 편집이 planAll 에서 conflict 가 되어 refold 의 ledger 까지 가지 않았다. 접은 계획은 같은 편집에서 공백만 뺀 것이라
 * 원래 계획이 건드리지 않은 명령을 새로 건드리는 꼴을 찾지 못했다(추정 — 증명하지 않음)
 */
function refold(model: PageModel, edit: EditInput, hit: Live, actual: string | null | undefined, others: readonly Live[], relayout: Relayout): Live | EditOutcome | null {
  if (hit.folded !== undefined || actual === null || actual === undefined) return null;
  const text = foldSpaces(edit.text);
  if (text === edit.text || text !== actual) return null;
  const r = planLineEdit(model, { ...edit, text }, relayout);
  if (!r.ok) return null;
  if (r.plan === null) return { ok: true, verdict: UNCHANGED, unchanged: true, text };
  const ledger = new PatchLedger(model.read.shows);
  for (const o of others) ledger.add(o.plan.patches);
  return ledger.fits(r.plan.patches) ? { i: hit.i, plan: r.plan, folded: text } : null;
}

/**
 * 쪽 하나의 편집 목록을 계획·적용·확인한다. 거절된 편집은 빼고 나머지를 적용한다. 확인에 걸린 줄은 verify(다시 묶은 줄 글이 다르면 bad-layout)로
 * 거절하고 나머지로 다시 한다. 다시 묶은 글이 친 글의 공백만 접은 글이면 한 번 접은 글로 다시 계획하고, 받아들이면 판정에 남는 글(text)을 싣는다
 * (적용·다시 읽기는 많아야 받아들인 계획 수의 두 배 + 1 번)
 */
export function applyLineEdits(model: PageModel, edits: readonly EditInput[], relayout: Relayout): ApplyResult {
  const { outcomes, accepted } = planAll(model, edits, relayout);
  let live = accepted;
  for (;;) {
    const commit = commitPlans(model, live.map((a) => a.plan));
    if (commit.ok) {
      for (const a of live) outcomes[a.i] = { ok: true, verdict: commit.verdicts.get(a.plan.line)!, unchanged: false, ...(a.folded !== undefined ? { text: a.folded } : {}) };
      return { content: commit.content, patches: commit.patches, outcomes: outcomes as EditOutcome[], after: commit.after, plans: live.map((a) => a.plan) };
    }
    const hit = live.find((a) => a.plan.line === commit.line);
    live = live.filter((a) => a.plan.line !== commit.line);
    if (hit === undefined) continue;
    const again = commit.reason === "bad-layout" ? refold(model, edits[hit.i]!, hit, commit.actual, live, relayout) : null;
    if (again !== null && "plan" in again) live = [...live, again];
    else outcomes[hit.i] = again ?? { ok: false, reason: commit.reason };
  }
}

/** 줄 정보(화면용): 원본 줄 + 받아들인 편집의 지금 글·지금 상자·잉크 상자·갈래·서식, 원본 첫 글자의 채움, 읽는 차례 */
export function linePageInfo(
  model: PageModel,
  edits: readonly EditInput[],
  result: ApplyResult | null,
  view: { readonly rotation: Rotation; readonly annots: readonly (readonly [number, number, number, number])[] },
): LinePageInfo {
  if (model.read.glyphs.length === 0) return { lines: [], block: "no-text" };
  const order = readingOrder(model.lines, model.read.glyphs, view.rotation);
  type Now = { text: string; verdict: LineVerdict; box: LineInfo["box"] | null; ink: { ink: LineInfo["ink"]; inkKnown: boolean } | null; format: LineInfo["format"] };
  const changed = new Map<number, Now>();
  if (result !== null) {
    const afterLines = groupLines(result.after, model.deps.rotate);
    for (const { i, range } of nowRanges(model, edits, result)) {
      const o = result.outcomes[i], e = edits[i]!;
      if (o === undefined || !o.ok) continue;
      const [a, b] = range;
      changed.set(e.line, { text: o.text ?? e.text, verdict: o.verdict, box: currentBox(result.after, afterLines, a, b), ink: currentInk(result.after, afterLines, a, b), format: e.format ?? null });
    }
  }
  const kindOf = (name: string) => model.deps.res.colorSpaceKind(name);
  const lines = model.lines.map((l): LineInfo => {
    const head = model.read.glyphs[l.first]!, now = changed.get(l.n);
    const box = now?.box ?? l.box;
    // 줄 전부를 지웠으면(지금 상자 없음) 원본 상자와 원본 잉크
    const ink = now?.ink ?? { ink: l.ink, inkKnown: l.inkKnown };
    return {
      line: l.n, print: l.print, text: now?.text ?? l.text, box, ink: ink.ink, inkKnown: ink.inkKnown, order: order[l.n]!, block: l.block, size: head.sizePt,
      fontName: head.font.baseName, verdict: now?.verdict ?? null, overAnnots: view.annots.some((a) => boxesOverlap(box, a)),
      fill: fillHex(head.state.fill, kindOf), format: now?.format ?? null,
    };
  });
  return { lines, block: null };
}
