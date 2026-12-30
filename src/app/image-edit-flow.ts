// 기존 그림 편집의 흐름(5단계 A 과제 5 — 계획 D10·D22, 개정 1 D10′·D22′). 화면(과제 6·7)이 부른다.
//  - 적용은 두 걸음이다: ① 엔진 판정(image-judge) → ② 받아들여졌을 때만 이력 한 칸(image-commit). 거절이면 상태를 바꾸지 않고 문구를 돌려준다.
//    판정을 기다리는 사이 상태가 바뀌었으면 넣지 않는다(stale). 엔진 오류는 던지지 않고 실패 문구로 돌려준다(화면이 그 자리에 보인다).
//  - 거절·stale·실패·알림 문구는 결과로만 돌려준다 — 알리는 길(낭독·보이는 알림)은 화면이 정한다(과제 7 수정 1: 아무도 읽지 않던 image-status 를 뺐다).
//  - 갈기(D22′): 변환 → 판정(크기만 — 바이트는 흐름이 쥔다) → 받으면 같은 동기 차례에 자산 창고 put + image-commit(asset-release.ts 의 불변식).
//    받지 못하면(거절·stale·취소) 풀어 둔 그림을 닫는다. 단계 콜백은 끝난 단계 수(0 시작 → 변환 끝 1 → 확인 끝 2).
//  - 문서가 바뀌면(다른 문서를 엶 — 바탕 원본 번호가 다르다) 늦게 끝난 판정·변환은 넣지도 알리지도 않는다: quiet 가 달린 실패(GONE)로 끝내고
//    화면은 그 결과를 알리지 않는다(줄 흐름의 disposed·GONE 과 같은 꼴 — 5단계 A 최종 검토 앱 M1).
import type { Matrix, Rotation } from "../core/coords.ts";
import type { DocState, PageId, SourcePage } from "../core/doc-state.ts";
import type { ImageDrawInfo } from "../core/image-draw-info.ts";
import { imageEditOf, normalizeImageEdit, type ImageEdit } from "../core/image-edits.ts";
import { IDENTITY_M, mulM } from "../core/image-matrix.ts";
import { lineEditablePage } from "../core/line-edits.ts";
import type { AssetId } from "../core/objects.ts";
import type { EngineClient } from "../engine/client.ts";
import type { ImageJudgeResult } from "../engine/protocol.ts";
import type { AppStore } from "./app-store.ts";
import type { AssetStore } from "./asset-store.ts";
import { ImageOpenError, type ConvertedImage, type ImageConverter } from "./image-client.ts";
import type { ImageDrawStore } from "./image-draw-store.ts";
import { imageJudgeBody } from "./image-edit-inputs.ts";
import { IMAGE_BLOCK_TEXT, IMAGE_LIST_BLOCK_TEXT, IMAGE_REFUSAL_TEXT, IMAGE_TEXT, imageRefusalText, SHARED_KEPT_TEXT } from "./image-edit-text.ts";
import { redactInputsOf } from "./redact-inputs.ts";
import { docPageGeometry } from "./object-edit.ts";

/** 결과. quiet: 문서가 바뀌어 조용히 끝냈다 — 화면은 text 를 알리지 않는다(앱 M1) */
export type ImageFlowResult = { readonly ok: true; readonly notice?: string } | { readonly ok: false; readonly text: string; readonly quiet?: true };

/** 화면이 알릴 실패 문구: 받음이거나 문서가 바뀌어 조용히 끝낸 결과(quiet)면 null */
export const failureToTell = (r: ImageFlowResult): string | null => (r.ok || r.quiet === true ? null : r.text);
/** 알릴 실패 문구가 있으면 say 로 알린다(failureToTell) */
export function tellFailure(r: ImageFlowResult, say: (text: string) => void): void {
  const text = failureToTell(r);
  if (text !== null) say(text);
}

/** 문서가 바뀌어 끝낸 결과(알리지 않는다) */
const GONE: ImageFlowResult & { ok: false } = Object.freeze({ ok: false, text: IMAGE_TEXT.cancelled, quiet: true });

