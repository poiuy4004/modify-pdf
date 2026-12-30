// 찾아 바꾸기의 흐름(4단계 B 과제 9 — 스펙 5.5, 계획 D16~D18·D24·D29). 화면(과제 11 의 찾기 창)이 부른다.
//  - [모두 바꾸기] 요약(summarize): 화면 찾기가 끝났고(done — Esc 로 멈춘 일부 결과가 아님) 잘리지 않았고 같은 말일 때만(D29 — 부르는 쪽이 먼저
//    거르고 흐름은 겹으로 막는다). 화면 찾기에 일치가 있는 보기 쪽 가운데 고칠 수 있는 쪽만(D16) 쪽 차례로 하나씩 엔진에 묻는다(엔진 줄이 차례로
//    돈다 — 병렬로 보내지 않는다). 진행은 쪽 n/N(단조 증가 — 마지막 쪽 뒤 곧바로 요약). 끊기면 다음 쪽을 묻지 않고 cancelled. 그 사이 상태가
//    바뀌면(다른 편집·실행 취소·문서 바뀜) 다음 쪽을 묻지 않고 stale — 요약의 수가 지금 상태의 것이 아니게 된다.
//    엔진 바뀜은 지금 목록에 줄 단위로 병합한다(mergeChanges — 응답에 없는 줄의 편집은 건드리지 않는다). 편집이 "그대로"(null)가 된 줄이 있는
//    쪽은 되돌리기 연쇄와 같이(D24 — line-recheck.ts) 남는 편집으로 줄 정보를 한 번 물어 받아지지 않는 편집을 함께 빼고 그 수를 요약에 센다.
//    다시 묶기가 이 바꾸기의 새 편집까지 빼면 그 줄은 바꾸기 전 사용자 편집으로 되돌려 한 번 더 묻고, 그래도 안정하지 않으면 그 쪽의 바꾸기를 넣지
//    않는다 — 한 곳과 같은 규칙, 사용자 편집을 잃는 길이 없다(수정 2 I2 — settleLost).
//    화면 찾기가 읽지 못한 쪽(failedPages)은 일치가 없어 묻지 않는다 — 막지 않고 요약·적용 알림에 그 쪽 수를 싣는다(수정 1 I1).
//    4단계 C 과제 9(D23·D23a): 글꼴 정책을 받으면 첫 걸음 뒤 둘째 걸음(replace-font-pass.ts) — glyph-missing 곳의 조각마다 정책에 묻고 고른 조각이 있는
//    쪽만 fonts 와 함께 다시 물어 그 쪽 답을 갈아 끼운다. 진행은 두 단계 고정 가중(replace-progress.ts — 쪽 판정 0.7·글꼴 확인 0.3 안에서 조각 n/M →
//    쪽 n/K, 단조 증가). 정책에 요약의 signal 을 넘긴다. 끊기면
//    둘째 걸음 중간이어도 cancelled — 요약은 넣지 않으므로(넣는 일은 apply) 아무것도 들어가지 않는다.
//    엔진 재시작이 끼어도 쪽마다의 답은 원본과 편집의 함수라 그대로 맞다(워커는 집합을 다시 만든다 — 계산 함수 computeLines 하나).
//  - 적용(apply): 지금 상태가 요약 때 상태(expected)일 때만 line-set 한 칸(여러 쪽이어도 실행 취소 한 번). 엔진을 다시 부르지 않는다(D17).
//  - [바꾸기] 한 곳(replaceOne — D18): 곳 찾기(judge false) → 강조 상자와 겹치는 곳 고르기 → 그 곳 하나만 판정(only) → 한 칸.
//  - 알림(line-status)은 흐름이 한 번 낸다(적용·한 곳의 결과·stale·거절). 그 사이 다른 문서를 열었으면 알리지 않는다(앞 문서의 알림이 새 문서에
//    나지 않게 — 과제 8 수정 1 Minor 4 와 같은 규칙. 문서는 바탕 원본 번호로 가른다 — 세션 안에서 다시 쓰지 않는다). 요약의 결과·멈춤은 요약
//    자리(과제 11)가 보이므로 알리지 않는다.
import type { DocState, PageId, SourcePage } from "../core/doc-state.ts";
import { prepareQuery, type Match } from "../core/find.ts";
import { lineEditablePage, lineEditsOn, toLineInput, type LineEdit, type LineVerdict } from "../core/line-edits.ts";
import {
  mergeChanges, sameEdits, summarizeReplace, type ReplaceChangeShape, type ReplacePageInput, type ReplaceSummary,
} from "../core/line-replace-summary.ts";
import type { Box, pickPlace } from "../core/replace-pick.ts";
import type { EngineClient } from "../engine/client.ts";
import { EngineError, isEngineError } from "../engine/errors.ts";
import type { LineReplaceRequestBody, ReplaceOutcome } from "../engine/protocol.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import type { AppStore } from "./app-store.ts";
import type { FindState } from "./find-reduce.ts";
import { imageInputsOf } from "./image-edit-inputs.ts";
import { askLineInfo, type LineInfoExtras } from "./line-info-request.ts";
import { paragraphInputsOf } from "./paragraph-inputs.ts";
import { redactInputsOf } from "./redact-inputs.ts";
import { hasApplied } from "../core/redactions.ts";
import type { LineFlow } from "./line-flow.ts";
import { recheck } from "./line-recheck.ts";
import type { LinePageEdits } from "./line-reduce.ts";
import { LINE_TEXT, refusalText } from "./line-text.ts";
import { fontPass } from "./replace-font-pass.ts";
import type { ReplaceFontPolicy } from "./replace-font-policy.ts";
import { progressTracker, type ReplaceProgress } from "./replace-progress.ts";
import { appliedText, oneText, REPLACE_TEXT } from "./replace-text.ts";

