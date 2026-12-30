// 결과 파일 만들기(내려받기 — 과제 14, 추출 — 2단계 과제 13)의 공통 흐름과 그 실행을 다루는 손잡이(controller).
// 순서: 버튼 즉시 막기 → (원본 그대로 또는 engine.build) → 결과 안내가 있으면 확인 창 → 저장. 확인 창에서 그만두면 결과를 버린다.
// 도중에 문서가 바뀌거나 닫히거나 [취소]되면 늦게 온 결과를 버린다 — open-flow 처럼 시도(run)가 바뀐 것으로 알아본다.
// [취소]는 만드는 중이면 engine.cancelBuild() 로 엔진 일을 실제로 멈춘다(과제 13 — 그 build 는 cancelled 로 끝나고, 취소는 실패로
// 알리지 않는다). 문서를 닫거나 다른 문서를 열어도 같은 취소를 한다. 한 번에 하나만 만든다(export-busy.ts).
import type { DocState } from "../core/doc-state.ts";
import type { EngineClient } from "../engine/client.ts";
import { isEngineError } from "../engine/errors.ts";
import type { AssetPayload, BuildNotice, BuildOutput } from "../engine/protocol.ts";
import type { AppState, AppStore, EditAction, ExportJob, OpenDocument } from "./app-store.ts";
import { FORM_TEXT } from "./form-text.ts";
import { runFlush, type FlushDraft } from "./form-flush.ts";
import { exportFailureText, noticeLines, redactDownloadLines, SAVE_FAILED } from "./download-text.ts";
import { awaitingAnswer, exportBusy } from "./export-busy.ts";
import { browserSave, type SaveFile } from "./save-file.ts";

/** 무엇을 만들지: 화면이 든 원본 그대로(엔진을 부르지 않는다), 엔진에 넘길 상태, 또는 시작부터 실패 */
export type ExportSource = { kind: "original"; blob: Blob } | { kind: "build"; state: DocState } | { kind: "error"; error: unknown };

export interface ExportPlan {
  source: ExportSource;
  /** 저장 이름. identity = 결과가 원본 그대로(엔진이 원본 바이트를 줬거나 원본 Blob) */
  name(identity: boolean): string;
  /** 칸 굳히기를 골랐는가(내려받기만 — D15). 참이면 build 요청에 flattenForms 가 실린다 */
  flatten?: boolean;
  /** 저장까지 끝났을 때 보낼 동작(내려받기: 저장 지점). 없으면 그 일의 상태를 처음으로 */
  saved?: EditAction;
}

/** 열린 문서에서 만들 것을 정한다. null 이면 시작하지 않는다(막힘) */
export type ExportPlanner = (state: AppState, doc: OpenDocument) => ExportPlan | null;

export interface ExportRunDeps {
  store: AppStore;
  engine: Pick<EngineClient, "build">;
  /** 파일 저장(기본: 임시 링크의 download). 시험에서는 기록하는 함수로 바꾼다 */
  save?: SaveFile;
  /** 결과 안내를 보이고 답을 받는다(true = 저장). 없으면 안내를 건너뛰지 않고 결과를 버린다 */
  confirm?: (notices: readonly BuildNotice[]) => Promise<boolean>;
  /** 이 실행이 아직 유효한가(controller 의 [취소]·새 실행). 없으면 늘 참 */
  isCurrent?: () => boolean;
  /**
   * 만들 상태가 쓰는 그림·글꼴 짐(3단계 과제 10 — engine-payload.ts payloadForState). 짐을 만들지 못하면 던진다(MissingAssetError →
   * 실패 문구). 없으면 짐 없이(2단계와 같은 요청)
   */
  payload?: (state: DocState) => AssetPayload;
  /**
   * 만들 상태를 끝날 때까지 붙잡는다(과제 10 수정 1회차 — build-holds.ts): 그 상태의 그림을 놓지 않는다. 풀기는 저장 지점을 옮긴 뒤.
   * 없으면 붙잡지 않는다
   */
  hold?: (state: DocState) => () => void;
  /** 양식 창고 걸이(과제 14): 시작 때 입력 중인 글을 비우는 flushDraft. 약속이면 풀리기 전에는 계획·build 를 시작하지 않고, false 면 build 없이 실패한다(N2) */
  flushDraft?: FlushDraft;
}

/** build 요청 하나: 짐이 있으면 세 번째 인자로 싣는다(짐을 만들지 못하면 엔진을 부르지 않고 던진다) */
export function buildWith(engine: Pick<EngineClient, "build">, state: DocState, payload: ((state: DocState) => AssetPayload) | undefined, flatten = false): Promise<BuildOutput> {
  const opts = flatten ? { flattenForms: true } : undefined;
  if (payload === undefined) return opts === undefined ? engine.build(state) : engine.build(state, opts);
  try {
    return engine.build(state, opts, payload(state));
  } catch (e) {
    return Promise.reject(e);
  }
}

