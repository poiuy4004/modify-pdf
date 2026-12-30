// 찾기 창의 바꾸기 줄 상태기(4단계 B 과제 11 — 스펙 5.5·5.6, 계획 D29). 순수 함수만 — 흐름을 부르는 일은 useReplace.ts 가 한다.
//  [모두 바꾸기]: idle → (찾기 중이면 waiting — D29) → summarizing(글자 확인·쪽 확인·글꼴 확인 진행) → summary(plan) → 적용되면 idle(알림은 흐름이 낸다),
//    아니면 stale·empty. 오류 error, 취소 cancelled, 찾기가 잘렸거나 멈췄거나 결과가 없으면 blocked. 찾을 말·바꿀 말이 바뀌면(inputs 의 열쇠) 버린다.
//  [바꾸기] 한 곳: one(바쁨). 바쁜 동안(요약·기다림·한 곳) 두 단추 모두 막는다 — 서로도.
//  진행률(전역 규칙 6절): 찍힌 글자 집합(원본 쪽 수 G)과 흐름(쪽 판정 + 글꼴 확인 — 4단계 C 의 D23a, 흐름이 준 비율 flow)을 하나의 전체 비율로 합친다:
//  전체 = (G.done + flow × P/W) / (G.total + P/W) — P = 물을 쪽 수, W = REPLACE_PAGES_WEIGHT(흐름 몫 안에서 쪽 판정이 W, 글꼴 확인이 나머지).
//  단계마다 0% 로 되감지 않고, 뒤 원본의 총량이 알려져 비율이 줄면 앞 값을 지킨다(단조 증가). 둘째 단계가 없으면 흐름이 W 에서 끝나고 planned 로 곧바로
//  요약(완료)이 된다 — 100% 로 머물지 않는다. 단계 번호(4단계 C 과제 12): 글자 확인(있을 때)·쪽 확인은 처음부터 세고, 글꼴 확인은 일어날 때만 한 단계로
//  더한다(1/2 → 2/2 → 3/3, 글자 확인이 없으면 쪽 → 2/2 글꼴) — 일어나지 않을 단계를 미리 말하지 않는다.
//  문서가 바뀌면(5단계 A 과제 9 — D25: present 가 요약 때 상태와 달라짐, 실행 취소 포함 — useReplace 가 구독해 document-changed 를 보낸다) 요약은
//    닫히고(idle + 알림 "문서가 바뀌어 요약을 닫았습니다"), 요약 중이면 차례를 올려 도는 일을 끊고 닫는다.
//  대체 글꼴 칸(allowFallback — D23 "글꼴이 없는 곳은 다른 글꼴로 넣기", 기본 꺼짐): 요약이 있거나 도는 중에 바꾸면 새 차례로 다시 요약한다.
import type { FindState } from "../app/find-reduce.ts";
import type { ReplacePlan } from "../app/replace-flow.ts";
import type { ReplaceStage } from "../app/replace-progress.ts";
import { fontStepText, glyphStepText, progressText, REPLACE_TEXT, summaryText } from "../app/replace-text.ts";
import { REPLACE_PAGES_WEIGHT } from "../core/glyph-font-limits.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { prepareQuery, type Match } from "../core/find.ts";
import { lineEditablePage } from "../core/line-edits.ts";
import type { PageGeometry } from "../core/coords.ts";
import type { Box } from "../core/replace-pick.ts";
import { lineMatrix, lineRect } from "./line-hit.ts";

/** 화면 찾기가 [모두 바꾸기]의 N 으로 쓸 수 있는가(D29) */
export type FindReadiness = "ready" | "searching" | "truncated" | "stopped" | "none";

/** 찾을 말 칸에 친 말(typed — 디바운스 전)이 찾기 상태의 말과 접어서 다른가(과제 11 수정 1 Minor 3) */
export function queryPending(find: Pick<FindState, "query">, typed: string): boolean {
  return prepareQuery(typed) !== prepareQuery(find.query);
}