/** 요약을 시작할 수 없다(not-ready — D29), 기다리는 사이 상태가 바뀌었다(stale). 끊김은 EngineError("cancelled") */
export class ReplaceFlowError extends Error {
  readonly kind: "not-ready" | "stale";
  constructor(kind: "not-ready" | "stale") {
    super(kind === "stale" ? REPLACE_TEXT.stale : REPLACE_TEXT.waitFind);
    this.name = "ReplaceFlowError";
    this.kind = kind;
  }
}

/** 요약 결과: expected = 요약을 시작할 때의 상태, pages = 쪽마다의 엔진 답(묻지 않은 쪽은 빈 답), changes = 적용할 line-set(병합·다시 묶기 뒤) */
export interface ReplacePlan {
  readonly expected: DocState;
  readonly pages: readonly ReplacePageInput[];
  readonly changes: readonly LinePageEdits[];
  readonly summary: ReplaceSummary;
}

export interface ReplaceOneInput {
  readonly page: PageId; readonly query: string; readonly replacement: string;
  /** 지금 강조된 찾기 일치의 상자(줄 층 px) */
  readonly highlight: Box;
  /** PDF 기본 좌표 → 줄 층 px */
  readonly toLayer: (box: Box) => Box;
}
export type ReplaceOneResult =
  | { readonly kind: "replaced"; readonly verdict: LineVerdict }
  /** 겹치는 엔진 곳 없음 — "이곳은 바꿀 수 없습니다" */
  | { readonly kind: "none" }
  | { readonly kind: "refused"; readonly outcome: Extract<ReplaceOutcome, { ok: false }> }
  /** 그 곳은 이미 바꿀 말과 같은 글이라 바뀌지 않는다(수정 1 m1) */
  | { readonly kind: "same" }
  | { readonly kind: "stale" };

export interface ReplaceFlow {
  /**
   * [모두 바꾸기]의 요약. 진행: done/total 은 지금 단계의 n/N, progress 는 단계와 전체 비율(D23a — 단조 증가). policy 가 있으면 둘째 걸음(글꼴 확인).
   * 끊기면 EngineError("cancelled"), 찾기가 준비되지 않았거나 상태가 바뀌면 ReplaceFlowError
   */
  summarize(
    query: string, replacement: string, onProgress: (done: number, total: number, progress: ReplaceProgress) => void, signal: AbortSignal, policy?: ReplaceFontPolicy,
  ): Promise<ReplacePlan>;
  /** 요약을 적용: 상태가 요약 때와 같으면 line-set 한 칸. "stale" 이면 넣지 않았다, "empty" 면 바꿀 것이 없다 */
  apply(plan: ReplacePlan): "applied" | "stale" | "empty";
  /** [바꾸기] 한 곳 */
  replaceOne(input: ReplaceOneInput, signal?: AbortSignal): Promise<ReplaceOneResult>;
}

export interface ReplaceFlowDeps {
  readonly store: AppStore;
  /** lineInfo: 편집이 "그대로"가 된 쪽의 다시 묶기(D24) */
  readonly engine: Pick<EngineClient, "lineReplace" | "lineInfo">;
  readonly flow: Pick<LineFlow, "setMany">;
  readonly pick: typeof pickPlace;
}

