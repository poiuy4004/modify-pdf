// 바꾸기 줄의 두 일(4단계 B 과제 11): [모두 바꾸기] 요약과 [바꾸기] 한 곳. 화면 상태는 replace-state.ts 의 사건으로만 알린다(useReplace 가 잇는다).
//  요약: 찍힌 글자 집합을 원본마다 먼저 만든다(flow.prepare — 진행을 1/2 단계로 보인다. 과제 9 우려 1: 집합이 없는 큰 문서에서 첫 쪽 요청이 0/N 에 오래
//  머물지 않게) → 흐름의 summarize(쪽 n/N — 2/2 단계, 그 뒤 글꼴 확인이 일어나면 3/3 — 4단계 C 과제 12). 끊김(signal)은 부른 쪽이 이미 상태를 바꿨으므로
//  아무것도 알리지 않는다. 글꼴 흐름(fonts — 과제 10 의 replacePolicy)이 있으면 칸 값(allowFallback)으로 정책을 만들어 summarize 에 넘긴다(D23).
//  한 곳(D18·D30): 지금 강조된 일치의 Range 상자를 줄 층 px 로 → replaceOne → 받아지면 find-resume(바꾼 일치의 자리 — 다시 찾기가 끝난 뒤 다음 일치).
//  그 쪽 글자층이 내려가 있으면(화면 밖으로 스크롤) 그 곳을 드러내고(find-reveal) 글자층이 생기기를 기다려 같은 누르기 안에서 바꾼다(수정 1 I1).
//  기다리는 사이 지금 일치·찾기 결과가 바뀌면(moved) 또는 문서가 바뀌면(stale) 바꾸지 않는다. 상한을 넘으면 offscreen.
//  문서 지켜보기(5단계 A 과제 9 — D25): 요약이 열려 있거나 도는 동안 present 가 요약 때 상태와 달라지면 document-changed 를 한 번 보낸다(실행 취소도 —
//  onDocumentChange 는 실행 취소를 잡지 못한다, 코드 사실 7.2). useReplace 가 요약이 닫히면 끊는다. 우리 적용([바꾸기 적용] — line-set 을 동기로 보내
//  구독자가 그 자리에서 불린다)이 바꾼 것은 문서 바뀜으로 보지 않는다: applySummary 가 적용하는 동안 guard 를 세운다(과제 9 수정 1).
//  흐름이 낸 알림(바꿨습니다·바꿀 수 없음·거절·stale·같은 글)은 다시 알리지 않고 화면에만 보인다. 흐름이 알리지 않는 것(화면 밖·오류)은 live 로.
import type { AppStore, FindAction, FindState } from "../app/app-store.ts";
import type { LineFlow } from "../app/line-flow.ts";
import type { LineFontFlow } from "../app/line-font-flow.ts";
import { LINE_TEXT, refusalText } from "../app/line-text.ts";
import { pagesToAsk, ReplaceFlowError, type ReplaceFlow, type ReplaceOneResult, type ReplacePlan } from "../app/replace-flow.ts";
import type { ReplaceProgress } from "../app/replace-progress.ts";
import { REPLACE_TEXT } from "../app/replace-text.ts";
import type { PageGeometry } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { Match } from "../core/find.ts";
import { REPLACE_REVEAL_POLL_MS, REPLACE_REVEAL_WAIT_MS } from "../core/limits.ts";
import type { Box } from "../core/replace-pick.ts";
import { isEngineError } from "../engine/errors.ts";
import { currentRangeOf } from "../viewer/find-highlights.ts";
import { glyphPages, layerBoxer, shouldCloseSummary, unionBox, viewPageId, type ReplaceEvent, type SummaryEvent } from "./replace-state.ts";
import type { SummaryJob } from "./summary-runner.ts";

export interface ReplaceWiring {
  readonly replace: ReplaceFlow;
  readonly lines: Pick<LineFlow, "prepare">;
  /** subscribe: 요약이 열려 있는 동안 문서가 바뀌는지 지켜본다(5단계 A 과제 9) */
  readonly store: Pick<AppStore, "getState" | "subscribe">;
  /** 새 글자의 글꼴 흐름(4단계 C 과제 10·12 — 요약의 둘째 걸음 정책). 없으면 글꼴 확인을 하지 않는다 */
  readonly fonts?: Pick<LineFontFlow, "replacePolicy">;
}

/** 적용하는 동안 세우는 깃발 — 지켜보기가 그동안의 문서 바뀜(우리 적용)을 건너뛴다 */
export interface SummaryWatchGuard { applying: boolean }
export const summaryWatchGuard = (): SummaryWatchGuard => ({ applying: false });