const declineAll = () => Promise.resolve(false);

interface Built {
  blob: Blob;
  identity: boolean;
  out: BuildOutput | null;
}

// transfer 로 받은 버퍼를 그대로 Blob 에 넣는다(중간 사본 없음). 버퍼는 이 함수가 끝나면 놓으므로, 확인 창을 기다리는
// 동안에는 Blob 한 벌만 남는다(Blob 생성자가 바이트를 옮겨 담는 순간에만 둘이 겹친다).
async function produce(engine: ExportRunDeps["engine"], source: ExportSource, payload: ExportRunDeps["payload"], flatten: boolean): Promise<Built> {
  if (source.kind === "error") throw source.error;
  if (source.kind === "original") return { blob: source.blob, identity: true, out: null };
  const out = await buildWith(engine, source.state, payload, flatten);
  return { blob: new Blob([out.bytes], { type: "application/pdf" }), identity: out.identity, out };
}

/** 만들기가 쓰던 원본(실패 문구가 다시 읽지 못한 원본의 이름을 찾는다) */
const sourcesOf = (source: ExportSource) => (source.kind === "build" ? source.state.sources : {});

/**
 * 결과 안내가 있으면 안내 줄을 상태에 두고 답을 기다린다. 저장해도 되면 참. 엔진 알림 줄 뒤에 가리기의 앱 쪽 줄(적용하지 않은 영역·달라진 셈 —
 * redactDownloadLines)을 잇는다 — 엔진 알림이 없어도(원본 그대로) 그 줄이 있으면 확인을 받는다(5단계 B1 과제 9, 개정 1 I9)
 */
async function confirmNotices(deps: ExportRunDeps, job: ExportJob, built: Built, source: ExportSource, live: () => boolean): Promise<boolean> {
  const out = built.out;
  if (out === null || source.kind !== "build") return true;
  const extra = redactDownloadLines(source.state, out.detail, deps.store.getState().redactUi);
  if (out.notices.length === 0 && extra.length === 0) return true;
  const sources = source.state.sources;
  const lines = [...noticeLines(out.notices, out.detail, (id) => sources[id]?.name ?? "", job), ...extra];
  deps.store.dispatch({ type: "download-notices", job, notices: out.notices, detail: out.detail, lines });
  const ok = await (deps.confirm ?? declineAll)(out.notices);
  if (!live()) return false;
  if (!ok) deps.store.dispatch({ type: "download-finished", job });
  return ok;
}

/** 결과 파일 하나를 만들어 저장한다. 문서가 없거나 다른 결과 파일을 만드는 중이거나 plan 이 막으면 아무것도 하지 않는다 */
export async function runExport(deps: ExportRunDeps, job: ExportJob, planner: ExportPlanner): Promise<void> {
  const { store, isCurrent = () => true } = deps;
  const first = store.getState();
  if (first.doc === null || exportBusy(first) !== null) return; // 문서 없음, 또는 이미 만드는 중(연타·Ctrl+S 연타)
  if (planner(first, first.doc) === null) return; // 막힘(끼워 넣는 중 등) — started 로 내려받기 자신이 busy 가 되면 그 막기가 풀리므로 시작 전에 본다
  const sourceId = first.doc.sourceId;
  store.dispatch({ type: "download-started", job }); // 버튼 즉시 막기 — 대체 글꼴을 기다리는 동안도 기존 진행 표시가 보인다
  const live = () => isCurrent() && store.getState().doc?.sourceId === sourceId && store.getState()[job].busy;
  // 입력 중인 글 칸을 먼저 확정한다 — 아래 상태·계획이 그 뒤의 상태를 본다(과제 14, M14). 글꼴을 기다리는 칸이 있으면 그 약속이 풀린 뒤에
  const flushed = runFlush(deps.flushDraft);
  const sent = typeof flushed === "boolean" ? flushed : await flushed;
  if (!live()) return; // 그 사이 [취소]·문서 바뀜
  if (!sent) return store.dispatch({ type: "download-failed", job, error: FORM_TEXT.draftNotSent });
  const state = store.getState();
  const doc = state.doc!;
  const plan = planner(state, doc);
  if (plan === null) return store.dispatch({ type: "download-finished", job });
  const release = plan.source.kind === "build" ? deps.hold?.(plan.source.state) : undefined;
  try {
    await runPlan(deps, job, plan, doc.sourceId);
  } finally {
    release?.();
  }
}

