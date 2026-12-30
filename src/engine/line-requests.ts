// 세션의 줄 요청 셋(4단계 A 과제 9, 계획 D12·D13): 줄 정보(line-info)·찍힌 글자 집합 진행(line-glyphs)·판정(line-judge).
// 모양 검사·원본 찾기·계산(checkEdits·linesOf·computeLines 등)은 쪽 단위 바꾸기(line-replace.ts — 4단계 B 과제 7)도 쓴다.
// 모든 편집은 선반의 원본 모형에서 계산한다(computeLines — 줄 정보·판정·저장·미리보기가 같은 함수를 쓴다). 요청은 세션의 줄(tail)에서 차례로
// 돌므로 builder.step 이 겹치지 않는다. 모양 검사를 먼저 하고(어긋나면 MALFORMED_REQUEST_TEXT), 세션에 없는 원본은 source-missing.
// 찍힌 글자 집합을 만들다 예상 못 한 예외가 나면 그 문서의 판정·편집 있는 줄 정보·진행 요청은 모두 오류(GLYPH_SET_FAILED_TEXT)로 답한다
// (과제 6 약속 — 부분 집합으로 판정하지 않는다. 다음 요청이 다시 시도한다). 편집 없는 줄 정보는 집합을 쓰지 않으므로 그대로 답한다.
import { normalizeRotation, type Rotation } from "../core/coords.ts";
import type { GlyphNeed, LineJudgement, LinePageInfo } from "../core/line-info.ts";
import { isLineFormat } from "../core/line-format.ts";
import { isLineFontChoice } from "../core/glyph-font-key.ts";
import { EngineError, MALFORMED_REQUEST_TEXT } from "./errors.ts";
import { linePageInfo, type ApplyResult } from "./line-apply.ts";
import { glyphModel, withNeeds } from "./line-glyph-plan.ts";
import { glyphPage } from "./line-glyph-page.ts";
import type { GlyphSubset } from "./line-glyph-subset.ts";
import { GLYPH_SET_CHUNK, LINE_EDITS_LIMIT, LINE_PRINT_MAX, LINE_TEXT_MAX } from "./line-limits.ts";
import type { PageView, SourceLines } from "./line-shelf.ts";
import { runLineFontSample } from "./line-font-sample.ts";
import type { EngineRequest, LineEditInput, LineGlyphsProgress } from "./protocol.ts";
import type { Held, SessionReply } from "./session.ts";
import { avoidImages } from "./image-edit-overlap.ts";
import { checkImageEdits, imagePatchesFor } from "./image-edit-page.ts";
import type { Patch } from "./line-patch.ts";
import type { ImageEdit } from "../core/image-edits.ts";
import { optionalRedactions, userAreas } from "./redact-areas.ts";
import { formJudgesOf } from "./redact-line-forms.ts";
import { redactLines } from "./redact-lines.ts";
import type { Box } from "../core/coords.ts";
import { applyWithParagraphs, paragraphNeedEntries, type ParagraphOutcome } from "./paragraph-apply.ts";
import { NO_ENV, planEnvOf, withParagraphNeeds } from "./paragraph-env.ts";
import { avoidImagesWithParagraphs } from "./paragraph-images.ts";
import type { ParagraphInput } from "./paragraph-plan.ts";
import { lostParagraph, paragraphInfos, withParagraphInfo } from "./paragraph-request-info.ts";
import { optionalParagraphs } from "./paragraph-request-shape.ts";

/** 찍힌 글자 집합을 만들지 못해(예상 못 한 예외) 그 문서의 글을 판정할 수 없다 — 화면은 오류와 다시 시도를 보인다 */
export const GLYPH_SET_FAILED_TEXT = "이 문서의 글자 정보를 다 읽지 못해 글을 고칠 수 없습니다";

export const malformed = (): EngineError => new EngineError("internal", MALFORMED_REQUEST_TEXT);
export const isIndex = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;