/**
 * [바꾸기 적용]: 깃발을 세운 채 적용하고(적용이 동기로 부른 구독자는 document-changed 를 내지 않는다) applied 를 보낸다. 적용되면 true.
 * 그 뒤의 알림은 상태기가 이미 요약을 떠나 있어(idle·stale·empty) document-changed 가 와도 버린다
 */
export function applySummary(replace: Pick<ReplaceFlow, "apply">, plan: ReplacePlan, guard: SummaryWatchGuard, send: (e: ReplaceEvent) => void): boolean {
  guard.applying = true;
  let result: ReturnType<ReplaceFlow["apply"]>;
  try {
    result = replace.apply(plan);
  } finally {
    guard.applying = false;
  }
  send({ type: "applied", result });
  return result === "applied";
}

/**
 * 요약이 열려 있는 동안(expected = 요약 때 상태, 요약 중이면 지켜보기를 시작할 때의 상태) present 가 달라지면 document-changed 를 한 번 보낸다.
 * 이미 달라졌으면 곧바로. 끄는 함수를 돌려준다
 */
export function watchSummaryDocument(store: ReplaceWiring["store"], expected: DocState | undefined, send: (e: ReplaceEvent) => void, guard?: SummaryWatchGuard): () => void {
  let sent = false;
  const check = () => {
    if (sent || guard?.applying === true || !shouldCloseSummary(store.getState().doc?.history.present, { expected })) return;
    sent = true;
    send({ type: "document-changed" });
  };
  const off = store.subscribe(check);
  check();
  return off;
}

/** 보기 쪽 i 의 쪽 요소(줄 층이 inset 0 으로 덮는 요소)와 그 쪽의 기하·배율 */
export type PageFrame = (index: number) => { readonly element: HTMLElement; readonly geometry: PageGeometry; readonly scale: number } | null;

/** 요약 사건(차례 빼고) — runSummary 가 일의 차례를 붙여 보낸다 */
type Untokened = SummaryEvent extends infer E ? (E extends unknown ? Omit<E, "token"> : never) : never;

/**
 * [모두 바꾸기] 요약 한 번. job = 이 일의 차례와 칸 "글꼴이 없는 곳은 다른 글꼴로 넣기" 값(summary-runner.ts). 보내는 사건마다 차례를 싣는다 —
 * 상태기가 지금 차례가 아닌 사건을 버린다(수정 1 m1). 끊기면 아무것도 보내지 않는다
 */
export async function runSummary(w: ReplaceWiring, job: SummaryJob, signal: AbortSignal, send: (e: ReplaceEvent) => void): Promise<void> {
  const { token, allowFallback } = job;
  const live = (e: Untokened) => void (!signal.aborted && send({ ...e, token } as SummaryEvent));
  try {
    const { doc, find } = w.store.getState();
    const state = doc?.history.present;
    if (state === undefined) throw new ReplaceFlowError("stale");
    live({ type: "progress", stage: "pages", done: 0, total: pagesToAsk(state, find.matches).asked.length });
    const glyphs = glyphPages(state, find.matches);
    if (glyphs.length > 0) live({ type: "stage", stage: "glyphs" });
    let base = 0;
    for (const page of glyphs) {
      let last = 0;
      await w.lines.prepare(page, (p) => ((last = p.total), live({ type: "progress", stage: "glyphs", done: base + p.next, total: base + p.total })), signal);
      base += last;
    }
    live({ type: "stage", stage: "pages" });
    const policy = w.fonts?.replacePolicy(allowFallback);
    const onProgress = (done: number, total: number, p: ReplaceProgress) => live({ type: "progress", stage: p.stage, done, total, ratio: p.ratio });
    const plan = await w.replace.summarize(find.query, find.replacement, onProgress, signal, policy);
    live({ type: "planned", plan });
  } catch (e) {
    if (signal.aborted) return;
    const why = isEngineError(e) && e.code === "cancelled" ? "cancelled" : e instanceof ReplaceFlowError ? "stale" : "error";
    send({ type: "failed", why, token });
  }
}

/** 한 곳 결과 → 화면에 보일 글(흐름이 이미 알렸다) */
export function oneResultText(r: ReplaceOneResult): string {
  switch (r.kind) {
    case "replaced": return REPLACE_TEXT.one;
    case "none": return REPLACE_TEXT.none;
    case "same": return REPLACE_TEXT.same;
    case "stale": return REPLACE_TEXT.stale;
    case "refused": return refusalText(r.outcome);
  }
}

