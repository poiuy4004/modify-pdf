// 나누기(과제 15, 스펙 4.5): 시작할 때의 상태를 구간마다 engine.build(subsetState(...)) 로 차례로(한 번에 하나) 만들어 ZIP 하나로
// 묶어 저장한다. 메모리: 엔진이 준 ArrayBuffer 는 곧바로 Blob 으로 옮기고(브라우저가 디스크로 내릴 수 있다) CRC 는 그 버퍼를
// 넘겨받은 쪽(워커)이 센다 — 내용을 한 번 더 이어 붙이지 않고 [머리, Blob, 머리, Blob, …, 중앙 목록] 으로 마지막 Blob 하나를 만든다.
// 진행은 파일 하나가 끝날 때마다 올린다. [취소]·닫기·문서가 바뀜 → 엔진 일을 멈추고(cancelBuild) 만든 것을 버린다(일부 저장 없음).
// 열린 문서·이력·저장 지점·선택은 건드리지 않는다. 한 번에 하나만 만든다(export-busy.ts).
import { subsetState } from "../core/page-ops.ts";
import { splitEntryName, splitZipName } from "../core/download-name.ts";
import { splitRanges, splitBlocked, type SplitMode } from "../core/split-plan.ts";
import { createZipWriter, crc32, ZipLimitError, type ZipWriter } from "../core/zip-store.ts";
import type { DocState } from "../core/doc-state.ts";
import type { EngineClient } from "../engine/client.ts";
import type { AssetPayload } from "../engine/protocol.ts";
import { isEngineError } from "../engine/errors.ts";
import type { AppStore, SplitChoice } from "./app-store.ts";
import { splitBlock } from "./export-busy.ts";
import { exportFailureText, redactDownloadLines } from "./download-text.ts";
import { buildWith } from "./export-run.ts";
import { runFlush, type FlushDraft } from "./form-flush.ts";
import { FORM_TEXT } from "./form-text.ts";
import { browserSave, type SaveFile } from "./save-file.ts";
import { mergeNotices, splitFailureText, splitNoticeLines, splitSaveFailureText, SPLIT_TOO_LARGE_TEXT, type PieceNotices } from "./split-text.ts";

export { mergeNotices, SPLIT_TOO_LARGE_TEXT } from "./split-text.ts";

export interface Splitter {
  open(): void;
  /** 고른 방식·입력을 나누기 상태에 둔다(대화상자가 다시 그려져도 남게 — 과제 15 검토 B-1) */
  choose(choice: SplitChoice): void;
  close(): void;
  start(mode: SplitMode): void;
  cancel(): void;
  answer(save: boolean): void;
}

export interface SplitterDeps {
  store: AppStore;
  engine: Pick<EngineClient, "build" | "cancelBuild">;
  save?: SaveFile;
  /** 결과 PDF 의 CRC-32. 버퍼의 소유를 넘긴다(워커로 transfer — crc-client.ts). 없으면 이 스레드에서 센다(시험) */
  crc?: (bytes: ArrayBuffer) => Promise<number>;
  /** ZIP 쓰개(시험에서 한도를 흉내 낼 때 바꾼다) */
  writer?: () => ZipWriter;
  /** 조각 상태가 쓰는 그림·글꼴 짐(3단계 과제 10 — 조각마다 그 조각 쪽의 것만). 없으면 짐 없이 */
  payload?: (state: DocState) => AssetPayload;
  /**
   * 시작할 때의 상태를 나누기가 끝날 때까지 붙잡는다(과제 10 수정 1회차, 검토 Minor 3 — build-holds.ts). 조각마다 늦게 짐을 만들어도
   * 도중의 이력 변화로 뒤 조각의 그림이 놓이지 않는다. 없으면 붙잡지 않는다
   */
  hold?: (state: DocState) => () => void;
  /** 양식 창고 걸이(5단계 C 과제 14): 시작 때 입력 중인 글 칸을 확정한다(M14) */
  forms?: { flushDraft: FlushDraft };
}

/** ZIP 쓰개의 머리·중앙 목록은 new Uint8Array(n) 로 만든 일반 ArrayBuffer 다(공유 버퍼가 아니다) — Blob 조각으로 넘긴다 */
const part = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => bytes as Uint8Array<ArrayBuffer>;

