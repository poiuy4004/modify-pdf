// 기존 글 고치기의 흐름(4단계 A 과제 11, 스펙 4·5.2·5.6): 줄 정보 읽기(창고 — line-info-store.ts), 찍힌 글자 집합 준비(진행률),
// 미리 판정, 끝내기(판정 → 이력 한 칸). 화면(과제 12·13)이 부른다.
//  - 적용은 두 걸음이다: ① 엔진 판정 → ② 받아들여졌을 때만 이력 한 칸(line-commit). 거절이면 상태를 바꾸지 않고 판정을 돌려준다
//    (입력 칸이 까닭을 보인다). 엔진 오류(던짐)는 거절로 바꾸지 않고 그대로 던진다 — 입력 칸이 "고치지 못했습니다 + 다시 시도"로 보인다.
//  - "그대로"(unchanged) 편집은 상태에 남지 않는다(남으면 바뀐 게 없어도 저장이 다시 쓰기 길로 간다): 그 줄에 편집이 있으면 원래대로,
//    없으면 아무것도 하지 않는다. unchanged 판단은 엔진이 한다(B 의 D3 — 글이 원본과 같아도 서식이 있으면 편집이 남는다).
//  - 판정에 남는 글(text — 친 공백의 연속·앞뒤가 접힌 글)이 있으면 친 글이 아니라 그 글을 저장한다(저장 때 다시 계산하는 글과 같게 — 과제 8 보강 4).
//  - 4단계 B 과제 8: 끝내기·미리 판정에 서식(입력 중 초안 — D21), 줄 층의 서식 바꾸기(line-format-flow.ts), 되돌리기 연쇄
//    (line-revert-flow.ts — D24), 여러 쪽 한 칸(setMany → line-set). 서식·되돌리기는 엔진을 기다리는 동안 그 줄을 바쁨으로 둔다(line-busy.ts —
//    같은 줄의 두 번째 실행을 막고, 화면이 즉시 aria-disabled 로 보인다. 스피너는 과제 10)
import { uncoveredSlots } from "./line-font-cover.ts";
import type { DocState, PageId, SourcePage } from "../core/doc-state.ts";
import type { LineFontChoice } from "../core/glyph-font-key.ts";
import type { LineFormat } from "../core/line-format.ts";
import { lineEditablePage, lineEditsOn, sameLineEdit, toLineInput, type LineEdit } from "../core/line-edits.ts";
import type { LineInfo, LineJudgement, LinePageInfo } from "../core/line-info.ts";
import { cleanLineText } from "../core/text-input.ts";
import type { EngineClient } from "../engine/client.ts";
import { EngineError, isInterruption } from "../engine/errors.ts";
import type { AppStore } from "./app-store.ts";
import { createLineBusy } from "./line-busy.ts";
import { imageInputsOf } from "./image-edit-inputs.ts";
import { askLineInfo } from "./line-info-request.ts";
import { paragraphInputsOf } from "./paragraph-inputs.ts";
import { redactInputsOf } from "./redact-inputs.ts";
import { applyFormat } from "./line-format-flow.ts";
import { lineVersion, type LineInfoEntry, type LineInfoStore } from "./line-info-store.ts";
import type { LinePageEdits } from "./line-reduce.ts";
import { dropAndRebundle, revertLine } from "./line-revert-flow.ts";
import { LINE_TEXT, revertedWith } from "./line-text.ts";

export interface GlyphSetProgress { readonly next: number; readonly total: number }

export interface LineFlowDeps {
  readonly store: AppStore;
  readonly engine: Pick<EngineClient, "lineInfo" | "lineGlyphs" | "lineJudge">;
  readonly infos: LineInfoStore;
}

