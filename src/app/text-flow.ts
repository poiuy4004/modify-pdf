// 텍스트 상자 흐름(3단계 과제 15, 계획 설계 결정 6·17, 스펙 4.4): 새 상자 시작·고치기 시작·끝내기·서식 바꾸기·너비 바꾸기.
//  - 상태에 들어가는 텍스트의 글꼴은 늘 받아 둔 것이다: 끝내기·서식 바꾸기는 고른 글꼴과 대체 글꼴 sans-400 을 받은 뒤(fonts.ensure)
//    엔진의 layout-text 로 높이를 받아 commit 한다(위 가장자리 고정 — core/text-frame.ts). 그래서 상태의 상자는 늘 저장 결과와 같다.
//  - 새 상자는 누른 점이 보이는 위 왼쪽, 각은 uprightAngle(R)(덧붙임 A10 — 돌린 쪽에서도 화면에서 똑바로), 너비는 끈 너비
//    또는 200pt(쪽 보이는 오른쪽을 넘으면 거기까지), 4pt 이상.
//  - 받지 못하면 TextFlowError("font"), 넣거나 바꾸지 못하면(막힘·사라진 개체) TextFlowError("rejected") — 화면이 알린다.
//  - 서식 바꾸기는 같은 개체·같은 칸의 나중 요청이 이긴다(받는 중이던 앞 요청은 받은 뒤 버린다). 받는 중 취소하면 바꾸지 않는다.
import { cleanBoxText, isBlankText } from "../core/text-input.ts";
import { pageSpaceSize, type PageGeometry, type Point } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { uprightAngle } from "../core/object-keys.ts";
import { pageToVisible, visiblePageSize, visibleToPage } from "../core/object-panel.ts";
import { FALLBACK_FONT, MIN_OBJECT_SIZE, TEXT_DEFAULTS, unitFontSize, type FontKey, type ObjectId, type TextObject } from "../core/objects.ts";
import { frameFromTopLeft, keepTopEdge, keepTopLeft } from "../core/text-frame.ts";
import { SIGNATURE_MEASURE_WIDTH, fitSignatureToPage, isSignatureText, signatureTextFrame } from "../core/signature-text.ts";
import type { Handle } from "../core/object-geometry.ts";
import { cleanSignatureText } from "../core/text-input.ts";
import type { EngineClient } from "../engine/client.ts";
import type { TextMeasure } from "../engine/protocol.ts";
import type { AppStore } from "./app-store.ts";
import type { FontStore } from "./font-store.ts";
import type { ObjectEdit, ObjectMerge } from "./object-edit.ts";

/** id null = 새 상자 */
export interface TextDraft { readonly page: PageId; readonly id: ObjectId | null; readonly base: TextObject; readonly text: string }

export type TextStylePatch = Partial<Pick<TextObject, "font" | "size" | "color" | "align" | "lineHeight">>;
export type TextStyle = Pick<TextObject, "font" | "size" | "color" | "align" | "lineHeight">;

export interface TextFlow {
  /** 새 상자(위 왼쪽 = at, 쪽 공간). width 는 pt(null = 누르기만 — 200pt). 막히면 null */
  begin(page: PageId, at: Point, width: number | null): TextDraft | null;
  /** 키보드로 시작(도구 단추 Enter): 지금 쪽 가운데에 너비 200pt. 막히면 null */
  beginCentered(page: PageId): TextDraft | null;
  edit(id: ObjectId): TextDraft | null;
  finish(draft: TextDraft): Promise<void>;
  /** merge 가 없으면 prop:{번호들}:{칸}(1초 안 같은 칸은 한 칸). 색 고르기 창 끌기는 부르는 쪽이 colorMerges 의 표를 준다 */
  restyle(ids: readonly ObjectId[], patch: TextStylePatch, live: boolean, merge?: ObjectMerge): Promise<string | null>;
  /** 너비(쪽 단위) — 왼위 꼭짓점 고정, 높이는 다시 잰다 */
  resizeWidth(id: ObjectId, width: number): Promise<void>;
  /**
   * 손잡이로 바꾼 상자(obj)의 높이를 다시 재 위 가장자리를 고정해 넣는다(과제 15 가 더함 — 손잡이 크기 바꾸기). 글자 서명이면 한 줄 서명
   * 상자로 맞추되 handle 맞은편을 고정한다(과제 17 수정 2회차)
   */
  reflow(id: ObjectId, obj: TextObject, handle?: Handle): Promise<void>;
  /** 쓰는 중 찍지 못할 글자 수 */
  measureMissing(draft: TextDraft): Promise<number>;
  /** 쓰는 중의 배치(대체 글꼴로 찍을 글자 수 포함). 빈 글·받지 못하면 null */
  measure(draft: TextDraft): Promise<TextMeasure | null>;
  /**
   * 엔진 데우기(과제 15 수정 1회차 I2): 대체 글꼴을 받은 뒤 한 글자 배치를 한 번 보내 엔진 워커의 fontkit 불러오기·글꼴 풀기(본고딕
   * 약 0.1초)를 첫 끝내기 전에 해 둔다. 한 번 데웠으면 다시 보내지 않고, 받지 못했거나 엔진이 실패하면 조용히 끝난다(다음에 다시)
   */
  warm(): Promise<void>;
}