/** 갈기의 끝난 단계 수: 0 = 시작, 1 = 그림 변환 끝, 2 = 확인 끝(곧 닫힌다) */
export type ImageReplaceStep = 0 | 1 | 2;

export interface ImageEditFlow {
  /** 쪽 공간이 아닌 사용자 공간 변환 delta 를 지금 편집에 곱해(mulM(old.delta ?? I, delta)) 판정 → 이력. 곱한 결과가 항등이고 갈기도 없으면 편집을 없앤다 */
  change(page: PageId, draw: number, delta: Matrix): Promise<ImageFlowResult>;
  /** 지우기 판정 → 이력. 같은 그림이 다른 곳에도 그려져 있으면 notice(SHARED_KEPT_TEXT) */
  remove(page: PageId, draw: number): Promise<ImageFlowResult>;
  /**
   * 그 그리기의 편집을 없앤다(판정 없음 — 패치가 줄어들 뿐이다). 5단계 B1(D28): 가린 그림이면(목록이 redacted) 없애지 않고 그 까닭 — 되돌리면 가리기 밖으로
   * 되살아날 수 있다. 적용 영역이 있는 쪽의 목록이 아직 없으면 판단할 수 없어 되돌리지 않는다(listNotReady)
   */
  revert(page: PageId, draw: number): ImageFlowResult;
  /** 갈아 끼우기: 변환(흰 바탕을 지우지 않는다) → 판정 → 같은 차례에 자산 put + 이력. 취소면 이력 그대로 */
  replace(page: PageId, draw: number, file: Blob, onStep: (done: ImageReplaceStep) => void, signal: AbortSignal): Promise<ImageFlowResult>;
}

export interface ImageFlowDeps {
  readonly store: AppStore;
  readonly engine: Pick<EngineClient, "imageJudge">;
  readonly draws: Pick<ImageDrawStore, "load" | "get">;
  readonly assets: Pick<AssetStore, "put" | "discard">;
  readonly converter: () => ImageConverter;
  /** 새 자산 번호(object-ids.ts — 세션 안에서 다시 쓰지 않는다) */
  readonly assetId: () => AssetId;
}

/** 판정할 대상: 요청 때의 상태(expected)·원본 쪽·그 그리기의 목록 정보·지금 편집 */
interface Target {
  readonly page: PageId;
  readonly expected: DocState;
  readonly p: SourcePage;
  readonly info: ImageDrawInfo;
  readonly old: ImageEdit | undefined;
  /** 요청 때 문서의 바탕 원본 번호 — 기다린 뒤 다르면 다른 문서가 열린 것(GONE) */
  readonly sourceId: string;
  /** 그 쪽의 보이는 회전(원본 /Rotate + 상태 회전) — 갈기의 맞춤 회전(fitRotation)으로 편집에 고정한다(최종 검토 I1) */
  readonly rotation: Rotation;
}

interface Ctx extends ImageFlowDeps {
  readonly notify: (text: string) => ImageFlowResult & { ok: false };
}

const isAbort = (e: unknown): boolean => e instanceof DOMException && e.name === "AbortError";
/** 지금 열린 문서가 sourceId 의 문서가 아닌가(닫혔거나 다른 문서를 열었다) */
const docChanged = (ctx: Ctx, sourceId: string | undefined): boolean => ctx.store.getState().doc?.sourceId !== sourceId;