export interface LineFlow {
  /** 그 쪽의 지금 판 줄 정보를 읽는다(이미 있으면 그대로 — failed 도 그대로, 다시 읽기는 retry). 실패는 창고에 failed 로. 끊긴 읽기는 던진다 */
  load(page: PageId): Promise<LineInfoEntry>;
  retry(page: PageId): Promise<LineInfoEntry>;
  /** 그 쪽 원본의 찍힌 글자 집합을 끝까지 만든다. 진행을 알린다(단조 증가). 이미 다 만들었으면 곧바로 끝난다. 끊기면 cancelled 로 던진다 */
  prepare(page: PageId, onProgress: (p: GlyphSetProgress) => void, signal?: AbortSignal): Promise<void>;
  /**
   * 미리 판정(상태를 바꾸지 않는다). text 는 cleanLineText 를 거친 글이어야 한다(아니면 too-long). format: 초안의 서식(정규형 — 과제 10 의
   * useLineJudge 가 넘긴다). 빈 글에는 싣지 않는다(D1)
   */
  judge(page: PageId, line: LineInfo, text: string, signal?: AbortSignal, format?: LineFormat, font?: LineFontChoice): Promise<LineJudgement>;
  /**
   * 끝내기: 판정을 받아 통과하면 이력 한 칸(또는 원본과 같으면 편집 없앰). 돌려주는 값 = 판정(남는 글 text 가 있으면 화면이 입력란을 그 글로
   * 맞춘다). 판정을 기다리는 사이 문서가 바뀌었거나 이력이 받지 않았으면 넣지 않고 { ok: false, reason: "stale" }(알림은 입력 칸이 — 수정 1).
   * format: 입력 중 초안의 서식(D21) — 판정에 싣고 받아지면 편집 값에도 싣는다(없으면 format 키가 없다).
   * fontSlots: font 를 고를 때 견준 조각 열쇠(과제 11 수정 2 I2). 주면 판정의 새 글자가 그 밖의 조각에 들어갔을 때 갈래를 fallback 으로 낮춰 다시
   * 판정하고 그것을 넣는다(견준 적 없는 조각에 "가져온 글자"를 저장하지 않는다). 주지 않으면 보지 않는다(서식 바꾸기 등 — 이미 저장된 선택)
   */
  finish(page: PageId, line: LineInfo, text: string, signal?: AbortSignal, format?: LineFormat, font?: LineFontChoice, fontSlots?: readonly string[]): Promise<LineJudgement>;
  /**
   * 줄 층의 서식 바꾸기(D21): 그 줄의 지금 글 + 이 서식으로 판정 → 받아지면 한 칸(line-format-flow.ts). format 은 그 줄의 기존 서식과 합친
   * 정규형을 화면이 만들어 넘긴다(흐름은 받은 값을 그대로 — undefined 면 서식을 없앤다). 그 줄이 바쁘면 엔진에 묻지 않고 stale
   */
  format(page: PageId, line: LineInfo, format: LineFormat | undefined, signal?: AbortSignal): Promise<LineJudgement>;
  /**
   * [원래대로](D24 — line-revert-flow.ts): 그 줄의 편집을 없애고, 남는 편집을 다시 판정해 받아지지 않게 된 편집을 함께 빼고 한 칸으로
   * 넣은 뒤 알린다. 편집이 없으면 아무것도 하지 않는다. 그 줄이 바쁘면 진행 중인 일을 기다릴 뿐 다시 하지 않는다
   */
  revert(page: PageId, line: number): Promise<void>;
  /** line-set(여러 쪽 한 칸 — D17)을 보내고 받아졌는지(바뀐 것이 없어도 거짓). 목록은 지금 목록에서 만든 것(setLineEdits 의 제약) */
  setMany(changes: readonly LinePageEdits[], expected: DocState): boolean;
  /** 그 줄이 엔진을 기다리는 서식 바꾸기·되돌리기 중인가(화면이 컨트롤을 즉시 aria-disabled 로) */
  busy(page: PageId, line: number): boolean;
  /** 바쁨이 바뀔 때 알린다(useSyncExternalStore 용) */
  subscribeBusy(listener: () => void): () => void;
  /** 미리보기 응답이 실어 온 줄 정보를 그 판에 넣는다 */
  accept(page: PageId, state: DocState, info: LinePageInfo): void;
  /** 문서가 바뀌었다: 진행 중 읽기의 늦은 답을 버리고 "다 만든 원본" 기억을 잊는다(창고는 부르는 쪽이 비운다 — document-swap.ts) */
  reset(): void;
  /**
   * 워커가 다시 떴다(client onRespawn — line-parts.ts 가 잇는다): 새 워커에는 찍힌 글자 집합이 없으므로 "다 만든 원본" 기억만 잊는다. 그래서 다음
   * 첫 판정이 다시 준비 단계(진행률·취소)를 탄다(최종 검토 Minor 3). 줄 정보 창고·진행 중 읽기는 그대로(원본 모형은 같다)
   */
  forgetGlyphs(): void;
  dispose(): void;
}