/**
 * 편집 하나의 모양: 줄 번호, 지문·글 문자열(겉 길이 상한 — 거르기 전 정규식이 긴 글을 편집마다 훑지 않게), 선택 필드 format(4단계 B)·font(4단계 C — 글꼴 선택, 모양만):
 * 있으면 정규형 서식(core/line-format.ts)이고 글이 비지 않는다(D1 — 줄 전부 지움에는 서식이 없다). 계산(computeLines)은 서식까지 한다(과제 6)
 */
function isEdit(v: unknown): v is LineEditInput {
  if (!isRecord(v) || !isIndex(v["line"])) return false;
  const print = v["print"], text = v["text"];
  if (!(typeof print === "string" && print.length <= LINE_PRINT_MAX && typeof text === "string" && text.length <= LINE_TEXT_MAX)) return false;
  if (Object.hasOwn(v, "format") && !(text !== "" && isLineFormat(v["format"]))) return false;
  if (Object.hasOwn(v, "stamp")) return false; // 5단계 D: 문단 도장(EditInput.stamp — 바이트 패치를 싣는다)은 엔진 안에서만 싣는다
  // 글꼴 선택은 모양만 본다 — 새 글자 수(added)는 판정 결과라 입력에 없다. 계획(셋째 걸음)은 computeLines 의 glyphModel·classify 가 쓴다
  return !Object.hasOwn(v, "font") || isLineFontChoice(v["font"]);
}

/** 편집 목록의 모양: 배열, 원소마다 모양, 수 ≤ LINE_EDITS_LIMIT, 줄 번호가 겹치지 않는다(한 줄에 편집 하나 — D1) */
export function checkEdits(edits: unknown): readonly LineEditInput[] {
  if (!Array.isArray(edits) || edits.length > LINE_EDITS_LIMIT || !edits.every(isEdit)) throw malformed();
  if (new Set(edits.map((e) => e.line)).size !== edits.length) throw malformed();
  return edits;
}

/** 원본과 쪽 번호를 확인하고 그 원본의 선반을 준다 */
export async function linesOf(held: Held, req: { readonly sourceId: unknown; readonly index?: unknown }, withIndex: boolean): Promise<SourceLines> {
  if (typeof req.sourceId !== "string" || (withIndex && !isIndex(req.index))) throw malformed();
  const doc = held.sources.get(req.sourceId);
  if (doc === undefined) throw new EngineError("source-missing", "세션에 없는 원본을 가리킵니다");
  const lines = await held.lines.of(req.sourceId, doc);
  if (withIndex && (req.index as number) >= lines.builder.total) throw malformed();
  return lines;
}

/** 집합을 끝까지 만든다. 예상 못 한 예외는 GLYPH_SET_FAILED_TEXT 로(원문은 cause 에만). 바꾸기의 글꼴 지도 풀기(line-replace.ts)도 살피기 앞에 부른다 */
export async function finishSet(lines: SourceLines): Promise<void> {
  try {
    await lines.builder.finish();
  } catch (e) {
    throw new EngineError("internal", GLYPH_SET_FAILED_TEXT, undefined, e);
  }
}

/** 줄 정보의 읽는 차례에 쓰는 회전 = 보이는 쪽 기준(원본 /Rotate + 화면·상태가 더한 회전). 줄 정보 요청과 미리보기(text-edit-write.ts)가 함께 쓴다 */
export const seenRotation = (view: PageView, added: number): Rotation => normalizeRotation(view.rotation + added);

/** 줄 번호 오름차순(저장과 같은 차례 — D25 충돌 판정이 같게) */
export const byLine = (edits: readonly LineEditInput[]): LineEditInput[] => [...edits].sort((a, b) => a.line - b.line);

/**
 * 쪽 하나의 편집을 원본 모형에서 계산한다(줄 정보·판정·저장·미리보기가 모두 이 함수를 쓴다). 글 단계 뒤에 서식 단계까지(applyLineFormats —
 * 4단계 B 과제 6. 서식이 실린 편집이 없으면 글 단계 결과 그대로라 A 와 같은 바이트). 편집은 줄 번호 오름차순으로 계산하고
 * result.outcomes 도 그 차례다 — 부르는 쪽은 줄 번호로 찾는다. 모형이 없거나 편집이 없으면 result 는 null(집합을 만들지 않는다).
 * images: 그 쪽 그림 편집의 패치(5단계 A — 글 판정 요청에 실려 올 때만. 겹치는 편집은 image-overlap — image-edit-overlap.ts)
 * paragraphs: 그 쪽 문단 편집(5단계 D 과제 9 — 줄 편집과 함께 계산한다, paragraph-apply.ts). redactions: 그 쪽의 적용된 가리기 사각형(D35 — 문단이 있을 때만 쓴다).
 * 문단이 없으면 지금과 같은 계산 그대로(GC16)
 */