const localCrc = async (bytes: ArrayBuffer) => crc32(new Uint8Array(bytes));

/** 실행 하나. 이 객체가 current 가 아니게 되면(취소·닫기·문서가 바뀜) 늦게 온 결과를 버린다 */
interface Run {
  readonly sourceId: string;
  /** 엔진이 이 실행의 파일을 만드는 중(cancelBuild 를 부를지) */
  building: boolean;
}

interface Ctx {
  readonly deps: SplitterDeps;
  current: Run | null;
  pendingAnswer: ((ok: boolean) => void) | null;
}

function settle(ctx: Ctx, ok: boolean): void {
  const answer = ctx.pendingAnswer;
  ctx.pendingAnswer = null;
  answer?.(ok);
}

/** 지금 실행을 멈춘다: 답을 취소로 풀고, 엔진이 만드는 중이면 멈춘다 */
function stop(ctx: Ctx): void {
  const run = ctx.current;
  ctx.current = null;
  settle(ctx, false);
  if (run?.building) ctx.deps.engine.cancelBuild();
}

type Piece = { ok: true; parts: BlobPart[]; notices: PieceNotices } | { ok: false; error: string | null };

/** 구간 하나를 만들어 ZIP 조각(머리·내용)으로. 실패면 보일 문구(취소면 null) */
async function makePiece(ctx: Ctx, run: Run, writer: ZipWriter, subset: DocState, name: string, index: number): Promise<Piece> {
  const { engine, crc = localCrc, payload } = ctx.deps;
  try {
    run.building = true;
    const out = await buildWith(engine, subset, payload).finally(() => void (run.building = false));
    const blob = new Blob([out.bytes], { type: "application/pdf" }); // 곧바로 Blob 으로 — 버퍼는 CRC 쪽에 넘긴다
    const head = writer.add(name, { byteLength: blob.size, crc: await crc(out.bytes) });
    return { ok: true, parts: [part(head), blob], notices: { notices: out.notices, detail: out.detail } };
  } catch (e) {
    if (isEngineError(e) && e.code === "cancelled") return { ok: false, error: null };
    if (e instanceof ZipLimitError && e.reason === "too-large") return { ok: false, error: SPLIT_TOO_LARGE_TEXT };
    return { ok: false, error: splitFailureText(index, e, subset.sources, ctx.deps.store.getState().doc?.history.present.order, ctx.deps.store.getState().doc?.history.present) };
  }
}

/**
 * 문서 위에 다른 창(바꿔 열기 경고·큰 파일 질문)이 떠 있는 동안은 기다린다(과제 15 검토 B-1) — 나누기 창이 가려진 채 저장되지 않게.
 * 경고에서 [취소]하면 문서 화면으로 돌아와 이어지고, [계속]하면 문서가 바뀌어 실행이 끝난다. 실행이 끝나면(live 거짓) 바로 푼다
 */
function whenUncovered(store: AppStore, live: () => boolean): Promise<void> {
  const ready = () => !live() || store.getState().phase.kind === "ready";
  if (ready()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const off = store.subscribe(() => {
      if (!ready()) return;
      off();
      resolve();
    });
  });
}

/** 모은 안내가 있으면 답을 기다린다. 저장해도 되면 참 */
async function confirm(ctx: Ctx, lines: readonly string[]): Promise<boolean> {
  if (lines.length === 0) return true;
  ctx.deps.store.dispatch({ type: "split-notices", lines });
  return new Promise<boolean>((resolve) => void (ctx.pendingAnswer = resolve));
}