/** 글자 서명이 쪽보다 넓어져 글자 크기를 줄였을 때(과제 17 수정 3회차 — 재검토 I2) */
export const SIGNATURE_SHRUNK_TEXT = "서명이 쪽보다 넓어 글자 크기를 줄였습니다";
/** 가장 작은 글자 크기로도 쪽에 다 들지 않을 때 */
export const SIGNATURE_OVERFLOW_TEXT = "서명이 쪽보다 넓어 가장 작은 글자 크기로 줄였지만 쪽에 다 들지 않습니다";

export interface TextFlowDeps {
  /** 알림 한 줄(글자 서명을 쪽에 맞춰 줄였을 때) — 앱은 개체 상태 알림으로 잇는다 */
  notify?: (text: string) => void;
  store: AppStore;
  objects: ObjectEdit;
  engine: EngineClient;
  fonts: FontStore;
  geometryOf: (page: PageId) => PageGeometry | undefined;
  /** 새 상자의 서식(속성 패널의 도구 기본값). 없으면 TEXT_DEFAULTS */
  defaults?: () => TextStyle;
}

export type TextFlowReason = "font" | "rejected";

export class TextFlowError extends Error {
  readonly reason: TextFlowReason;
  constructor(reason: TextFlowReason, message: string) {
    super(message);
    this.name = "TextFlowError";
    this.reason = reason;
  }
}

/** 누르기만 했을 때의 너비(pt) */
export const TEXT_CLICK_WIDTH_PT = 200;
const LAYOUT_FIELDS = ["font", "size", "lineHeight"] as const;

const FONT_FAILED = "글꼴을 받지 못했습니다";
const NO_BOX = "고칠 텍스트 상자가 없습니다";
const CHANGE_FAILED = "바꾸지 못했습니다";

/** 흐름 함수들이 함께 쓰는 것 */
interface Ctx {
  readonly deps: TextFlowDeps;
  readonly defaults: () => TextStyle;
  /** 서식 바꾸기의 마지막 요청 번호(개체들|칸 → 번호) */
  readonly latest: Map<string, number>;
  seq: number;
  /** 데우기를 마쳤거나 하는 중(warm) */
  warming: Promise<void> | null;
}

const presentOf = (c: Ctx) => c.deps.store.getState().doc?.history.present ?? null;

function textOf(c: Ctx, id: ObjectId): TextObject | null {
  const o = presentOf(c)?.objects[id];
  return o?.kind === "text" ? o : null;
}

function pageOf(c: Ctx, id: ObjectId): PageId | null {
  return Object.entries(presentOf(c)?.layers ?? {}).find(([, list]) => list.includes(id))?.[0] ?? null;
}

/** 그 글꼴들과 대체 글꼴을 받는다. 모두 받았으면 true */
async function ready(c: Ctx, keys: Iterable<FontKey>): Promise<boolean> {
  const all = [...new Set([...keys, FALLBACK_FONT])];
  return (await Promise.all(all.map((k) => c.deps.fonts.ensure(k)))).every(Boolean);
}

