// 찾기 창 [찾은 곳 가리기 표시]의 흐름(5단계 B3 과제 16 — 계획 D21, GC7 표·GC29). 찾기 창의 FindMarkButton 이 부른다.
//  - start(loadUi): 상태가 열쇠를 잡고(loading-chunk — 단추는 곧바로 막힌다) 가리기 화면 덩어리를 받은 뒤(영역은 덩어리를 받아야 그려진다 — RedactSlot)
//    엔진의 찾기 요청(redactFind)을 돌린다(running — 진행률 바). 답은 상태에 두고(found) 곧바로 commit 을 보내 한 이력 칸으로 더한다.
//    덩어리 받기 실패도 같은 실패 문구다. loadUi 는 화면이 넘긴다(app 이 ui 덩어리 모듈을 가져오지 않게).
//  - 질의는 시작할 때 상태의 찾기 질의(찾기 창 일치 수와 같은 판)를 한 번 읽어 Run(메모리)에 쥐고 엔진에만 보낸다 — 상태·기록·문구에 싣지 않는다(GC29).
//    리듀서도 같은 때 그 지문을 열쇠에 고정한다(고침 1 I1).
//  - 옛 답 버리기(과제 14 에서 넘어옴): 도는 사이 질의 지문이 바뀌면 곧바로 끊고 stale(고침 1 I1·M7 — 되돌아와도 받지 않는다). 덩어리를 받은 뒤·답이
//    왔을 때·commit 직전에도 리듀서가 문서 상태(쪽 차례 포함)·지문·확인 창을 다시 본다.
//  - cancel(): 화면은 바로 idle, 엔진은 다음 걸음 사이에서 멈춘다. 찾기 창을 닫거나 문서를 바꿔도 끊는다.
//  - 끝·실패 문구는 질의가 바뀌거나 찾기 창을 닫으면 걷고, 끝 문구는 문서 상태가 바뀌어도(되돌리기·편집) 걷는다(고침 1 M5).
import type { DocState } from "../core/doc-state.ts";
import type { EngineClient } from "../engine/client.ts";
import type { AssetPayload } from "../engine/protocol.ts";
import type { AppStore } from "./app-store.ts";
import { findMarkBusy, queryFingerprint, type FindMarkState } from "./redact-find-state.ts";

export interface FindMarkFlowDeps {
  readonly store: AppStore;
  readonly engine: Pick<EngineClient, "redactFind">;
  /** 그 상태가 쓰는 그림·글꼴 짐(engine-payload.ts payloadForState). 만들지 못하면 던진다 → 실패 */
  readonly payload: (state: DocState) => AssetPayload;
}

export interface FindMarkFlow {
  /** [찾은 곳 가리기 표시]·[다시 시도] */
  start(loadUi: () => Promise<unknown>): void;
  /** [취소] */
  cancel(): void;
}

/** 돌고 있는 찾기 하나. query 는 시작 때 고정한 질의(메모리 — 상태에 두지 않는다) */
interface Run { readonly run: number; readonly sourceId: string; readonly query: string; readonly abort: AbortController }

/** 흐름 하나의 기억: 지금 돌고 있는 찾기(없으면 null) */
interface Ctx { readonly deps: FindMarkFlowDeps; current: Run | null }

type Progress = Parameters<Parameters<EngineClient["redactFind"]>[3]>[0];

/** 이 찾기의 답·진행을 아직 받아도 되는가(취소·다시 시작·문서 바뀜이 아니다) */
const live = (ctx: Ctx, r: Run): boolean => {
  const fm = ctx.deps.store.getState().findMark;
  return ctx.current === r && fm.run === r.run && findMarkBusy(fm);
};

function drop(ctx: Ctx): void {
  ctx.current?.abort.abort();
  ctx.current = null;
}

function cancel(ctx: Ctx): void {
  drop(ctx);
  ctx.deps.store.dispatch({ type: "redact-find-cancel" });
}

/** 덩어리 → 짐 → 엔진 찾기 → 답을 상태에 두고 곧바로 더하기 */
async function go(ctx: Ctx, r: Run, loadUi: () => Promise<unknown>): Promise<void> {
  const { store, payload, engine } = ctx.deps;
  const fail = () => live(ctx, r) && store.dispatch({ type: "redact-find-error", run: r.run });
  if (!(await loadUi().then(() => true, () => false))) return void fail();
  if (!live(ctx, r)) return;
  store.dispatch({ type: "redact-find-running", run: r.run }); // 그 사이 지문·문서가 달라졌으면 리듀서가 stale 로 끝낸다
  const fm = store.getState().findMark;
  if (fm.kind !== "running") return;
  let assets: AssetPayload;
  try {
    assets = payload(fm.key.expected);
  } catch {
    return void fail();
  }
  const onProgress = (progress: Progress) => live(ctx, r) && store.dispatch({ type: "redact-find-progress", run: r.run, progress });
  try {
    const result = await engine.redactFind(fm.key.expected, r.query, assets, onProgress, r.abort.signal);
    if (!live(ctx, r)) return;
    store.dispatch({ type: "redact-find-result", run: r.run, result });
    store.dispatch({ type: "redact-find-commit", run: r.run });
    ctx.current = null;
  } catch {
    fail();
  }
}

function start(ctx: Ctx, loadUi: () => Promise<unknown>): void {
  const { store } = ctx.deps;
  const before = store.getState().findMark;
  store.dispatch({ type: "redact-find-start" });
  const { findMark, doc, find } = store.getState();
  if (findMark === before || findMark.kind !== "loading-chunk" || doc === null) return;
  drop(ctx);
  const r: Run = { run: findMark.run, sourceId: doc.sourceId, query: find.query, abort: new AbortController() };
  ctx.current = r;
  void go(ctx, r, loadUi);
}

/** 끝·실패 문구를 걷을 때인가: 찾기 창이 닫힘·질의 바뀜, 끝 문구는 문서 상태 바뀜도 */
function outdated(fm: FindMarkState, s: ReturnType<FindMarkFlowDeps["store"]["getState"]>): boolean {
  if (fm.kind !== "done" && fm.kind !== "failed") return false;
  return !s.find.open || queryFingerprint(s.find.query) !== fm.fp || (fm.kind === "done" && s.doc?.history.present !== fm.present);
}

/** 상태가 바뀔 때: 찾기 창을 닫거나 문서를 바꾸면 끊고, 도는 사이 질의가 바뀌면 끊고 stale, 낡은 끝·실패 문구는 걷는다 */
function watch(ctx: Ctx): void {
  const { store } = ctx.deps;
  const s = store.getState();
  const r = ctx.current;
  if (r !== null && (!s.find.open || s.doc?.sourceId !== r.sourceId)) return cancel(ctx);
  if (r !== null && findMarkBusy(s.findMark) && queryFingerprint(s.find.query) !== s.findMark.key.fp) {
    drop(ctx);
    return store.dispatch({ type: "redact-find-stale", run: r.run });
  }
  if (outdated(s.findMark, s)) store.dispatch({ type: "redact-find-reset" });
}

export function createFindMarkFlow(deps: FindMarkFlowDeps): FindMarkFlow {
  const ctx: Ctx = { deps, current: null };
  const { store } = deps;
  store.subscribe(() => watch(ctx));
  return { start: (loadUi) => start(ctx, loadUi), cancel: () => cancel(ctx) };
}