/** 지금 상태에서 그 그리기를 찾는다(목록을 읽어서). 찾지 못하면 실패 결과 */
async function targetOf(ctx: Ctx, page: PageId, draw: number): Promise<Target | ImageFlowResult & { ok: false }> {
  const app = ctx.store.getState();
  const sourceId = app.doc?.sourceId;
  const expected = app.doc?.history.present;
  const p = lineEditablePage(expected, page);
  const rotation = docPageGeometry(app, page)?.rotation;
  if (sourceId === undefined || expected === undefined || p === null || rotation === undefined) return ctx.notify(IMAGE_REFUSAL_TEXT.print);
  let list;
  try {
    list = await ctx.draws.load(page);
  } catch {
    return docChanged(ctx, sourceId) ? GONE : ctx.notify(IMAGE_TEXT.listFailed);
  }
  if (docChanged(ctx, sourceId)) return GONE;
  if (list.block !== undefined) return ctx.notify(IMAGE_LIST_BLOCK_TEXT[list.block]);
  const info = list.draws.find((d) => d.draw === draw);
  if (info === undefined) return ctx.notify(IMAGE_REFUSAL_TEXT.print);
  // 5단계 B1(D28): 가린 그림은 판정에 보내지 않는다(엔진의 쓰기 길은 가리기를 모른다 — 목록만 안다)
  if (info.abilities.why === "redacted") return ctx.notify(IMAGE_BLOCK_TEXT.redacted);
  return { page, expected, p, info, old: imageEditOf(expected, page, draw), sourceId, rotation };
}

const isTarget = (t: Target | ImageFlowResult): t is Target => !("ok" in t);

/**
 * 판정 → 받으면 (accept 를 부른 뒤 같은 차례에) image-commit. 이력이 받았으면 결과, 아니면 stale. 판정을 받지 못한 모든 길은 accept 를 부르지 않는다.
 * 받았는데 이력이 받지 않으면 rollback 을 부른다(accept 로 둔 것을 거두게)
 */
async function judgeAndCommit(ctx: Ctx, t: Target, edit: ImageEdit, hooks: { signal?: AbortSignal; accept?: () => void; rollback?: () => void } = {}): Promise<ImageFlowResult> {
  let r: ImageJudgeResult;
  try {
    r = await ctx.engine.imageJudge(imageJudgeBody(t.expected, t.page, t.p, edit), hooks.signal);
  } catch {
    if (docChanged(ctx, t.sourceId)) return GONE;
    return hooks.signal?.aborted === true ? { ok: false, text: IMAGE_TEXT.cancelled } : ctx.notify(IMAGE_TEXT.failed);
  }
  if (docChanged(ctx, t.sourceId)) return GONE;
  if (hooks.signal?.aborted === true) return { ok: false, text: IMAGE_TEXT.cancelled };
  if (!r.ok) return ctx.notify(imageRefusalText(r.why));
  if (ctx.store.getState().doc?.history.present !== t.expected) return ctx.notify(IMAGE_TEXT.stale);
  hooks.accept?.();
  ctx.store.dispatch({ type: "image-commit", page: t.page, edit, expected: t.expected });
  if (ctx.store.getState().doc?.history.present === t.expected) {
    hooks.rollback?.();
    return ctx.notify(IMAGE_TEXT.stale);
  }
  const gone = edit.removed === true || edit.replacement !== undefined;
  if (!(r.sharedElsewhere && gone)) return { ok: true };
  return { ok: true, notice: SHARED_KEPT_TEXT };
}

/** 편집을 없앤다(expected 가 지금 상태일 때만 — 리듀서가 본다). 가린 그림이면 없애지 않는다(D28 — ImageEditFlow.revert) */
function revertAt(ctx: Ctx, page: PageId, draw: number): ImageFlowResult {
  const expected = ctx.store.getState().doc?.history.present;
  if (expected === undefined) return { ok: true };
  const entry = ctx.draws.get(page);
  if (entry.state === "ready" && entry.list.draws.some((d) => d.draw === draw && d.abilities.why === "redacted")) return ctx.notify(IMAGE_BLOCK_TEXT.redacted);
  if (entry.state !== "ready" && redactInputsOf(expected, page) !== undefined) return ctx.notify(IMAGE_TEXT.listNotReady);
  ctx.store.dispatch({ type: "image-revert", page, draw, expected });
  return { ok: true };
}