/** 받아 둔 글꼴(고른 것 + 대체)로 잰다 */
function layout(c: Ctx, o: TextObject): Promise<TextMeasure> {
  const payload: Partial<Record<FontKey, Uint8Array>> = {};
  for (const k of new Set<FontKey>([o.font, FALLBACK_FONT])) {
    const b = c.deps.fonts.bytes(k);
    if (b === null) return Promise.reject(new TextFlowError("font", FONT_FAILED));
    payload[k] = b;
  }
  // 글자 서명은 한 줄로 잰다(상자 너비로 꺾지 않는다 — 상자는 잰 너비에 맞춘다: signature-text.ts)
  const width = isSignatureText(o) ? SIGNATURE_MEASURE_WIDTH : o.frame.w;
  return c.deps.engine.layoutText({ text: o.text, font: o.font, size: o.size, lineHeight: o.lineHeight, align: o.align, width }, payload);
}

/** 글꼴을 받은 뒤 잰다. 받지 못하면 TextFlowError("font") */
async function measured(c: Ctx, o: TextObject): Promise<TextMeasure> {
  if (!(await ready(c, [o.font]))) throw new TextFlowError("font", FONT_FAILED);
  return layout(c, o);
}

function newBox(c: Ctx, page: PageId, at: Point, widthPt: number | null): TextDraft | null {
  const g = c.deps.geometryOf(page);
  if (g === undefined || c.deps.objects.blockReason() !== null) return null;
  const size = pageSpaceSize(g);
  const min = MIN_OBJECT_SIZE / g.userUnit;
  let w = Math.max(min, (widthPt ?? TEXT_CLICK_WIDTH_PT) / g.userUnit);
  if (widthPt === null) {
    const room = visiblePageSize(size, g.rotation).width - pageToVisible(at, size, g.rotation).x;
    w = Math.max(min, Math.min(w, room));
  }
  const style = c.defaults();
  // 도구 기본값의 크기는 pt — 쪽 단위로 바꿔 범위로 죈다(선 굵기와 같다, tool-defaults withToolStyle — 최종 검토 A2.M1)
  const fontSize = unitFontSize(style.size, g.userUnit);
  const h = Math.max(min, fontSize * style.lineHeight);
  const base: TextObject = { kind: "text", frame: frameFromTopLeft(at, w, h, uprightAngle(g.rotation)), opacity: 1, text: "", ...style, size: fontSize };
  return { page, id: null, base, text: "" };
}

/** 지금 쪽 가운데(보이는 쪽 기준)에 너비 200pt 상자 */
function centeredBox(c: Ctx, page: PageId): TextDraft | null {
  const g = c.deps.geometryOf(page);
  if (g === undefined) return null;
  const size = pageSpaceSize(g);
  const vis = visiblePageSize(size, g.rotation);
  const style = c.defaults();
  const w = Math.min(TEXT_CLICK_WIDTH_PT / g.userUnit, vis.width);
  const h = unitFontSize(style.size, g.userUnit) * style.lineHeight;
  const at = visibleToPage({ x: Math.max(0, (vis.width - w) / 2), y: Math.max(0, (vis.height - h) / 2) }, size, g.rotation);
  return newBox(c, page, at, w * g.userUnit);
}

function editBox(c: Ctx, id: ObjectId): TextDraft | null {
  const o = textOf(c, id);
  const page = pageOf(c, id);
  if (o === null || page === null || c.deps.objects.blockReason() !== null) return null;
  return { page, id, base: o, text: o.text };
}

async function finishBox(c: Ctx, draft: TextDraft): Promise<void> {
  const { id, page } = draft;
  // 입력 칸이 이미 거르지만 다른 길(붙여넣은 개체·시험)도 같은 규칙으로 — 제어·방향 문자를 지우고 상한에서 자른다(검토 M4·M5)
  const signature = draft.base.signature === true;
  // 글자 서명은 서명 창과 같은 규칙(한 줄 — 줄바꿈은 공백, 60자 — 과제 17 수정 2회차)
  const { text } = signature ? cleanSignatureText(draft.text) : cleanBoxText(draft.text);
  const { objects } = c.deps;
  if (isBlankText(text)) {
    if (id !== null && textOf(c, id) !== null) objects.remove([id]);
    return;
  }
  let base = id === null ? draft.base : textOf(c, id);
  if (base === null) throw new TextFlowError("rejected", NO_BOX);
  if (id !== null && base.text === text) return;
  // 글꼴을 기다리는 동안 패널에서 같은 개체의 서식을 바꿨으면 바뀐 것으로 다시 잰다
  for (;;) {
    const m = await measured(c, { ...base, text });
    const now: TextObject | null = id === null ? base : textOf(c, id);
    if (now === null) throw new TextFlowError("rejected", NO_BOX);
    if (now !== base) {
      base = now;
      continue;
    }
    const { obj: next, note } = fitted(c, { ...base, text }, page, m, null);
    const ok = id === null ? objects.add(page, next) !== null : objects.change({ [id]: next });
    if (!ok) throw new TextFlowError("rejected", objects.blockReason() ?? "넣지 못했습니다");
    if (note !== null) c.deps.notify?.(note);
    return;
  }
}