const EMPTY_PAGE: LineInfoEntry = Object.freeze({ status: "ready", info: Object.freeze({ lines: Object.freeze([]), block: "no-text" }) });
const NOT_FOUND: LineInfoEntry = Object.freeze({ status: "failed", reason: LINE_TEXT.notFound });
const STOPPED = "글자 집합 만들기를 멈췄습니다";
/** 화면 전용 거절: 기다리는 사이 문서가 바뀌었거나 이력이 받지 않았거나 그 줄이 다른 일로 바쁘다 */
export const STALE: LineJudgement = Object.freeze({ ok: false, reason: "stale" });

/** 지금 차례에 있는 원본 쪽(빈 쪽·없는 쪽은 null) — 리듀서·putLineEdit 과 같은 조건(core/line-edits.ts) */
const sourcePageOf = lineEditablePage;

/**
 * 새 편집의 서식 부분: 서식이 있고 글이 비지 않을 때만 조건부 펼치기로 싣는다. `format: undefined` 키는 리듀서(isLineEdit)가 버리고 엔진
 * 모양 검사는 MALFORMED 로 던진다(과제 1 Minor 5). 빈 글("줄 전부 지움")에는 서식을 둘 수 없다(D1)
 */
const formatPart = (text: string, format: LineFormat | undefined): { readonly format?: LineFormat } =>
  (format !== undefined && text !== "" ? { format } : {});

/**
 * 글꼴 선택 부분(4단계 C 과제 10 — D2): 판정 요청에는 글이 비지 않으면 싣는다(엔진이 셋째 걸음으로 새 글자를 찾는다. 다시 등록은 엔진 클라이언트가 —
 * withFontRetry). 편집 값에는 판정이 새 글자를 실제로 넣었을 때(added > 0)만 — 받아졌어도 added 가 0 이면 떼고 저장한다(정규형)
 */
const fontPart = (text: string, font: LineFontChoice | undefined, added = 1): { readonly font?: LineFontChoice } =>
  (font !== undefined && text !== "" && added > 0 ? { font } : {});

/** 흐름 안의 걸음들이 함께 쓰는 것(line-format-flow.ts·line-revert-flow.ts 가 받는다) */
export interface FlowCtx {
  readonly store: AppStore;
  readonly engine: Pick<EngineClient, "lineInfo">;
  readonly present: () => DocState | undefined;
  readonly judge: LineFlow["judge"];
  readonly finish: LineFlow["finish"];
  readonly setMany: LineFlow["setMany"];
  /** line-revert(그 줄만 빼기)를 보내고 받아졌는지 */
  readonly revertOne: (page: PageId, line: number, expected: DocState) => boolean;
  readonly notify: (text: string) => void;
  readonly disposed: () => boolean;
  /** 흐름 판(문서가 바뀌면 — reset — 늘어난다). 기다린 일이 끝났을 때 같은 문서인지 본다 */
  readonly generation: () => number;
}