/** 흐름 안의 걸음들이 함께 쓰는 것 */
interface Ctx extends ReplaceFlowDeps {
  readonly present: () => DocState | undefined;
  /** 지금 열린 문서의 바탕 원본 번호(문서를 가른다) */
  readonly docId: () => string | undefined;
  /** 그 문서가 아직 열려 있을 때만 알린다 */
  readonly notify: (text: string, docId: string | undefined) => void;
}

const NONE: ReplaceOneResult = Object.freeze({ kind: "none" });
const STALE_ONE: ReplaceOneResult = Object.freeze({ kind: "stale" });
const SAME: ReplaceOneResult = Object.freeze({ kind: "same" });
const cancelled = (): EngineError => new EngineError("cancelled", REPLACE_TEXT.cancelled);

export function createReplaceFlow(deps: ReplaceFlowDeps): ReplaceFlow {
  let nonce = 0;
  const docId = () => deps.store.getState().doc?.sourceId;
  const ctx: Ctx = {
    ...deps,
    present: () => deps.store.getState().doc?.history.present,
    docId,
    notify: (text, id) => {
      if (id !== undefined && docId() === id) deps.store.dispatch({ type: "line-status", status: { text, nonce: ++nonce } });
    },
  };
  return {
    summarize: (query, replacement, onProgress, signal, policy) => summarizeAll(ctx, { query, replacement, policy }, onProgress, signal),
    apply: (plan) => applyPlan(ctx, plan),
    replaceOne: (input, signal) => replaceAt(ctx, input, signal),
  };
}

/** D29: 화면 찾기가 끝났고(멈춘 일부 결과가 아님) 잘리지 않았고 같은 말(접어서)의 결과인가 */
function findReady(find: FindState, query: string): boolean {
  const q = prepareQuery(query);
  return find.status === "done" && !find.truncated && !find.stopped && q !== "" && prepareQuery(find.query) === q;
}

/**
 * 화면 일치를 보기 쪽마다 센다(Match.page = 보기 차례 — viewPages 처럼 pages 에 없는 차례 항목은 건너뛴다). asked = 고칠 수 있는 쪽(보기 차례),
 * skipped = 그 밖의 쪽 — 엔진 곳 0 인 빈 답으로 넣어 화면 일치 모두가 "그 밖"이 된다(D16)
 */
export function pagesToAsk(state: DocState, matches: readonly Match[]): { asked: { page: PageId; screen: number }[]; skipped: ReplacePageInput[] } {
  const ids = state.order.filter((id) => Object.hasOwn(state.pages, id));
  const counts = new Map<number, number>();
  for (const m of matches) counts.set(m.page, (counts.get(m.page) ?? 0) + 1);
  const asked: { page: PageId; screen: number }[] = [];
  const skipped: ReplacePageInput[] = [];
  for (const [i, screen] of [...counts].sort((a, b) => a[0] - b[0])) {
    const page = ids[i] ?? "";
    if (lineEditablePage(state, page) !== null) asked.push({ page, screen });
    else skipped.push({ page, screen, result: { places: [], changes: null, block: null, truncated: false } });
  }
  return { asked, skipped };
}

/** 엔진에 보낼 쪽 하나의 요청(판정·only 는 부르는 쪽이) */
function requestOf(state: DocState, page: PageId, p: SourcePage, now: readonly LineEdit[], query: string, replacement: string): Omit<LineReplaceRequestBody, "judge"> {
  // 그 쪽에 그림 편집이 있으면 싣는다(5단계 A D12′ — 겹치는 바꾸기는 image-overlap). 적용된 가리기 영역이 있으면 싣는다(5단계 B1 I11 — 가린 줄은
  // 찾기 단계부터 곳이 없다). 문단 편집이 있으면 싣는다(5단계 D D31 — 문단 줄의 바꾸기·받아진 문단을 밀어내는 바꾸기는 엔진이 conflict). 없으면 지금과 같다
  const images = imageInputsOf(state, page), redactions = redactInputsOf(state, page), paragraphs = paragraphInputsOf(state, page);
  return {
    sourceId: p.source, index: p.sourceIndex, rotation: p.rotation, query, replacement, edits: now.map(toLineInput),
    ...(images === undefined ? {} : { images }), ...(redactions === undefined ? {} : { redactions }), ...(paragraphs === undefined ? {} : { paragraphs }),
  };
}