/** typed 가 찾기 상태와 다르면 그 말의 찾기를 기다린다(searching) — 옛 말의 결과로 요약하지 않는다(D29 의 "검색어 다름") */
export function findReadiness(find: Pick<FindState, "query" | "status" | "truncated" | "stopped" | "matches">, typed = find.query): FindReadiness {
  if (prepareQuery(typed) === "") return "none";
  if (find.status === "searching" || queryPending(find, typed)) return "searching";
  if (find.truncated) return "truncated";
  if (find.stopped) return "stopped";
  return find.status === "done" && find.matches.length > 0 ? "ready" : "none";
}

interface Count { readonly done: number; readonly total: number }
/** 글꼴 확인의 걸음(조각 판정 n/M 또는 쪽 다시 묻기 n/K) */
type FontCount = Count & { readonly stage: Exclude<ReplaceStage, "pages"> };
/**
 * phase = 지금 단계(null — 아직 단계 사건 전). 단계는 glyphs → pages → fonts 로만 간다(수정 1 Minor 4: 첫 문구부터 단계 이름).
 * glyphStep = 글자 확인 단계에 들어갔다, fontStep = 글꼴 확인이 일어났다(단계 번호에 센다). flow = 흐름이 준 비율(D23a — 쪽 판정 W + 글꼴 확인)
 */
export interface SummaryProgress {
  readonly phase: "glyphs" | "pages" | "fonts" | null;
  readonly glyphStep: boolean;
  readonly fontStep: boolean;
  readonly glyphs: Count;
  readonly pages: Count;
  readonly font: FontCount | null;
  readonly flow: number;
  readonly ratio: number;
}

export type AllState =
  /** note: 문서가 바뀌어 요약을 닫았다(알림만 — 요약 자리는 닫힌다) */
  | { readonly kind: "idle"; readonly note?: "changed" }
  | { readonly kind: "waiting" }
  | { readonly kind: "summarizing"; readonly progress: SummaryProgress }
  | { readonly kind: "summary"; readonly plan: ReplacePlan }
  | { readonly kind: "blocked"; readonly why: "truncated" | "stopped" | "none" }
  | { readonly kind: "empty" | "stale" | "error" | "cancelled" };

export interface ReplaceState {
  readonly all: AllState;
  /** 칸 "글꼴이 없는 곳은 다른 글꼴로 넣기"(D23 — 기본 꺼짐). 요약 자리를 닫거나 말이 바뀌어도 남는다 */
  readonly allowFallback: boolean;
  /** 지금 상태가 속한 찾을 말·바꿀 말(바뀌면 버린다) */
  readonly key: string;
  /** [바꾸기] 한 곳이 도는 중 */
  readonly one: boolean;
  /** 요약을 시작할 때마다 오른다(훅이 이 번호로 일을 시작한다) */
  readonly token: number;
}

/**
 * 요약 일(runSummary)이 보내는 사건. token = 그 일을 시작한 차례 — 지금 차례(ReplaceState.token)가 아니면 리듀서가 버린다(과제 12 수정 1 m1:
 * 칸을 바꿔 새 차례가 열린 뒤 옛 일이 끊기기 전에 보낸 요약·진행이 새 차례에 섞이지 않게)
 */
export type SummaryEvent = (
  /** ratio = 흐름이 준 전체 비율(쪽 판정·글꼴 확인 — 흐름의 진행에만. 첫 쪽 수 알림에는 없다) */
  | { type: "progress"; stage: "glyphs" | ReplaceStage; done: number; total: number; ratio?: number }
  | { type: "stage"; stage: "glyphs" | "pages" }
  | { type: "planned"; plan: ReplacePlan }
  | { type: "failed"; why: "cancelled" | "stale" | "error" }
) & { readonly token: number };

export type ReplaceEvent =
  | { type: "press-all"; ready: FindReadiness }
  | { type: "find"; ready: FindReadiness }
  | SummaryEvent
  | { type: "cancel" }
  | { type: "close" }
  | { type: "applied"; result: "applied" | "stale" | "empty" }
  | { type: "inputs"; key: string }
  | { type: "one"; busy: boolean }
  | { type: "fallback"; on: boolean; ready: FindReadiness }
  /** 요약이 열려 있거나 도는 동안 문서(present)가 바뀌었다(D25) */
  | { type: "document-changed" };