export function createLineFlow(deps: LineFlowDeps): LineFlow {
  const { store, engine, infos } = deps;
  const present = (): DocState | undefined => store.getState().doc?.history.present;
  const loader = createLoader(deps, present);
  const busy = createLineBusy();
  const prepared = new Set<string>();
  let generation = 0;
  let nonce = 0;
  let disposed = false;
  const ctx: FlowCtx = {
    store, engine, present, judge: judgeWith(engine, present),
    finish: (page, line, text, signal, format, font, fontSlots) => finishLine(ctx, page, line, text, signal, format, font, fontSlots),
    setMany: (changes, expected) => dispatched(store, present, disposed, { type: "line-set", changes, expected }),
    revertOne: (page, line, expected) => dispatched(store, present, disposed, { type: "line-revert", page, line, expected }),
    notify: (text) => store.dispatch({ type: "line-status", status: { text, nonce: ++nonce } }),
    disposed: () => disposed,
    generation: () => generation,
  };
  const reset = () => {
    generation += 1;
    prepared.clear();
    loader.reset();
  };
  return {
    load: loader.load,
    retry: loader.retry,
    forgetGlyphs: () => prepared.clear(),
    prepare: (page, onProgress, signal) => prepareGlyphs({ engine, prepared, generation: () => generation, disposed: () => disposed }, sourcePageOf(present(), page), onProgress, signal),
    judge: ctx.judge,
    finish: ctx.finish,
    format: (page, line, format, signal) => busy.run(page, line.line, () => applyFormat(ctx, page, line, format, signal), () => Promise.resolve(STALE)),
    revert: (page, line) => busy.run(page, line, () => revertLine(ctx, page, line), (inflight) => inflight.then(() => {}, () => {})),
    setMany: ctx.setMany,
    busy: busy.has,
    subscribeBusy: busy.subscribe,
    accept(page, state, info) {
      // 5단계 B1 C2(과제 8 수정 1 — 겹쳐 지키기): 적용 영역이 있는 쪽은 미리보기의 줄 정보를 넣지 않는다 — 줄 정보 요청(askLineInfo)의 결과만 쓴다
      if (disposed || sourcePageOf(state, page) === null || redactInputsOf(state, page) !== undefined) return;
      infos.set(page, lineVersion(state, page), { status: "ready", info });
    },
    reset,
    dispose() {
      disposed = true;
      reset();
    },
  };
}

/**
 * 동작을 보내고 상태가 바뀌었는가(받아졌는가). 보내기 전 상태와 견준다 — expected 와 견주면, 기다리는 사이 상태가 이미 바뀌어 리듀서가
 * 버린 동작도 "바뀌었다"로 읽힌다
 */
function dispatched(store: AppStore, present: () => DocState | undefined, disposed: boolean, action: Parameters<AppStore["dispatch"]>[0]): boolean {
  if (disposed) return false;
  const before = present();
  store.dispatch(action);
  return present() !== before;
}

/** 미리 판정(LineFlow.judge): 걸러지지 않은 글은 엔진에 보내지 않는다. others = 그 쪽의 다른 줄 편집 */
function judgeWith(engine: Pick<EngineClient, "lineJudge">, present: () => DocState | undefined): LineFlow["judge"] {
  return async (page, line, text, signal, format, font) => {
    const clean = cleanLineText(text);
    if (clean.clipped || clean.text !== text) return { ok: false, reason: "too-long" };
    const state = present();
    const p = sourcePageOf(state, page);
    if (state === undefined || p === null) return { ok: false, reason: "print-mismatch" };
    const others = lineEditsOn(state, page).filter((e) => e.line !== line.line).map(toLineInput);
    const edit = { line: line.line, print: line.print, text, ...formatPart(text, format), ...fontPart(text, font) };
    // 그 쪽에 그림 편집이 있으면 그림 편집을 싣는다(5단계 A D12′ — 겹치면 image-overlap. 회전은 싣지 않는다 — 최종 검토 I1). 없으면 요청이 지금과 같다
    const images = imageInputsOf(state, page);
    // 5단계 D(D31·개정 2 F4): 문단 편집이 있는 쪽은 그것과 적용 영역을 함께 싣는다(문단 줄의 편집·받아진 문단을 밀어내는 편집은 conflict). 없으면 지금과 같다
    const paragraphs = paragraphInputsOf(state, page);
    if (paragraphs !== undefined) return engine.lineJudge(p.source, p.sourceIndex, edit, others, signal, images, paragraphs, redactInputsOf(state, page));
    return images === undefined ? engine.lineJudge(p.source, p.sourceIndex, edit, others, signal) : engine.lineJudge(p.source, p.sourceIndex, edit, others, signal, images);
  };
}