/** 요청이 실은 것 가운데 다시 묶기 줄 정보에도 싣는 것(같은 쪽 — 그림 편집·적용 영역·문단 편집) */
const extrasOf = (body: Omit<LineReplaceRequestBody, "judge">): LineInfoExtras => ({ images: body.images, redactions: body.redactions, paragraphs: body.paragraphs });

/** 요약 한 번의 입력 */
interface SummaryJob { readonly query: string; readonly replacement: string; readonly policy: ReplaceFontPolicy | undefined }
/** 쪽 하나의 답: 요약에 넣을 것과 적용할 line-set(바뀐 것이 없거나 꼴이 틀리면 null) */
interface Answer { readonly input: ReplacePageInput; readonly change: LinePageEdits | null }

async function summarizeAll(ctx: Ctx, job: SummaryJob, onProgress: (done: number, total: number, progress: ReplaceProgress) => void, signal: AbortSignal): Promise<ReplacePlan> {
  const state = ctx.present();
  if (state === undefined || !findReady(ctx.store.getState().find, job.query)) throw new ReplaceFlowError("not-ready");
  const { matches, failedPages } = ctx.store.getState().find;
  const { asked, skipped } = pagesToAsk(state, matches);
  const progress = progressTracker((p) => onProgress(p.done, p.total, p));
  const answers = new Map<PageId, Answer>();
  for (const [i, { page, screen }] of asked.entries()) {
    if (signal.aborted) throw cancelled();
    answers.set(page, await askPage(ctx, state, { page, screen }, job, signal));
    progress.pages(i + 1, asked.length);
  }
  if (job.policy !== undefined) {
    const screens = new Map(asked.map((a) => [a.page, a.screen] as const));
    await fontPass(new Map([...answers].map(([page, a]) => [page, a.input.result] as const)), {
      policy: job.policy,
      signal,
      ask: async (page, fonts) => void answers.set(page, await askPage(ctx, state, { page, screen: screens.get(page)! }, job, signal, fonts)),
      progress: progress.fonts,
      check: () => {
        if (signal.aborted) throw cancelled();
        if (ctx.present() !== state) throw new ReplaceFlowError("stale");
      },
    });
  }
  const pages = [...skipped, ...[...answers.values()].map((a) => a.input)];
  const changes = [...answers.values()].flatMap((a) => (a.change === null ? [] : [a.change]));
  // 화면 찾기가 읽지 못한 쪽은 일치가 없어 묻지 않는다 — 조용히 건너뛰지 않게 요약·알림에 센다(수정 1 I1)
  // 5단계 B1(I11): 적용된 가리기 영역이 있으면 요약에 고정 문구 하나 — 가린 줄은 엔진이 찾기 단계부터 뺐고 셈하지 않는다
  return { expected: state, pages, changes, summary: summarizeReplace(pages, failedPages, hasApplied(state)) };
}

/** 쪽 하나를 묻고(fonts — 둘째 걸음) 다시 묶는다. 끊기면 cancelled, 그 사이 상태가 바뀌면 stale */
async function askPage(
  ctx: Ctx, state: DocState, at: { readonly page: PageId; readonly screen: number }, job: SummaryJob, signal: AbortSignal, fonts?: Readonly<Record<string, LineFontChoice>>,
): Promise<Answer> {
  const { page, screen } = at;
  const p = lineEditablePage(state, page)!;
  const now = lineEditsOn(state, page);
  const body = { ...requestOf(state, page, p, now, job.query, job.replacement), judge: true, ...(fonts === undefined ? {} : { fonts }) };
  const result = await ctx.engine.lineReplace(body, signal);
  const settled = await settle(ctx, p, now, result.changes, signal, extrasOf(body));
  if (signal.aborted) throw cancelled();
  if (ctx.present() !== state) throw new ReplaceFlowError("stale");
  const input: ReplacePageInput = { page, screen, result, ...(settled.dropped > 0 ? { dropped: settled.dropped } : {}), ...(settled.lost.length > 0 ? { lost: settled.lost } : {}) };
  return { input, change: settled.edits !== null && !sameEdits(settled.edits, now) ? { page, edits: settled.edits } : null };
}

/** 쪽 하나를 다시 묶은 결과: edits null = 꼴이 틀린 바뀜(넣지 않는다), dropped = 함께 빼는 사용자 편집 수, lost = 이 바꾸기가 들어가지 않는 줄 */
interface Settled { readonly edits: readonly LineEdit[] | null; readonly dropped: number; readonly lost: readonly number[] }