/** 바꿀 칸의 값이 모두 지금과 같다 */
const sameStyle = (o: TextObject, patch: TextStylePatch): boolean =>
  (Object.keys(patch) as (keyof TextStylePatch)[]).every((k) => patch[k] === undefined || patch[k] === o[k]);

/** 개체에 바꿈을 넣고, 높이에 닿는 바꿈이면 다시 잰 개체 */
async function restyled(c: Ctx, id: ObjectId, o: TextObject, patch: TextStylePatch): Promise<Fitted> {
  const next: TextObject = { ...o, ...patch };
  if (!LAYOUT_FIELDS.some((k) => patch[k] !== undefined && patch[k] !== o[k])) return { obj: next, note: null };
  const m = await layout(c, next);
  return fitted(c, next, pageOf(c, id), m, null);
}

/** 서식에 쓸 글꼴을 받는다. 받았으면 true, 취소면 false, 실패면 TextFlowError("font") */
async function fontsFor(c: Ctx, keys: readonly FontKey[], stale: () => boolean): Promise<boolean> {
  if (await ready(c, keys)) return true;
  const failed = [...keys, FALLBACK_FONT].some((k) => c.deps.fonts.state(k).status === "failed");
  if (!stale() && failed) throw new TextFlowError("font", FONT_FAILED);
  return false;
}

/** 알릴 글(글자 서명을 쪽에 맞춰 줄였으면 그 문구)을 돌려준다 — 부르는 쪽(속성 패널)이 알린다(패널은 바꿈 알림을 조용히 하므로) */
async function restyleBoxes(c: Ctx, ids: readonly ObjectId[], patch: TextStylePatch, merge?: ObjectMerge): Promise<string | null> {
  const fields = Object.keys(patch).sort().join(",");
  const token = `${ids.join(",")}|${fields}`;
  const n = ++c.seq;
  c.latest.set(token, n);
  const stale = () => c.latest.get(token) !== n;
  const targets = ids.map((id) => textOf(c, id)).filter((o): o is TextObject => o !== null);
  if (targets.every((o) => sameStyle(o, patch))) return null; // 없거나 모두 그대로면 빈 이력 칸을 만들지 않는다(검토 M3 — 받기도 시작하지 않는다)
  if (LAYOUT_FIELDS.some((k) => patch[k] !== undefined) && !(await fontsFor(c, targets.map((o) => patch.font ?? o.font), stale))) return null;
  const changes: Record<ObjectId, TextObject> = {};
  let note: string | null = null;
  for (const id of ids) {
    const o = textOf(c, id);
    if (stale()) return null;
    if (o === null) continue;
    const next = await restyled(c, id, o, patch);
    if (stale()) return null;
    if (textOf(c, id) !== o) continue; // 재는 동안 다른 길로 바뀐 개체는 건드리지 않는다
    changes[id] = next.obj;
    note = note === SIGNATURE_OVERFLOW_TEXT ? note : (next.note ?? note);
  }
  if (Object.keys(changes).length === 0) return null;
  if (!c.deps.objects.change(changes, merge ?? { key: `prop:${ids.join(",")}:${fields}` })) throw new TextFlowError("rejected", CHANGE_FAILED);
  return note; // 여럿을 바꿔도 한 번
}

async function reflowBox(c: Ctx, id: ObjectId, obj: TextObject, handle: Handle | null = null): Promise<void> {
  const before = textOf(c, id);
  if (before === null) throw new TextFlowError("rejected", NO_BOX);
  const m = await measured(c, obj);
  if (textOf(c, id) !== before) return; // 재는 동안 다른 길로 바뀌었다 — 그쪽이 이긴다
  const { obj: next, note } = fitted(c, obj, pageOf(c, id), m, handle);
  if (!c.deps.objects.change({ [id]: next })) throw new TextFlowError("rejected", CHANGE_FAILED);
  if (note !== null) c.deps.notify?.(note);
}