/** 줄 정보 읽기(같은 판의 요청은 한 번 — 진행 중인 읽기를 함께 기다린다). reset 은 진행 중 읽기를 잊는다(늦은 답은 창고 칸이 바뀌어 버려진다) */
function createLoader(deps: LineFlowDeps, present: () => DocState | undefined): Pick<LineFlow, "load" | "retry" | "reset"> {
  const { engine, infos } = deps;
  const inflight = new Map<string, Promise<LineInfoEntry>>();
  /** 엔진에서 읽어 창고에 둔다. 창고의 칸이 그 사이 바뀌었으면(비움·밀려남) 넣지 않는다 */
  const read = (page: PageId, state: DocState, p: SourcePage, version: string, key: string): Promise<LineInfoEntry> => {
    const loading: LineInfoEntry = { status: "loading" };
    infos.set(page, version, loading);
    const stillOurs = () => infos.get(page, version) === loading;
    const run = (async (): Promise<LineInfoEntry> => {
      let entry: LineInfoEntry;
      try {
        const edits = lineEditsOn(state, page).map(toLineInput);
        // 5단계 A D12′(판정과 같다)·5단계 B1 D25′(적용 영역에 걸친 줄은 엔진이 redacted·빈 글로 — 판 열쇠에도 appliedKey 가 든다)
        const info = await askLineInfo(engine, p, edits, undefined, { images: imageInputsOf(state, page), redactions: redactInputsOf(state, page), paragraphs: paragraphInputsOf(state, page) });
        entry = { status: "ready", info };
      } catch (e) {
        if (isInterruption(e)) {
          if (stillOurs()) infos.delete(page, version);
          throw e;
        }
        entry = { status: "failed", reason: LINE_TEXT.failed };
      }
      if (stillOurs()) infos.set(page, version, entry);
      return entry;
    })();
    const cleared = () => void (inflight.get(key) === run && inflight.delete(key));
    run.then(cleared, cleared);
    inflight.set(key, run);
    return run;
  };
  const load = async (page: PageId): Promise<LineInfoEntry> => {
    const state = present();
    if (state === undefined || !state.order.includes(page)) return NOT_FOUND;
    const p = sourcePageOf(state, page);
    if (p === null) return EMPTY_PAGE;
    const version = lineVersion(state, page);
    const have = infos.get(page, version);
    if (have !== undefined && have.status !== "loading") return have;
    const key = `${page}\u0000${version}`;
    return inflight.get(key) ?? read(page, state, p, version, key);
  };
  return {
    load,
    retry(page) {
      const state = present();
      const version = state === undefined ? undefined : lineVersion(state, page);
      if (version !== undefined && infos.get(page, version)?.status === "failed") infos.delete(page, version);
      return load(page);
    },
    reset: () => inflight.clear(),
  };
}

/**
 * 끝내기(LineFlow.finish): 판정 → 그대로면 원래대로(편집이 있을 때만), 같은 내용의 편집이 이미 있으면 그대로(빈 이력 칸을 만들지 않는다),
 * 아니면 이력 한 칸. 넣지 못했으면(그 사이 문서가 바뀜·이력이 받지 않음) 화면 전용 거절 stale — 엔진의 conflict 와 가른다. 상태 알림은 내지
 * 않는다: 거절 문구(refusalText)는 입력 칸이 보이고 한 번 낭독한다(같은 문구를 두 번 알리지 않게 — 수정 1). format 은 판정과 편집 값에 함께
 * 싣는다(줄 층의 서식 바꾸기도 이 길 — line-format-flow.ts)
 */