export async function computeLines(
  lines: SourceLines, index: number, edits: readonly LineEditInput[], images: readonly Patch[] = NO_PATCHES, paragraphs: readonly ParagraphInput[] = NO_PARAGRAPHS, redactions: readonly Box[] = [],
): Promise<Computed> {
  const raw = (rest: readonly LineEditInput[], paras: readonly ParagraphInput[]) => computeRaw(lines, index, rest, paras, redactions);
  const first = await raw(edits, paragraphs);
  // 5단계 A(개정 1 D12′): 그 쪽 그림 패치와 겹치는 편집은 image-overlap 으로 빼고 다시 계산한다. 그림 패치가 없으면 지금과 같은 계산 그대로
  if (images.length === 0 || first.result === null) return first;
  return paragraphs.length === 0 ? avoidImages(first, edits, images, (rest) => raw(rest, paragraphs)) : avoidImagesWithParagraphs(first, edits, paragraphs, images, raw);
}

/** computeLines 의 결과: 원본 모형, 계산(없으면 null), 새 글자 조각, 조각별 새 글자, 문단 판정(받은 차례 — 문단이 없으면 빈 배열) */
export interface Computed {
  view: PageView; result: ApplyResult | null; added: ReadonlyMap<string, GlyphSubset>; slots: ReadonlyMap<number, readonly GlyphNeed[]>; paragraphs: readonly ParagraphOutcome[];
}

async function computeRaw(lines: SourceLines, index: number, edits: readonly LineEditInput[], paragraphs: readonly ParagraphInput[], redactions: readonly Box[]): Promise<Computed> {
  const view = await lines.page(index);
  if (view.model === null || (edits.length === 0 && paragraphs.length === 0)) return { view, result: null, added: NO_ADDED, slots: NO_SLOTS, paragraphs: [] };
  await finishSet(lines); // 찍힌 글자 판정은 집합이 다 있어야 맞다
  const sorted = byLine(edits);
  // 4단계 C D11 ②: 살피기 → 새 조각·이름 → 덮개 모형 → 서식 단계(재시도 포함)가 모두 덮개 모형으로. 새 글자가 없으면 같은 모형이라 A·B 길 그대로.
  // 5단계 D: 문단의 새 글자도 같은 덮개 모형에 얹는다(문단이 없으면 extra 가 비어 지금 길 그대로)
  const g = await glyphModel(view.model, sorted, glyphPage(lines, index), paragraphNeedEntries(view.model, paragraphs, sorted));
  const run = applyWithParagraphs(g.model, sorted, paragraphs, paragraphs.length === 0 ? NO_ENV : planEnvOf(lines, index, view, redactions));
  return { view, result: withNeeds(run.result, sorted, g.needs), added: g.added, slots: g.slots, paragraphs: withParagraphNeeds(run.paragraphs, paragraphs, g.needs) };
}
const NO_ADDED: ReadonlyMap<string, GlyphSubset> = new Map();
const NO_SLOTS: ReadonlyMap<number, readonly GlyphNeed[]> = new Map();
const NO_PATCHES: readonly Patch[] = [];
const NO_PARAGRAPHS: readonly ParagraphInput[] = [];

/**
 * 받아진 판정에 새 글자를 넣은 바탕 조각들(addedSlots — 과제 11 수정 2 I2)을 단다: 새 글자가 실제로 들어갔을 때만(verdict.added). 판정 답에만
 * 싣고 저장하는 판정 값(LineVerdict)에는 넣지 않는다 — 화면이 고른 글꼴을 견준 적 없는 조각을 알아보는 데만 쓴다
 */