interface Fitted {
  readonly obj: TextObject;
  /** 넣은 뒤 알릴 글(글자 서명을 쪽에 맞춰 줄였을 때) */
  readonly note: string | null;
}

/**
 * 잰 값으로 맞춘 개체: 보통 텍스트 상자는 위 가장자리 고정·높이만(과제 15), 글자 서명은 한 줄 서명 상자(잰 너비 + 여유, 잰 높이)를
 * 손잡이 맞은편(없으면 왼위)을 고정해 맞추고(과제 17 수정 2회차), 쪽보다 넓으면 글자 크기를 줄여 쪽 안에 둔다(수정 3회차 — 재검토 I2.
 * 글 너비는 글자 크기에 비례하므로 다시 재지 않는다 — 넣을 때 signature-place.ts 와 같은 셈)
 */
function fitted(c: Ctx, o: TextObject, page: PageId | null, m: TextMeasure, handle: Handle | null): Fitted {
  if (!isSignatureText(o)) return { obj: { ...o, frame: keepTopEdge(o.frame, m.height) }, note: null };
  const g = page === null ? undefined : c.deps.geometryOf(page);
  const userUnit = g?.userUnit ?? 1;
  const sized: TextObject = { ...o, frame: signatureTextFrame(o.frame, handle, m.width, m.height, userUnit) };
  if (g === undefined) return { obj: sized, note: null };
  const fit = fitSignatureToPage(sized, pageSpaceSize(g), userUnit, handle);
  return { obj: fit.obj, note: fit.overflow ? SIGNATURE_OVERFLOW_TEXT : fit.shrunk ? SIGNATURE_SHRUNK_TEXT : null };
}

async function resizeBox(c: Ctx, id: ObjectId, width: number): Promise<void> {
  const o = textOf(c, id);
  const page = pageOf(c, id);
  const g = page === null ? undefined : c.deps.geometryOf(page);
  if (o === null || g === undefined) throw new TextFlowError("rejected", NO_BOX);
  const w = Math.max(MIN_OBJECT_SIZE / g.userUnit, width);
  if (w === o.frame.w) return;
  await reflowBox(c, id, { ...o, frame: keepTopLeft(o.frame, w, o.frame.h) });
}

async function measureDraft(c: Ctx, draft: TextDraft): Promise<TextMeasure | null> {
  if (isBlankText(draft.text)) return null;
  const o = { ...draft.base, text: draft.text };
  // 쓰는 중 재기(멈출 때마다 부른다)는 받기에 실패한 글꼴을 다시 받지 않는다 — 다시 받기는 [다시 시도]·끝내기가 시작한다(과제 15 브라우저 확인)
  if ([o.font, FALLBACK_FONT].some((k) => c.deps.fonts.state(k).status === "failed")) return null;
  if (!(await ready(c, [o.font]))) return null;
  return layout(c, o);
}

/** 데우기 한 번. 실패하면 다음 warm 이 다시 해 보게 비운다 */
async function warmEngine(c: Ctx): Promise<void> {
  let ok = false;
  try {
    if (await ready(c, [])) {
      await c.deps.engine.layoutText({ text: "가", font: FALLBACK_FONT, size: 12, lineHeight: 1.4, align: "left", width: 100 }, { [FALLBACK_FONT]: c.deps.fonts.bytes(FALLBACK_FONT)! });
      ok = true;
    }
  } catch {
    // 데우기는 보탬일 뿐이다 — 실패는 첫 끝내기가 다시 겪고 알린다
  }
  if (!ok) c.warming = null;
}

export function createTextFlow(deps: TextFlowDeps): TextFlow {
  const c: Ctx = { deps, defaults: deps.defaults ?? (() => TEXT_DEFAULTS), latest: new Map(), seq: 0, warming: null };
  return {
    begin: (page, at, width) => newBox(c, page, at, width),
    beginCentered: (page) => centeredBox(c, page),
    edit: (id) => editBox(c, id),
    finish: (draft) => finishBox(c, draft),
    restyle: (ids, patch, _live, merge) => restyleBoxes(c, ids, patch, merge),
    resizeWidth: (id, width) => resizeBox(c, id, width),
    reflow: (id, obj, handle) => reflowBox(c, id, obj, handle ?? null),
    measure: (draft) => measureDraft(c, draft),
    measureMissing: async (draft) => (await measureDraft(c, draft))?.missingChars ?? 0,
    warm: () => (c.warming ??= warmEngine(c)),
  };
}