async function run(ctx: Ctx, run: Run, present: DocState, name: string, mode: SplitMode): Promise<void> {
  const { store, save = browserSave, writer: makeWriter = createZipWriter } = ctx.deps;
  const live = () => ctx.current === run && store.getState().doc?.sourceId === run.sourceId;
  const ranges = splitRanges(present.order.length, mode);
  const total = ranges.length;
  store.dispatch({ type: "split-progress", done: 0, total });
  const writer = makeWriter();
  const parts: BlobPart[] = [];
  const results: PieceNotices[] = [];
  for (const [i, r] of ranges.entries()) {
    const subset = subsetState(present, present.order.slice(r.from, r.to + 1));
    const piece = await makePiece(ctx, run, writer, subset, splitEntryName(name, i + 1, total), i + 1);
    if (!live()) return;
    if (!piece.ok) {
      ctx.current = null;
      store.dispatch(piece.error === null ? { type: "split-reset" } : { type: "split-failed", error: piece.error });
      return;
    }
    parts.push(...piece.parts);
    results.push(piece.notices);
    store.dispatch({ type: "split-progress", done: i + 1, total });
  }
  const zip = new Blob([...parts, part(writer.finish())], { type: "application/zip" });
  parts.length = 0;
  await whenUncovered(store, live);
  // 가리기의 앱 쪽 줄(적용하지 않은 영역·달라진 셈 — 5단계 B1 과제 9): 나누기는 문서 전체의 쪽을 담으므로 시작한 상태에서 센다
  const redactLines = redactDownloadLines(present, mergeNotices(results).detail, store.getState().redactUi);
  const ok = live() && (await confirm(ctx, [...splitNoticeLines(results, (id) => present.sources[id]?.name ?? ""), ...redactLines]));
  if (!live()) return;
  ctx.current = null;
  if (!ok) return store.dispatch({ type: "split-reset" });
  const zipName = splitZipName(name);
  try {
    save(zip, zipName);
  } catch {
    return store.dispatch({ type: "split-failed", error: splitSaveFailureText() });
  }
  store.dispatch({ type: "split-close" });
  store.dispatch({ type: "file-saved", name: zipName }); // 완료 낭독(과제 15 검토 B-2)
}

/** 입력 중인 칸 값을 확정한 뒤의 상태로 나누기를 시작한다 */
function begin(ctx: Ctx, current: Run, mode: SplitMode): void {
  const { store } = ctx.deps;
  const doc = store.getState().doc!;
  const present = doc.history.present;
  const release = ctx.deps.hold?.(present);
  void run(ctx, current, present, doc.name, mode)
    .catch((e: unknown) => {
      // 예기치 못한 오류(subsetState 의 거절 등): 멈추고 알린다
      if (ctx.current !== current) return;
      ctx.current = null;
      store.dispatch({ type: "split-failed", error: exportFailureText("split", e) });
    })
    .finally(() => release?.());
}

export function createSplitter(deps: SplitterDeps): Splitter {
  const ctx: Ctx = { deps, current: null, pendingAnswer: null };
  const { store } = deps;
  // 만드는 동안(답을 기다리는 동안 포함) 문서를 닫거나 다른 문서를 열면 멈춘다. 나누기 상태는 리듀서가 처음 값으로 돌린다
  store.subscribe(() => {
    if (ctx.current !== null && store.getState().doc?.sourceId !== ctx.current.sourceId) stop(ctx);
  });
  return {
    open() {
      if (splitBlock(store.getState()) === null) store.dispatch({ type: "split-open" });
    },
    choose: (choice) => store.dispatch({ type: "split-choice", choice }),
    close() {
      stop(ctx);
      store.dispatch({ type: "split-close" });
    },
    start(mode) {
      const state = store.getState();
      const doc = state.doc;
      if (doc === null || ctx.current !== null || splitBlock(state) !== null) return;
      if (splitBlocked(doc.history.present.order.length, mode) !== null) return;
      const current: Run = { sourceId: doc.sourceId, building: false };
      ctx.current = current;
      store.dispatch({ type: "split-progress", done: 0, total: splitRanges(doc.history.present.order.length, mode).length }); // 글꼴을 기다리는 동안도 만드는 중(다른 결과 파일이 끼어들지 않게)
      const flushed = runFlush(deps.forms?.flushDraft); // 입력 중인 칸 값을 먼저 확정한다(M14). 글꼴을 기다리는 칸이 있으면 그 약속이 풀린 뒤에 시작한다(N2)
      const after = (sent: boolean) => {
        if (ctx.current !== current) return; // 그 사이 [취소]·문서 바뀜
        if (sent) return begin(ctx, current, mode);
        ctx.current = null;
        store.dispatch({ type: "split-failed", error: FORM_TEXT.draftNotSent });
      };
      if (typeof flushed === "boolean") after(flushed);
      else void flushed.then(after);
    },
    cancel() {
      stop(ctx);
      store.dispatch({ type: "split-reset" });
    },
    answer: (ok) => settle(ctx, ok),
  };
}