export function withAddedSlots(j: LineJudgement, slots: readonly GlyphNeed[] | undefined): LineJudgement {
  return j.ok && j.verdict.added !== undefined && slots !== undefined && slots.length > 0 ? { ...j, addedSlots: slots } : j;
}

/** 화면이 더한 회전(0·90·180·270)의 모양. 어긋나면 MALFORMED */
export function checkRotation(rotation: unknown): Rotation {
  if (rotation !== 0 && rotation !== 90 && rotation !== 180 && rotation !== 270) throw malformed();
  return rotation;
}

/** 글 판정 요청의 선택 필드 images(5단계 A — 그 쪽의 그림 편집, 개정 1 D12′). 없으면 빈 목록, 있으면 꼴 검사(어긋나면 MALFORMED) */
export function optionalImages(v: unknown): readonly ImageEdit[] {
  return v === undefined ? [] : checkImageEdits(v);
}

export async function runLineInfo(held: Held, req: Extract<EngineRequest, { type: "line-info" }>): Promise<SessionReply> {
  const rotation = checkRotation(req.rotation);
  const edits = checkEdits(req.edits);
  const images = optionalImages(req.images);
  const redactions = optionalRedactions(req.redactions);
  const paragraphs = optionalParagraphs(req.paragraphs); // 5단계 D 과제 10 — 없으면 빈 목록(지금과 같은 계산)
  const lines = await linesOf(held, req, true);
  const computed = await computeLines(lines, req.index, edits, imagePatchesFor(lines, req.index, images), paragraphs, redactions);
  const { view, result } = computed;
  let info: LinePageInfo;
  if (view.duplicate) info = { lines: [], block: "duplicate-page" };
  else if (view.model === null) info = { lines: [], block: "unreadable" };
  else {
    // 읽는 차례는 보이는 쪽 기준: 원본 /Rotate + 화면이 더한 회전
    const lineInfo = linePageInfo(view.model, result === null ? [] : byLine(edits), result, { rotation: seenRotation(view, rotation), annots: view.annots });
    // 5단계 D: 받아진 문단의 줄에 paragraph, 쪽에 paragraphs(가린 문단은 computeLines 가 blocked 로 뺐다 — D35. 문단이 없으면 같은 객체)
    const all = withParagraphInfo(lineInfo, paragraphInfos(paragraphs, computed.paragraphs));
    // 5단계 B1(D25′): 적용 영역에 걸친 줄은 redacted·빈 글(영역이 없으면 그대로)
    // 5단계 B2 과제 8b(8a 검토 연결 1): 폼 안 글자는 가리기 계획과 같은 판정(원본 내용의 폼 호출 읽기)으로
    const areas = userAreas(lines, req.index, redactions);
    info = redactLines(view.model, all, areas, formJudgesOf(lines, req.index, view.model, areas));
  }
  return { response: { id: req.id, ok: true, type: "line-info", result: info }, transfer: [] };
}

/** 조각 폭 표(4단계 C 과제 2 — D14, 계획 개정 1). 열쇠는 문자열이어야 하고, 그 원본의 열쇠가 아니거나 꼴이 틀리면 MALFORMED */
export async function runLineFontSampleRequest(held: Held, req: Extract<EngineRequest, { type: "line-font-sample" }>): Promise<SessionReply> {
  if (typeof req.font !== "string") throw malformed();
  const lines = await linesOf(held, req, true);
  const result = await runLineFontSample(lines, req.sourceId, req.index, req.font);
  return { response: { id: req.id, ok: true, type: "line-font-sample", result }, transfer: [] };
}

export async function runLineGlyphs(held: Held, req: Extract<EngineRequest, { type: "line-glyphs" }>): Promise<SessionReply> {
  const { builder } = await linesOf(held, req, false);
  if (!builder.complete) {
    try {
      await builder.step(GLYPH_SET_CHUNK);
    } catch (e) {
      throw new EngineError("internal", GLYPH_SET_FAILED_TEXT, undefined, e);
    }
  }
  const result: LineGlyphsProgress = { next: builder.next, total: builder.total };
  return { response: { id: req.id, ok: true, type: "line-glyphs", result }, transfer: [] };
}