async function changeAt(ctx: Ctx, page: PageId, draw: number, delta: Matrix): Promise<ImageFlowResult> {
  const t = await targetOf(ctx, page, draw);
  if (!isTarget(t)) return t;
  if (t.old?.removed === true) return ctx.notify(IMAGE_REFUSAL_TEXT.transform);
  const next = mulM(t.old?.delta ?? IDENTITY_M, delta);
  const replacement = t.old?.replacement;
  const edit = normalizeImageEdit({ draw, print: t.info.print, delta: next, ...(replacement !== undefined ? { replacement } : {}) });
  if (edit !== null) return judgeAndCommit(ctx, t, edit);
  return t.old !== undefined ? revertAt(ctx, page, draw) : { ok: true };
}

async function removeAt(ctx: Ctx, page: PageId, draw: number): Promise<ImageFlowResult> {
  const t = await targetOf(ctx, page, draw);
  if (!isTarget(t)) return t;
  if (t.old?.removed === true) return { ok: true };
  return judgeAndCommit(ctx, t, { draw, print: t.info.print, removed: true });
}

/** 변환 실패의 문구: 취소면 cancelled, 그림을 열지 못함이면 그 문구, 그 밖에는 실패 */
function convertFailure(ctx: Ctx, e: unknown, signal: AbortSignal): ImageFlowResult & { ok: false } {
  if (signal.aborted || isAbort(e)) return { ok: false, text: IMAGE_TEXT.cancelled };
  return ctx.notify(e instanceof ImageOpenError ? e.message : IMAGE_TEXT.failed);
}

async function replaceAt(ctx: Ctx, page: PageId, draw: number, file: Blob, onStep: (done: ImageReplaceStep) => void, signal: AbortSignal): Promise<ImageFlowResult> {
  onStep(0);
  const sourceId = ctx.store.getState().doc?.sourceId;
  let img: ConvertedImage;
  try {
    img = await ctx.converter().convert(file, { removeWhite: false }, signal);
  } catch (e) {
    return docChanged(ctx, sourceId) ? GONE : convertFailure(ctx, e, signal);
  }
  const close = () => {
    try {
      img.bitmap.close();
    } catch {
      // 이미 닫힌 그림이어도 끝낸다
    }
  };
  if (docChanged(ctx, sourceId)) return (close(), GONE);
  if (signal.aborted) return (close(), { ok: false, text: IMAGE_TEXT.cancelled });
  onStep(1);
  const t = await targetOf(ctx, page, draw);
  if (!isTarget(t)) return (close(), t);
  const id = ctx.assetId();
  const delta = t.old?.removed === true ? undefined : t.old?.delta;
  const edit: ImageEdit = { draw, print: t.info.print, ...(delta !== undefined ? { delta } : {}), replacement: { asset: id, width: img.payload.width, height: img.payload.height, fitRotation: t.rotation } };
  // owned: 풀어 둔 그림을 아직 흐름이 쥐고 있다(창고에 넘기면 창고가 닫는다)
  let owned = true;
  const accept = () => {
    ctx.assets.put(id, { payload: img.payload, bitmap: img.bitmap, downscaledFrom: img.downscaledFrom });
    owned = false;
  };
  const rollback = () => ctx.assets.discard(id); // 이력이 받지 않았다 — 넣은 자산을 거둔다(창고가 그림을 닫는다)
  const r = await judgeAndCommit(ctx, t, edit, { signal, accept, rollback });
  if (owned) close();
  if (r.ok) onStep(2);
  return r;
}

export function createImageEditFlow(deps: ImageFlowDeps): ImageEditFlow {
  const ctx: Ctx = { ...deps, notify: (text) => ({ ok: false, text }) };
  return {
    change: (page, draw, delta) => changeAt(ctx, page, draw, delta),
    remove: (page, draw) => removeAt(ctx, page, draw),
    revert: (page, draw) => revertAt(ctx, page, draw),
    replace: (page, draw, file, onStep, signal) => replaceAt(ctx, page, draw, file, onStep, signal),
  };
}