const IDLE: AllState = Object.freeze({ kind: "idle" });
const CHANGED: AllState = Object.freeze({ kind: "idle", note: "changed" });
const ZERO: SummaryProgress = Object.freeze({
  phase: null, glyphStep: false, fontStep: false, glyphs: { done: 0, total: 0 }, pages: { done: 0, total: 0 }, font: null, flow: 0, ratio: 0,
});

export const initialReplace: ReplaceState = Object.freeze({ all: IDLE, allowFallback: false, key: "", one: false, token: 0 });

/** 요약·기다림·한 곳 가운데 하나라도 도는 중인가 */
export function replaceBusy(s: ReplaceState): boolean {
  return s.one || s.all.kind === "waiting" || s.all.kind === "summarizing";
}

/** 찾기 준비 상태에 따라: 시작(새 번호)·기다림·막힘 */
function begin(s: ReplaceState, ready: FindReadiness): ReplaceState {
  if (ready === "ready") return { ...s, all: { kind: "summarizing", progress: ZERO }, token: s.token + 1 };
  if (ready === "searching") return { ...s, all: { kind: "waiting" } };
  return { ...s, all: { kind: "blocked", why: ready } };
}

function enter(p: SummaryProgress, stage: "glyphs" | "pages"): SummaryProgress {
  if (p.phase === stage || p.phase === "pages" || p.phase === "fonts") return p;
  return { ...p, phase: stage, glyphStep: p.glyphStep || stage === "glyphs" };
}

/** 전체 비율: 글자 확인(G 쪽)과 흐름(P/W 몫)을 합친다. 일이 아직 없으면 0 */
function overall(p: SummaryProgress): number {
  const flowUnits = p.pages.total / REPLACE_PAGES_WEIGHT;
  const sum = p.glyphs.total + flowUnits;
  return sum > 0 ? (p.glyphs.done + p.flow * flowUnits) / sum : 0;
}

/** 진행 하나를 담는다. 흐름의 비율은 단조(늦게 온 작은 값은 버린다), 유한한 값만. 글꼴 걸음이 오면 글꼴 단계로(되돌지 않는다) */
function advance(p: SummaryProgress, e: Extract<ReplaceEvent, { type: "progress" }>): SummaryProgress {
  const flow = e.ratio !== undefined && Number.isFinite(e.ratio) ? Math.max(p.flow, Math.min(1, e.ratio)) : p.flow;
  const { done, total } = e;
  const next: SummaryProgress =
    e.stage === "glyphs" ? { ...p, glyphs: { done, total } }
    : e.stage === "pages" ? { ...p, pages: { done, total }, flow }
    : { ...p, phase: "fonts", fontStep: true, font: { stage: e.stage, done, total }, flow };
  const ratio = overall(next);
  return { ...next, ratio: Number.isFinite(ratio) ? Math.max(p.ratio, Math.min(1, ratio)) : p.ratio };
}

/** 칸을 바꾼다: 요약이 있거나 도는 중이면 새 차례로 다시(진행은 처음부터 — 새 일), 아니면 값만 */
function toggleFallback(s: ReplaceState, on: boolean, ready: FindReadiness): ReplaceState {
  if (on === s.allowFallback) return s;
  const next = { ...s, allowFallback: on };
  return s.all.kind === "summary" || s.all.kind === "summarizing" ? begin(next, ready) : next;
}

/** 요약 사건 가운데 지금 차례가 아닌 것(옛 일이 늦게 보낸 것) */
function staleRun(s: ReplaceState, e: ReplaceEvent): boolean {
  return (e.type === "progress" || e.type === "stage" || e.type === "planned" || e.type === "failed") && e.token !== s.token;
}