/** 줄 정보를 물어 거른다. 끊김은 던지고, 그 밖의 실패는 null */
async function ask(ctx: Ctx, p: SourcePage, edits: readonly LineEdit[], signal: AbortSignal | undefined, extras: LineInfoExtras): Promise<ReturnType<typeof recheck> | null> {
  try {
    return recheck(edits, await askLineInfo(ctx.engine, p, edits.map(toLineInput), signal, extras));
  } catch (e) {
    if (isEngineError(e) && e.code === "cancelled") throw e;
    return null;
  }
}

/**
 * 쪽 하나의 새 목록: 지금 목록에 줄 단위로 병합하고, 편집을 지운 줄이 있으면 남는 편집을 다시 묶는다(D24 — 줄 정보를 한 번 묻는다). 줄 정보가 실패하면
 * 병합한 목록 그대로(되돌리기 연쇄와 같이 — 깨진 남는 편집은 저장 때 검사 6 이 알린다). 끊김은 던진다.
 * 다시 묶기가 이 바꾸기의 새 편집까지 빼면(lost) settleLost 로 — 그 줄은 바꾸기 전 사용자 편집으로 되돌린다(수정 2 I2)
 */
async function settle(
  ctx: Ctx, p: SourcePage, now: readonly LineEdit[], changes: readonly ReplaceChangeShape[] | null, signal: AbortSignal | undefined, extras: LineInfoExtras,
): Promise<Settled> {
  const merged = mergeChanges(now, changes);
  if (merged === null) return { edits: null, dropped: 0, lost: [] };
  if (merged.cleared === 0 || merged.edits.length === 0) return { edits: merged.edits, dropped: 0, lost: [] };
  const first = await ask(ctx, p, merged.edits, signal, extras);
  if (first === null) return { edits: merged.edits, dropped: 0, lost: [] };
  const left = new Set(first.kept.map((e) => e.line));
  const lost = (changes ?? []).filter((c) => c.edit !== null && !left.has(c.line)).map((c) => c.line);
  if (lost.length === 0) return { edits: first.kept, dropped: first.dropped, lost };
  return settleLost(ctx, p, now, merged.edits, changes ?? [], lost, signal, extras);
}

/**
 * 수정 2 I2 — [바꾸기] 한 곳과 같은 규칙(먼저 받은 편집이 이긴다, 사용자 편집을 잃는 길이 없다): lost 줄의 새 편집을 바꾸기 전 사용자 편집으로
 * 되돌린(없었으면 뺀) 목록으로 줄 정보를 한 번 더 물어 거른다. 이 바꾸기의 나머지 새 편집과 되돌린 사용자 편집이 모두 남으면(안정) 그 목록을 쓴다 —
 * 함께 빼는 것은 그 밖의 사용자 편집뿐이고 dropped 로 센다. 하나라도 또 빠지거나 줄 정보가 실패하면(안정하지 않음) 그 쪽의 바꾸기를 넣지 않는다 —
 * 목록은 지금 그대로, 바뀜의 모든 줄이 lost(그 곳들은 "함께 고칠 수 없음")
 */
async function settleLost(
  ctx: Ctx, p: SourcePage, now: readonly LineEdit[], merged: readonly LineEdit[], changes: readonly ReplaceChangeShape[], lost: readonly number[], signal: AbortSignal | undefined,
  extras: LineInfoExtras,
): Promise<Settled> {
  const before = new Map(now.map((e) => [e.line, e] as const));
  const gone = new Set(lost);
  const restored = merged.flatMap((e) => (!gone.has(e.line) ? [e] : before.has(e.line) ? [before.get(e.line)!] : []));
  // 남아야 하는 줄: 이 바꾸기의 남은 새 편집 + 되돌린 사용자 편집
  const held = [...changes.filter((c) => c.edit !== null && !gone.has(c.line)).map((c) => c.line), ...lost.filter((l) => before.has(l))];
  const unstable: Settled = { edits: now, dropped: 0, lost: changes.map((c) => c.line) };
  if (restored.length === 0) return { edits: restored, dropped: 0, lost };
  const second = await ask(ctx, p, restored, signal, extras);
  if (second === null) return unstable;
  const left = new Set(second.kept.map((e) => e.line));
  return held.every((l) => left.has(l)) ? { edits: second.kept, dropped: second.dropped, lost } : unstable;
}