export async function runLineJudge(held: Held, req: Extract<EngineRequest, { type: "line-judge" }>): Promise<SessionReply> {
  if (!isEdit(req.edit)) throw malformed();
  const all = checkEdits(Array.isArray(req.others) ? [...(req.others as unknown[]), req.edit] : null);
  const images = optionalImages(req.images);
  const paragraphs = optionalParagraphs(req.paragraphs), redactions = optionalRedactions(req.redactions); // 5단계 D 과제 10(개정 2 F4) — 없으면 지금과 같다
  const lines = await linesOf(held, req, true);
  // 5단계 D: 문단 편집에 든 줄의 줄 편집은 받지 않는다(먼저 받은 문단이 이긴다)
  if (paragraphs.some((p) => p.lines.includes(req.edit.line))) return { response: { id: req.id, ok: true, type: "line-judge", result: { ok: false, reason: "conflict" } }, transfer: [] };
  const patches = imagePatchesFor(lines, req.index, images); // 쪽 회전에 달리지 않는다(갈기 맞춤은 편집의 fitRotation — 최종 검토 I1)
  const computed = await computeLines(lines, req.index, all, patches, paragraphs, redactions);
  const { view, result, slots } = computed;
  let judged: LineJudgement;
  // 같은 쪽 객체가 두 자리인 쪽은 고칠 수 없다(blocked — 화면은 줄 정보의 쪽 까닭 duplicate-page 로 문구를 고른다). 읽지 못한 쪽에는 그 줄이 없다
  if (view.duplicate) judged = { ok: false, reason: "blocked" };
  else if (view.model === null || result === null) judged = { ok: false, reason: "print-mismatch" };
  else judged = result.outcomes[byLine(all).findIndex((e) => e.line === req.edit.line)]!;
  if (judged.ok && result !== null && (await displaces(lines, req.index, all, computed, req.edit.line, patches, paragraphs, redactions))) judged = { ok: false, reason: "conflict" };
  judged = withAddedSlots(judged, slots.get(req.edit.line));
  return { response: { id: req.id, ok: true, type: "line-judge", result: judged }, transfer: [] };
}

/**
 * 새 편집이 이미 받은 편집(others)을 밀어내는가: 함께 계산하면 받지 못하는 다른 편집이 있고, 그것이 새 편집 없이는 받아지던 것이면 그렇다.
 * 그때 새 편집을 conflict 로 거절한다 — 먼저 받은 편집이 이긴다(스펙 3.3 "뒤 편집을 거절한다", 최종 검토 I1). 계산은 줄 번호 차례라 그대로
 * 두면 줄 번호가 큰 이미 받은 편집이 조용히 conflict 가 되어, 상태에 남은 그 편집 때문에 미리보기·저장이 line-edit-refused 로 막혔다.
 * 이 규칙으로 "상태의 편집은 함께 계산하면 모두 받아진다"(core/line-edits.ts)가 선다. 새 편집 없이도 받아지지 않던 편집(상태가 깨진 경우)은
 * 새 편집 탓이 아니므로 막지 않는다. 5단계 D(과제 10): 함께면 거절되는 문단 편집이 새 편집 없이는 받아지던 것이어도 그렇다(문단이 없으면 지금과 같다)
 */
async function displaces(
  lines: SourceLines, index: number, all: readonly LineEditInput[], withNew: Computed, line: number, images: readonly Patch[], paragraphs: readonly ParagraphInput[], redactions: readonly Box[],
): Promise<boolean> {
  const result = withNew.result!;
  const order = byLine(all);
  const lost = order.filter((e, i) => e.line !== line && !result.outcomes[i]!.ok);
  const paraLost = withNew.paragraphs.some((o) => !o.ok);
  if (lost.length === 0 && !paraLost) return false;
  const alone = await computeLines(lines, index, all.filter((e) => e.line !== line), images, paragraphs, redactions);
  if (paraLost && lostParagraph(withNew.paragraphs, alone.paragraphs, paragraphs.length)) return true;
  if (alone.result === null) return false;
  const rest = byLine(all.filter((e) => e.line !== line));
  return lost.some((e) => alone.result!.outcomes[rest.findIndex((r) => r.line === e.line)]?.ok === true);
}