async function finishLine(
  ctx: FlowCtx, page: PageId, line: LineInfo, text: string, signal?: AbortSignal, format?: LineFormat, chosen?: LineFontChoice, fontSlots?: readonly string[],
): Promise<LineJudgement> {
  const expected = ctx.present();
  let font = chosen;
  let j = await ctx.judge(page, line, text, signal, format, font);
  if (font !== undefined && fontSlots !== undefined && uncoveredSlots(j, font, fontSlots) !== null) {
    font = { ...font, tag: "fallback" }; // 견준 적 없는 조각에 새 글자 — 가장 약한 갈래로(D19 앱 쪽 방어, 과제 11 수정 2 I2)
    j = await ctx.judge(page, line, text, signal, format, font);
  }
  if (!j.ok || ctx.disposed() || expected === undefined) return j;
  const now = lineEditsOn(expected, page).find((e) => e.line === line.line);
  if (j.unchanged && now === undefined) return j;
  if (ctx.present() !== expected) return STALE;
  const saved = j.text ?? text;
  const edit: LineEdit = { line: line.line, print: line.print, text: saved, verdict: j.verdict, ...formatPart(saved, format), ...fontPart(saved, font, j.verdict.added ?? 0) };
  if (j.unchanged) {
    // 편집을 빼는 길 — [원래대로]와 같은 되돌리기 연쇄(남는 편집을 다시 묶는다 — 수정 1 I1). 함께 뺀 편집이 있을 때만 알린다(이 줄의
    // 판정은 입력 칸이 보인다)
    const r = await dropAndRebundle(ctx, page, line.line, expected);
    if (!r.applied) return STALE;
    if (r.dropped > 0 && r.current) ctx.notify(revertedWith(r.dropped));
    return j;
  }
  if (now !== undefined && sameLineEdit(now, edit)) return j;
  ctx.store.dispatch({ type: "line-commit", page, edit, expected });
  return ctx.present() === expected ? STALE : j;
}

interface GlyphDeps {
  readonly engine: Pick<EngineClient, "lineGlyphs">;
  /** 다 만든 원본(문서가 바뀌면 reset 이 비운다) */
  readonly prepared: Set<string>;
  readonly generation: () => number;
  readonly disposed: () => boolean;
}

/**
 * 찍힌 글자 집합을 next === total 까지 되풀이해 만든다. next 가 줄어든 응답(워커가 다시 떴다)은 앞선 최댓값으로 알린다 — 진행률은
 * 되돌아가지 않는다. 끊기면 다음 요청을 보내지 않는다(엔진의 집합은 남는다 — 다음에 이어서 만든다)
 */
async function prepareGlyphs(deps: GlyphDeps, p: SourcePage | null, onProgress: (p: GlyphSetProgress) => void, signal?: AbortSignal): Promise<void> {
  if (deps.disposed()) throw new EngineError("cancelled", STOPPED);
  if (p === null || deps.prepared.has(p.source)) return;
  const gen = deps.generation();
  let best = 0;
  const stopped = () => signal?.aborted === true || deps.disposed();
  for (;;) {
    if (stopped()) throw new EngineError("cancelled", STOPPED);
    const r = await deps.engine.lineGlyphs(p.source);
    // 요청이 나간 사이 끊겼으면 그 답으로 알리지 않는다(화면이 닫힌 뒤 갱신되지 않게)
    if (stopped()) throw new EngineError("cancelled", STOPPED);
    best = Math.max(best, r.next);
    onProgress({ next: Math.min(best, r.total), total: r.total });
    if (r.next >= r.total) {
      if (gen === deps.generation()) deps.prepared.add(p.source);
      return;
    }
  }
}