/** 한 곳의 결과 글: shown = 화면에 보일 글, speak = 흐름이 알리지 않아 이 줄이 낭독할 글 */
export interface OneNote { readonly shown: string; readonly speak: boolean }

/** 강조된 일치의 화면 상자(줄 층 px)와 PDF → 층 px 변환. 글자층·Range 가 없으면 null */
export type Locate = (match: Match) => { readonly highlight: Box; readonly toLayer: (box: Box) => Box } | null;

export interface OneDeps {
  readonly locate: Locate;
  /** 살피는 간격만큼 쉰다(시험은 곧바로 풀리는 가짜) */
  readonly sleep: (ms: number) => Promise<void>;
}

/** 브라우저의 locate: 보기 쪽의 쪽 요소·기하와 그 쪽 지금 일치의 Range(D18) */
export function domLocate(frame: PageFrame): Locate {
  return (match) => {
    const at = frame(match.page);
    const range = currentRangeOf(match.page);
    const highlight = at === null || range === null ? null : unionBox(Array.from(range.getClientRects()), at.element.getBoundingClientRect());
    return at === null || highlight === null ? null : { highlight, toLayer: layerBoxer(at.geometry, at.scale) };
  };
}

type Located = NonNullable<ReturnType<Locate>>;

/** 누른 때의 문서·찾기 상태와 지금 일치 */
interface Pressed { readonly doc: ReturnType<ReplaceWiring["store"]["getState"]>["doc"]; readonly find: FindState; readonly match: Match }

/** 드러낸 뒤 기다리기: 끊기면 null, 일치·문서가 바뀌면 그 까닭, 상한을 넘으면 offscreen */
async function waitLocate(w: ReplaceWiring, deps: OneDeps, at: Pressed, signal: AbortSignal): Promise<Located | OneNote | null> {
  const { doc, find, match } = at;
  for (let waited = 0; waited < REPLACE_REVEAL_WAIT_MS; waited += REPLACE_REVEAL_POLL_MS) {
    await deps.sleep(REPLACE_REVEAL_POLL_MS);
    if (signal.aborted) return null;
    const now = w.store.getState();
    if (now.doc?.history.present !== doc?.history.present) return { shown: REPLACE_TEXT.stale, speak: true };
    if (now.find.matches !== find.matches || now.find.current !== find.current) return { shown: REPLACE_TEXT.moved, speak: true };
    const at = deps.locate(match);
    if (at !== null) return at;
  }
  return { shown: REPLACE_TEXT.offscreen, speak: true };
}

/** [바꾸기] 한 곳. 글자층이 없으면 그 곳을 드러내고 기다린 뒤 바꾼다(수정 1 I1) */
export async function runOne(w: ReplaceWiring, deps: OneDeps, onFind: (a: FindAction) => void, signal: AbortSignal): Promise<OneNote | null> {
  const { doc, find } = w.store.getState();
  const state = doc?.history.present;
  const match = find.current === null ? undefined : find.matches[find.current];
  const page = state === undefined || match === undefined ? null : viewPageId(state, match.page);
  if (match === undefined || page === null) return { shown: REPLACE_TEXT.moved, speak: true };
  let at: Located | OneNote | null = deps.locate(match);
  if (at === null) {
    onFind({ type: "find-reveal" });
    at = await waitLocate(w, deps, { doc, find, match }, signal);
  }
  if (at === null || signal.aborted) return null;
  if ("shown" in at) return at;
  return replaceAt(w, { page, match, at }, onFind, signal);
}

async function replaceAt(w: ReplaceWiring, job: { page: PageId; match: Match; at: Located }, onFind: (a: FindAction) => void, signal: AbortSignal): Promise<OneNote | null> {
  const { find } = w.store.getState();
  try {
    const r = await w.replace.replaceOne({ page: job.page, query: find.query, replacement: find.replacement, highlight: job.at.highlight, toLayer: job.at.toLayer }, signal);
    if (signal.aborted) return null;
    // D30: 다시 찾기(line-set 의 refind)가 끝난 뒤 리듀서가 이 자리 다음 일치를 고른다
    if (r.kind === "replaced") onFind({ type: "find-resume", page: job.match.page, start: job.match.start });
    return { shown: oneResultText(r), speak: false };
  } catch (e) {
    if (signal.aborted) return null;
    return { shown: isEngineError(e) ? e.message : LINE_TEXT.failedApply, speak: true };
  }
}