/** 넣지 못한 까닭의 문구: 상태가 바뀌었으면 다시 확인, 그대로인데 이력이 받지 않았으면(끼워 넣는 중 등) 글 고치기의 stale */
function staleText(ctx: Ctx, expected: DocState): string {
  return ctx.present() !== expected ? REPLACE_TEXT.stale : LINE_TEXT.stale;
}

function applyPlan(ctx: Ctx, plan: ReplacePlan): "applied" | "stale" | "empty" {
  const id = plan.expected.base;
  if (ctx.present() !== plan.expected) {
    ctx.notify(REPLACE_TEXT.stale, id);
    return "stale";
  }
  if (plan.changes.length === 0) return "empty";
  if (!ctx.flow.setMany(plan.changes, plan.expected)) {
    ctx.notify(staleText(ctx, plan.expected), id);
    return "stale";
  }
  ctx.notify(appliedText(plan.summary.accepted, plan.summary.dropped, plan.summary.unreadPages), id);
  return "applied";
}

/** [바꾸기] ①②: 곳 찾기 → 강조 상자와 겹치는 곳 고르기. 없으면 none(알림) */
async function replaceAt(ctx: Ctx, input: ReplaceOneInput, signal?: AbortSignal): Promise<ReplaceOneResult> {
  const expected = ctx.present();
  const id = ctx.docId();
  const p = lineEditablePage(expected, input.page);
  const none = () => (ctx.notify(REPLACE_TEXT.none, id), NONE);
  if (expected === undefined || p === null || prepareQuery(input.query) === "") return none();
  const now = lineEditsOn(expected, input.page);
  const body = requestOf(expected, input.page, p, now, input.query, input.replacement);
  const found = await ctx.engine.lineReplace({ ...body, judge: false }, signal);
  const i = ctx.pick(input.highlight, found.places.map((pl) => ({ box: input.toLayer(pl.box) })));
  if (i === null) return none();
  const at = found.places[i]!;
  return judgeOne(ctx, { page: input.page, p, now, expected, id, body, only: { line: at.line, start: at.start, end: at.end } }, signal);
}

interface OneJob {
  readonly page: PageId; readonly p: SourcePage; readonly now: readonly LineEdit[]; readonly expected: DocState; readonly id: string | undefined;
  readonly body: Omit<LineReplaceRequestBody, "judge">;
  readonly only: { readonly line: number; readonly start: number; readonly end: number };
}

/** [바꾸기] ③④: 고른 곳 하나만 판정 → 받아지면 병합·다시 묶기 → line-set 한 칸(expected = 곳 찾기 앞의 상태 — 그 사이 바뀌면 stale) */
async function judgeOne(ctx: Ctx, job: OneJob, signal?: AbortSignal): Promise<ReplaceOneResult> {
  const stale = () => (ctx.notify(staleText(ctx, job.expected), job.id), STALE_ONE);
  if (ctx.present() !== job.expected) return stale();
  const { only } = job;
  const judged = await ctx.engine.lineReplace({ ...job.body, judge: true, only }, signal);
  const outcome = judged.places.find((pl) => pl.line === only.line && pl.start === only.start && pl.end === only.end)?.outcome;
  if (outcome === undefined) {
    ctx.notify(REPLACE_TEXT.none, job.id);
    return NONE;
  }
  const refused = (o: Extract<ReplaceOutcome, { ok: false }>) => (ctx.notify(refusalText(o, judged.block ?? undefined), job.id), { kind: "refused", outcome: o } as const);
  if (!outcome.ok) return refused(outcome);
  // 바꿔도 글이 같다(접으면 같은 말 — 이미 바꿀 말과 같은 글): 엔진은 ok 를 주지만 바뀜에 그 줄이 없다(수정 1 m1)
  if (!(judged.changes ?? []).some((c) => c.line === only.line)) return (ctx.notify(REPLACE_TEXT.same, job.id), SAME);
  const settled = await settle(ctx, job.p, job.now, judged.changes, signal, extrasOf(job.body));
  if (signal?.aborted === true) throw cancelled();
  if (settled.edits === null) throw new EngineError("internal", LINE_TEXT.failedApply);
  if (ctx.present() !== job.expected) return stale();
  if (settled.lost.includes(only.line)) return refused({ ok: false, reason: "conflict" });
  if (!sameEdits(settled.edits, job.now) && !ctx.flow.setMany([{ page: job.page, edits: settled.edits }], job.expected)) return stale();
  ctx.notify(oneText(settled.dropped), job.id);
  return { kind: "replaced", verdict: outcome.verdict };
}