/** 시작한 만들기 하나: 만들고 → 안내 → 저장 → 저장 지점(plan.saved). 실패·취소·문서 바뀜은 여기서 끝난다 */
async function runPlan(deps: ExportRunDeps, job: ExportJob, plan: ExportPlan, sourceId: string): Promise<void> {
  const { store, engine, save = browserSave, isCurrent = () => true } = deps;
  // 문서가 그대로이고 [취소]되지 않았다. 문서를 놓거나 새로 열면 그 일의 상태가 처음으로 돌아가 busy 가 꺼진다
  const live = () => isCurrent() && store.getState().doc?.sourceId === sourceId && store.getState()[job].busy;
  const fail = (e: unknown) => {
    if (!live()) return;
    // 취소로 끝난 build 는 실패가 아니다(과제 13 규칙 4) — 버튼만 처음 상태로
    if (isEngineError(e) && e.code === "cancelled") store.dispatch({ type: "download-finished", job });
    else store.dispatch({ type: "download-failed", job, error: exportFailureText(job, e, sourcesOf(plan.source), store.getState().doc?.history.present.order, store.getState().doc?.history.present) });
  };

  let built: Built;
  try {
    built = await produce(engine, plan.source, deps.payload, plan.flatten === true);
  } catch (e) {
    return fail(e);
  }
  if (!live() || !(await confirmNotices(deps, job, built, plan.source, live))) return;
  const name = plan.name(built.identity);
  try {
    save(built.blob, name);
  } catch {
    return fail(SAVE_FAILED);
  }
  store.dispatch(plan.saved ?? { type: "download-finished", job });
  store.dispatch({ type: "file-saved", name }); // 완료 낭독(과제 15 검토 B-2)
}

/** 결과 파일 만들기 하나(내려받기·추출)의 손잡이 */
export interface ExportController {
  /** 버튼·단축키·[다시 시도] */
  start(): void;
  /** 진행 문구 옆 [취소], 결과 안내 창의 [취소]·Esc: 만드는 중이면 엔진 일을 멈추고, 결과를 버리고 버튼을 푼다 */
  cancel(): void;
  /** 결과 안내 창의 답 */
  answer(ok: boolean): void;
  /** 결과 안내 창의 답을 기다리는 실행이 있는가(시험에서 답이 풀렸는지 본다) */
  waiting(): boolean;
  dismissError(): void;
}

export interface ExportControllerDeps {
  store: AppStore;
  engine: Pick<EngineClient, "build" | "cancelBuild">;
  save?: SaveFile;
  /** ExportRunDeps.payload 와 같다 */
  payload?: (state: DocState) => AssetPayload;
  /** ExportRunDeps.hold 와 같다 */
  hold?: (state: DocState) => () => void;
  /**
   * 양식 창고 걸이(5단계 C 과제 14): flatten = 내려받기에서 칸 굳히기를 골랐는가(내려받기만 읽는다 — 추출은 쓰지 않는다, D15),
   * flushDraft = 시작 때 입력 중인 글 칸을 확정한다(M14). 없으면 둘 다 없는 것과 같다
   */
  forms?: { flatten(): boolean; flushDraft: FlushDraft };
}

export function createExportController(deps: ExportControllerDeps, job: ExportJob, planner: ExportPlanner): ExportController {
  const { store, engine } = deps;
  let current: { sourceId: string } | null = null;
  let pendingAnswer: ((ok: boolean) => void) | null = null;
  const settle = (ok: boolean) => {
    const answer = pendingAnswer;
    pendingAnswer = null;
    answer?.(ok);
  };
  /** 엔진이 이 일의 결과를 만드는 중인가(안내 창을 기다리는 중이 아니고) */
  const building = () => store.getState()[job].busy && !awaitingAnswer(store.getState()[job]);
  store.subscribe(() => {
    const state = store.getState();
    // 결과 안내 창을 기다리는 동안 창이 사라지면(문서를 놓거나 바꿈 — 그 일의 상태가 처음으로) 답을 취소로 푼다.
    // 풀지 않으면 그 실행과 만든 Blob 이 다음 start 까지 붙잡힌다
    if (pendingAnswer !== null && !awaitingAnswer(state[job])) settle(false);
    // 만드는 동안 문서를 닫거나 다른 문서를 열면 엔진 일을 멈춘다(과제 13 규칙 11)
    if (current !== null && state.doc?.sourceId !== current.sourceId) {
      current = null;
      engine.cancelBuild();
    }
  });
  return {
    start() {
      const state = store.getState();
      if (state.doc === null || exportBusy(state) !== null) return;
      settle(false); // 혹시 남은 답(이전 실행)은 취소로
      const run = { sourceId: state.doc.sourceId };
      current = run;
      const confirm = () => new Promise<boolean>((resolve) => void (pendingAnswer = resolve));
      const finished = () => void (current === run && (current = null));
      void runExport({ ...deps, flushDraft: deps.forms?.flushDraft, confirm, isCurrent: () => current === run }, job, planner).finally(finished);
    },
    cancel() {
      const wasBuilding = current !== null && building();
      current = null;
      settle(false);
      store.dispatch({ type: "download-finished", job });
      if (wasBuilding) engine.cancelBuild();
    },
    answer: settle,
    waiting: () => pendingAnswer !== null,
    dismissError: () => store.dispatch({ type: "download-error-dismissed", job }),
  };
}