export function reduceReplace(s: ReplaceState, e: ReplaceEvent): ReplaceState {
  const { all } = s;
  if (staleRun(s, e)) return s;
  switch (e.type) {
    case "press-all":
      return replaceBusy(s) ? s : begin(s, e.ready);
    case "find":
      return all.kind === "waiting" && e.ready !== "searching" ? begin(s, e.ready) : s;
    case "progress":
      return all.kind === "summarizing" ? { ...s, all: { kind: "summarizing", progress: advance(all.progress, e) } } : s;
    case "stage":
      return all.kind === "summarizing" ? { ...s, all: { kind: "summarizing", progress: enter(all.progress, e.stage) } } : s;
    case "planned":
      return all.kind === "summarizing" ? { ...s, all: { kind: "summary", plan: e.plan } } : s;
    case "failed":
      return all.kind === "summarizing" ? { ...s, all: { kind: e.why } } : s;
    case "cancel":
      return all.kind === "summarizing" || all.kind === "waiting" ? { ...s, all: { kind: "cancelled" } } : s;
    case "close":
      return all === IDLE ? s : { ...s, all: IDLE };
    case "applied":
      return all.kind !== "summary" ? s : { ...s, all: e.result === "applied" ? IDLE : { kind: e.result } };
    case "inputs":
      return e.key === s.key ? s : { ...s, key: e.key, all: IDLE };
    case "one":
      return e.busy === s.one ? s : { ...s, one: e.busy };
    case "fallback":
      return toggleFallback(s, e.on, e.ready);
    case "document-changed":
      if (all.kind === "summary") return { ...s, all: CHANGED };
      return all.kind === "summarizing" ? { ...s, all: CHANGED, token: s.token + 1 } : s;
  }
}

/** 열린 요약을 닫을까: 지금 상태(present)가 요약 때 상태(plan.expected — 요약 중이면 구독을 시작할 때의 상태)와 다르면(D25 — 실행 취소 포함) */
export function shouldCloseSummary(present: DocState | undefined, plan: { readonly expected: DocState | undefined }): boolean {
  return present !== plan.expected;
}

export interface ReplaceControls {
  readonly all: { readonly disabled: boolean; readonly reason: string | null };
  readonly one: { readonly disabled: boolean; readonly reason: string | null };
}

/**
 * 두 단추의 막힘: 검색어 없음·결과 0, 바쁨(서로도), [바꾸기]는 강조 없음·칸의 말이 아직 찾기에 들지 않음(까닭 — 수정 1 Minor 3),
 * [모두 바꾸기]는 잘림·멈춤(까닭 — D29). 칸의 말이 다를 때 [모두 바꾸기]는 누를 수 있다(그 말의 찾기를 기다린다)
 */
export function replaceControls(find: FindState, s: ReplaceState, typed = find.query): ReplaceControls {
  const pending = queryPending(find, typed) && prepareQuery(typed) !== "";
  const none = prepareQuery(typed) === "" || (!pending && (find.status === "idle" || (find.status === "done" && find.matches.length === 0)));
  const busy = replaceBusy(s);
  const reason = pending || find.status !== "done" ? null : find.truncated ? REPLACE_TEXT.truncatedFind : find.stopped ? REPLACE_TEXT.stoppedFind : null;
  return {
    all: { disabled: none || busy || reason !== null, reason: none ? null : reason },
    one: { disabled: none || busy || pending || find.current === null, reason: pending ? REPLACE_TEXT.pendingFind : null },
  };
}

const BLOCKED_TEXT = { truncated: REPLACE_TEXT.truncatedFind, stopped: REPLACE_TEXT.stoppedFind, none: REPLACE_TEXT.empty } as const;

/** 요약 자리 알림(role=status)에 넣을 글. 진행 중은 진행률 바가 알린다 */
export function announceOf(all: AllState): string {
  switch (all.kind) {
    case "idle":
      return all.note === "changed" ? REPLACE_TEXT.changedClosed : "";
    case "summarizing":
      return "";
    case "waiting":
      return REPLACE_TEXT.waitFind;
    case "summary":
      return summaryText(all.plan.summary)[0] ?? "";
    case "blocked":
      return BLOCKED_TEXT[all.why];
    case "empty":
      return REPLACE_TEXT.empty;
    case "stale":
      return REPLACE_TEXT.stale;
    case "error":
      return REPLACE_TEXT.summaryFailed;
    case "cancelled":
      return REPLACE_TEXT.cancelled;
  }
}

/** 요약 자리의 live 알림: 잘림·멈춤 막힘은 까닭 문단(role=status)이 이미 읽으므로 뺀다 — 두 번 읽지 않게(수정 1 Minor 6) */
export function liveOf(all: AllState): string {
  return all.kind === "blocked" && all.why !== "none" ? "" : announceOf(all);
}

/**
 * 진행률 바 옆 단계 문구: 단계 번호(단계가 둘 이상이면 n/N — 글꼴 확인은 일어난 뒤에만 센다)와 지금 단계의 이름·걸음 n/N. 단계 사건 전에는 빈 글.
 * 총수가 0 인 걸음은 수를 말하지 않는다(글자 확인·글꼴 확인은 이름만, 이름이 없는 쪽 확인은 빈 글)
 */
export function stepText(p: SummaryProgress): string {
  if (p.phase === null) return "";
  const steps = (p.glyphStep ? 1 : 0) + 1 + (p.fontStep ? 1 : 0);
  const at = p.phase === "glyphs" ? 1 : p.phase === "pages" ? (p.glyphStep ? 2 : 1) : steps;
  const head = steps > 1 ? `${at}/${steps} ` : "";
  if (p.phase === "glyphs") return head + glyphStepText(p.glyphs.done, p.glyphs.total);
  if (p.phase === "pages") return p.pages.total > 0 ? head + progressText(p.pages.done, p.pages.total) : "";
  const f = p.font;
  return head + (f === null || f.total === 0 ? REPLACE_TEXT.fontStep : fontStepText(f.stage, f.done, f.total));
}

/** 일치가 있는 보기 쪽 가운데 고칠 수 있는 쪽을, 원본마다 첫 쪽 하나씩(쪽 차례) — 찍힌 글자 집합을 먼저 만들 쪽(flow.prepare) */
export function glyphPages(state: DocState, matches: readonly Match[]): PageId[] {
  const ids = state.order.filter((id) => Object.hasOwn(state.pages, id));
  const seen = new Set<string>();
  const out: PageId[] = [];
  for (const i of [...new Set(matches.map((m) => m.page))].sort((a, b) => a - b)) {
    const page = ids[i];
    const p = page === undefined ? null : lineEditablePage(state, page);
    if (p === null || seen.has(p.source)) continue;
    seen.add(p.source);
    out.push(p.id);
  }
  return out;
}

interface RectLike { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** 화면 사각형(getClientRects)의 합집합을 기준 요소(줄 층과 같은 쪽 요소)의 왼쪽 위 기준 px 상자로. 넓이 0 은 뺀다 */
export function unionBox(rects: Iterable<RectLike>, origin: { readonly left: number; readonly top: number }): Box | null {
  let box: [number, number, number, number] | null = null;
  for (const r of rects) {
    if (r.right <= r.left || r.bottom <= r.top) continue;
    const b: [number, number, number, number] = [r.left - origin.left, r.top - origin.top, r.right - origin.left, r.bottom - origin.top];
    box = box === null ? b : [Math.min(box[0], b[0]), Math.min(box[1], b[1]), Math.max(box[2], b[2]), Math.max(box[3], b[3])];
  }
  return box;
}

/** 보기 차례(찾기 일치의 page — viewPages 처럼 pages 에 없는 차례 항목은 건너뛴다) → 쪽 번호 */
export function viewPageId(state: DocState, index: number): PageId | null {
  return state.order.filter((id) => Object.hasOwn(state.pages, id))[index] ?? null;
}

/** PDF 기본 좌표 상자 → 줄 층 px 상자(D18 — 줄 층의 lineRect 와 같은 행렬, 최소 크기로 넓히지 않는다) */
export function layerBoxer(geometry: PageGeometry, scale: number): (box: Box) => Box {
  const m = lineMatrix(geometry, scale);
  return (box) => {
    const r = lineRect(m, box, 0);
    return [r.left, r.top, r.left + r.width, r.top + r.height];
  };
}
