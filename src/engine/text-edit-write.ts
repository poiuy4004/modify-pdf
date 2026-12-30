// 글 편집 쓰기(4단계 A 과제 10, 스펙 4·6.3): 저장(build.ts rewritePipeline)과 쪽 미리보기(page-preview.ts — copy 길·subset 길)가 함께 쓰는 모듈.
// 계산은 늘 선반의 원본 모형(line-shelf.ts — 읽기 전용 사본과 그 리더)에서 한다(computeLines). 출력 문서(저장이 다시 연 바탕·끼워 넣은 사본,
// 미리보기의 새 문서)에서 폰트를 다시 읽지 않는다 — 리더가 다르면 찍힌 글자로 인정되지 않아 모든 편집이 거절된다(과제 6 약속 1). 출력 문서에는
// 바이트 패치만 옮기고, 옮기기 전에 그 쪽의 풀린 내용이 원본 모형의 내용과 바이트까지 같은지 본다(같은 객체 번호·같은 내용 전제의 마지막 그물).
// 출력 문서의 객체(PDFRef 등)를 선반의 리더에 넘기지 않는다(PDFRef.of 는 전역 풀이라 다른 문서의 참조가 같은 객체로 보인다).
// 검사 6(스펙 6.2): 저장·미리보기에서 다시 계산한 갈래가 편집 값의 판정과 다르면 그 줄을 가리켜 거절한다(파일을 만들지 않는다).
// 자리: 쪽 다시 짜기(rebuildPages — 끼워 넣은 쪽 복사·굳히기) 앞, 개체 써넣기(q … Q 감싸기) 앞 — 원래 내용 스트림에 고친다(스펙 6.3).
// 새 글자(4단계 C 과제 8): 다시 계획한 조각(computeLines 의 added)을 내용보다 먼저 쪽 자원(복제)에 계획의 이름으로 단다(line-glyph-write.ts).
// 저장의 편집은 모두 받아진 것이라 조각에는 지금 편집의 글리프만 든다(G7). 끼워 넣은 사본의 쪽은 다시 짜기의 쪽 복사가 조각까지 옮긴다.
// 기존 그림 편집(5단계 A 과제 4 — 계획 D12, 개정 1 D2′): 쓰기 대상 쪽 = 글 또는 그림 편집이 있는 쪽(pageEditTargets). 그림 계획도 선반 문서의 그 쪽에서
// 하고(image-edit-write.ts), 글 패치와 그림 패치를 원본 바이트 기준으로 합쳐 writePageContent 한 번에 쓴다. 쓰기 전 확인은 출력 쪽 내용 = 선반 쪽 내용
// (글 편집이 함께면 원본 모형 내용과도 같음). 글 편집이 없는 쪽은 planTarget(글 모형 계산)을 부르지 않는다 — 글꼴이 깨진 쪽도 그림은 쓴다.
// 여러 쪽·여러 문서를 도는 걸음과 문서 전체 이름 정리는 page-edit-write.ts.
import { PDFArray, PDFRef } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDict, PDFObject } from "@cantoo/pdf-lib";
import type { Rotation } from "../core/coords.ts";
import { isLineFontChoice } from "../core/glyph-font-key.ts";
import type { DocState, PageId, SourceId } from "../core/doc-state.ts";
import { hasLineEdits, isLineEdit, LINE_TAGS, lineEditsOn, sameVerdict, toLineInput, type LineEdit, type LineTag } from "../core/line-edits.ts";
import type { LinePageInfo, LineRefusal } from "../core/line-info.ts";
import { imageEditsOn, type ImageEdit } from "../core/image-edits.ts";
import type { Box } from "../core/coords.ts";
import { isParagraphEditList } from "../core/paragraph-edit-shape.ts";
import { sameParagraphVerdict } from "../core/paragraph-edit-ops.ts";
import { hasParagraphEdits, toParagraphInput, type ParagraphEdit } from "../core/paragraph-edits.ts";
import { PARAGRAPH_EDITS_LIMIT } from "../core/paragraph-limits.ts";
import { appliedOn } from "../core/redactions.ts";
import type { ParagraphOutcome } from "./paragraph-apply.ts";
import { paragraphInfos, withParagraphInfo } from "./paragraph-request-info.ts";
import { dropOrphanedResources, resourceCandidates } from "./build-orphans.ts";
import type { ImageShelf } from "./draw-images.ts";
import { checkImageEdits } from "./image-edit-page.ts";
import { attachPageImages, goneImages, imageRefused, mergePagePatches, planPageImageWrite, type GoneImage, type ImageWriteReport, type PageImageWrite } from "./image-edit-write.ts";
import { EngineError, MALFORMED_REQUEST_TEXT } from "./errors.ts";
import { linePageInfo, type ApplyResult } from "./line-apply.ts";
import { attachSubsets } from "./line-glyph-write.ts";
import type { GlyphSubset } from "./line-glyph-subset.ts";
import { computeLines, seenRotation } from "./line-requests.ts";
import type { LineShelf, PageView, SourceLines } from "./line-shelf.ts";
import type { OpenedDocument } from "./open.ts";
import { readPageContent, writePageContent } from "./page-content.ts";
import { N } from "./pdf-name.ts";

/** 글 편집이 있는 원본 쪽 하나. rotation 은 상태가 더한 회전(줄 정보의 읽는 차례에만 쓴다 — 요약과 다른 점) */
export interface LineTarget {
  readonly page: PageId;
  readonly source: SourceId;
  readonly index: number;
  readonly rotation: Rotation;
  readonly edits: readonly LineEdit[];
}

/** 상태의 쪽 차례에 있는 원본 쪽 가운데 글 편집이 있는 것(쪽 차례대로). 지운 쪽(차례에 없는 쪽)의 편집은 들지 않는다 */
export function lineTargets(state: DocState): LineTarget[] {
  const out: LineTarget[] = [];
  for (const page of state.order) {
    const p = Object.hasOwn(state.pages, page) ? state.pages[page] : undefined;
    const edits = lineEditsOn(state, page);
    if (p?.kind !== "source" || edits.length === 0) continue;
    out.push({ page, source: p.source, index: p.sourceIndex, rotation: p.rotation, edits });
  }
  return out;
}

/** 글 또는 그림 편집이 있는 원본 쪽 하나(LineTarget 에 그 쪽 그림 편집을 더한 꼴 — 그림 편집은 draw 오름차순, 꼴은 checkImageEdits 로 본다) */
export interface PageEditTarget extends LineTarget {
  readonly images: readonly ImageEdit[];
  /** 그 쪽 문단 편집(5단계 D — 첫 줄 오름차순, 꼴은 isParagraphEditList 로 본다) */
  readonly paragraphs: readonly ParagraphEdit[];
  /** 그 쪽의 적용된 가리기 사각형(appliedOn — D35, 줄 정보 요청에 싣는 것과 같은 값). 문단이 없으면 빈 목록이고 쓰지 않는다 */
  readonly redactions: readonly Box[];
}

/**
 * 상태의 쪽 차례에 있는 원본 쪽 가운데 글 또는 그림 편집이 있는 것(쪽 차례대로). 그림 편집 목록은 엔진 꼴 검사(개정 1 — isImageEdit·IMAGE_EDITS_LIMIT·
 * draw 오름차순, delta 유한·비퇴화는 isImageEdit)를 지나야 한다 — 어긋나면 MALFORMED
 */
export function pageEditTargets(state: DocState): PageEditTarget[] {
  if (typeof state.imageEdits !== "object" || state.imageEdits === null) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  if (typeof state.paragraphEdits !== "object" || state.paragraphEdits === null) throw new EngineError("internal", MALFORMED_REQUEST_TEXT); // 5단계 D
  const out: PageEditTarget[] = [];
  for (const page of state.order) {
    const p = Object.hasOwn(state.pages, page) ? state.pages[page] : undefined;
    if (p?.kind !== "source") continue;
    const edits = lineEditsOn(state, page);
    const images = checkImageEdits(imageEditsOn(state, page));
    const paragraphs = checkParagraphEdits(Object.hasOwn(state.paragraphEdits, page) ? state.paragraphEdits[page] : []);
    if (edits.length === 0 && images.length === 0 && paragraphs.length === 0) continue;
    const redactions = paragraphs.length === 0 ? [] : appliedOn(state, page).map((r) => r.rect); // D35
    out.push({ page, source: p.source, index: p.sourceIndex, rotation: p.rotation, edits, images, paragraphs, redactions });
  }
  return out;
}

/** 문단 편집 목록의 꼴(isParagraphEditList·PARAGRAPH_EDITS_LIMIT — 5단계 D). 어긋나면 MALFORMED */
function checkParagraphEdits(v: unknown): readonly ParagraphEdit[] {
  if (!isParagraphEditList(v) || v.length > PARAGRAPH_EDITS_LIMIT) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  return v;
}

/**
 * 쓴 편집 수와 갈래별 곳 수(편집 하나가 두 갈래면 두 수에 모두 든다 — tagCounts 와 같은 세기). "그대로" 편집(새 글 = 원본이고 서식이 없음)은
 * 세지 않는다 — 서식만 편집은 든다. bold(흉내 굵게 — 4단계 B 의 D27)는 판정 갈래를 센다
 */
export interface LineWriteReport { readonly edits: number; readonly erased: number; readonly shifted: number; readonly bold: number;
  readonly imported: number; readonly sameName: number; readonly fallback: number }
export const NO_LINE_WRITES: LineWriteReport = Object.freeze({ edits: 0, erased: 0, shifted: 0, bold: 0, imported: 0, sameName: 0, fallback: 0 });

/** 선반 없이 다시 쓸 때(정규화본 — 원본 그대로인 상태): 글 편집이 있으면 엔진의 잘못 */
export function requireNoLineEdits(state: DocState): LineWriteReport {
  if (hasLineEdits(state) || hasParagraphEdits(state)) throw new EngineError("internal", "글 편집을 쓸 선반이 없습니다");
  return NO_LINE_WRITES;
}

export const refused = (target: LineTarget, line: number, reason: LineRefusal): EngineError =>
  new EngineError("line-edit-refused", "글 편집을 저장할 수 없습니다", { line: { page: target.page, line, reason } });

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/**
 * 꼴은 맞고 글꼴 선택의 갈래(font.tag)만 판정의 글꼴 갈래와 다른 편집(4단계 C G8 — 판정 뒤에 값이 바뀌었다). 판정의 갈래 가운데 하나로
 * font.tag 를 바꾸면 isLineEdit 를 지나는지 본다(글꼴 갈래는 판정에 정확히 하나라 그것만 맞는다)
 */
function tagTampered(e: unknown): boolean {
  if (isLineEdit(e) || typeof e !== "object" || e === null) return false;
  const { font, verdict } = e as { font?: unknown; verdict?: unknown };
  const tags = (verdict as { tags?: unknown } | null | undefined)?.tags;
  // 글꼴 선택 자체는 꼴이 맞아야 한다(세 갈래 가운데 하나) — 그 밖의 어긋남은 화면의 잘못이라 MALFORMED 로 남긴다
  if (!isLineFontChoice(font) || !Array.isArray(tags)) return false;
  return tags.some((tag) => isLineEdit({ ...e, font: { ...font, tag } }));
}

/**
 * 편집 목록의 꼴(값마다 isLineEdit, 줄 번호 오름차순·중복 없음 — 상태의 불변식). 어긋나면 화면이 보낸 상태가 잘못이다(MALFORMED).
 * 글꼴 갈래만 판정과 다른 편집은 검사 6 과 같이 그 줄을 가리켜 거절한다(G8)
 */
function checkEdits(target: LineTarget, edits: readonly LineEdit[]): void {
  const ok = Array.isArray(edits) && edits.length > 0 && edits.every((e, i) => (isLineEdit(e) || tagTampered(e)) && (i === 0 || edits[i - 1]!.line < e.line));
  if (!ok) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  const bad = edits.find(tagTampered);
  if (bad !== undefined) throw refused(target, bad.line, "verify");
}

/** 검사 6: 편집마다 결과가 받아들여졌고 갈래가 편집 값과 같고 글이 접히지 않는다. 어긋난 첫 편집으로 거절(거절이면 그 까닭, 그 밖은 verify) */
function checkOutcomes(target: LineTarget, edits: readonly LineEdit[], result: ApplyResult): void {
  edits.forEach((edit, i) => {
    const o = result.outcomes[i]; // computeLines 는 줄 번호 차례로 계산한다 — edits 도 그 차례(checkEdits)
    if (o === undefined) throw refused(target, edit.line, "verify");
    if (!o.ok) throw refused(target, edit.line, o.reason);
    if (!sameVerdict(o.verdict, edit.verdict)) throw refused(target, edit.line, "verify");
    // 편집 값의 글이 다시 읽으면 접히는 글이면(판정이 남는 글 text 를 따로 준 경우) 기록의 글과 파일의 글이 달라진다 — 화면은 text 를 저장해야 했다(보강 4)
    if (o.text !== undefined) throw refused(target, edit.line, "verify");
  });
}

/** 검사 6(문단 — D25): 문단마다 받아졌고, 그대로가 아니고, 판정이 편집 값과 같다. 어긋난 첫 문단의 첫 줄로 거절(까닭은 verify) */
function checkParagraphs(target: PageEditTarget, outcomes: readonly ParagraphOutcome[]): void {
  target.paragraphs.forEach((p, i) => {
    const o = outcomes[i];
    if (o === undefined || !o.ok || o.unchanged || !sameParagraphVerdict(o.verdict, p.verdict)) throw refused(target, p.lines[0]!, "verify");
  });
}

/** 거절에 쓰는 쪽의 첫 줄: 줄 편집이 있으면 그 첫 줄, 없으면 첫 문단의 첫 줄(5단계 D — 개정 1 M1) */
const firstLine = (target: PageEditTarget): number => target.edits[0]?.line ?? target.paragraphs[0]!.lines[0]!;

/** 줄 정보(화면용): 원본 모형 + 받아들인 편집, 보이는 쪽의 읽는 차례 */
function infoOf(view: PageView, edits: readonly LineEdit[], result: ApplyResult, target: LineTarget, paragraphs?: { readonly target: PageEditTarget; readonly outcomes: readonly ParagraphOutcome[] }): LinePageInfo | null {
  if (view.model === null) return null;
  const info = linePageInfo(view.model, edits.map(toLineInput), result, { rotation: seenRotation(view, target.rotation), annots: view.annots });
  // 5단계 D 과제 15: 줄 정보 요청과 같은 문단 칸(받아진 문단이 없으면 같은 객체 — GC16)
  return paragraphs === undefined ? info : withParagraphInfo(info, paragraphInfos(paragraphs.target.paragraphs.map(toParagraphInput), paragraphs.outcomes));
}

function checkIndex(target: LineTarget, lines: SourceLines): void {
  if (!(Number.isInteger(target.index) && target.index >= 0 && target.index < lines.builder.total)) {
    throw new EngineError("internal", "원본 쪽 번호가 올바르지 않습니다");
  }
}

/** 적용된 가리기 영역 때문에 거절된 문단(D35 — blocked/redacted) */
const redactedOut = (o: ParagraphOutcome | undefined): boolean => o !== undefined && !o.ok && o.reason === "blocked" && o.block === "redacted";

/**
 * 원본 모형에서 그 쪽의 편집을 계산하고 검사 6 을 거친다(문서를 고치지 않는다). target = 실제로 계산한 대상(dropRedacted 로 가려서 거절된 문단을 뺐으면 뺀 대상), null = 다 빼서 쓸 글 편집이 없다.
 * dropRedacted(5단계 D 과제 15 고침 1 — 검토 I1): 가리기 계획(report)·화면 미리보기만 켠다. 가려서 거절된 문단만 빼고 남은 것으로 한 번 더 계산한다
 * (함께 계산하므로 빼면 다른 결과가 달라질 수 있다). 남은 문단은 그대로 엄격히 검사한다. 저장은 끈다(D35 — 치울 때까지 저장 거절)
 */
async function planTarget(target0: PageEditTarget, lines: SourceLines, dropRedacted = false): Promise<{ target: PageEditTarget; view: PageView; result: ApplyResult; added: ReadonlyMap<string, GlyphSubset>; paragraphs: readonly ParagraphOutcome[] } | null> {
  let target = target0;
  if (target.edits.length > 0) checkEdits(target, target.edits); // 5단계 D: 문단만 있는 쪽은 줄 편집 목록이 비어 있다
  checkIndex(target, lines);
  const first = firstLine(target);
  // 서식은 있을 때만 싣는다(toLineInput). 문단은 줄 편집과 함께 계산한다(5단계 D — 문단이 없으면 지금 계산 그대로)
  const compute = (t: PageEditTarget) => computeLines(lines, t.index, t.edits.map(toLineInput), undefined, t.paragraphs.map(toParagraphInput), t.redactions);
  let computed = await compute(target);
  if (dropRedacted && computed.paragraphs.some(redactedOut)) {
    target = { ...target, paragraphs: target.paragraphs.filter((_, i) => !redactedOut(computed.paragraphs[i])) };
    if (target.edits.length === 0 && target.paragraphs.length === 0) return null;
    computed = await compute(target);
  }
  const { view, result, added, paragraphs } = computed;
  // 같은 쪽 객체가 원본 쪽 트리의 두 자리에 있으면 그 잎에 쓸 때 다른 자리 쪽까지 바뀐다(build-pages.ts ownLeaf 는 다시 짜기 때 복제한다).
  // 판정(line-judge)이 먼저 막지만(선반의 PageView.duplicate) 저장·미리보기도 겹 방어로 거절한다
  if (view.duplicate) throw refused(target, first, "blocked"); // 판정(line-judge)과 같은 까닭(과제 10 재검토 Minor B)
  if (view.model === null || result === null) throw refused(target, first, "blocked");
  checkOutcomes(target, target.edits, result);
  checkParagraphs(target, paragraphs);
  return { target, view, result, added, paragraphs };
}

/**
 * 새 글자 조각을 쪽 자원(복제)에 계획의 이름으로 단다(4단계 C 과제 8 — line-glyph-write.ts). 이름이 이미 있으면 글꼴을 고른 첫 편집을 가리켜
 * 거절한다(G6). 돌려주는 값 = 복제로 쪽이 더는 가리키지 않게 된 옛 자원 사전(간접 — 다른 쪽이 안 쓰면 dropUnreached 가 지운다)
 */
function attachAdded(ctx: PDFContext, leaf: PDFDict, target: PageEditTarget, added: ReadonlyMap<string, GlyphSubset>): PDFObject[] {
  if (added.size === 0) return [];
  const old = [...resourceCandidates(ctx, [leaf])];
  const chose = target.edits.find((e) => e.font !== undefined)?.line ?? target.paragraphs.find((p) => p.font !== undefined)?.lines[0];
  if (attachSubsets(ctx, leaf, added) === "name-taken") throw refused(target, chose ?? firstLine(target), "verify");
  return old;
}

/**
 * 그 쪽의 그림 편집 계획(선반 문서 — image-edit-write.ts). 같은 쪽 객체가 원본 쪽 트리의 두 자리면 거절(print — 목록이 고를 수 없게 했다, 판정과 같다).
 * 쪽 회전은 쓰지 않는다(갈기 맞춤은 편집의 fitRotation — 최종 검토 I1). 글 편집이 없는 쪽은 글 모형 없이 duplicate 만 본다(lines.duplicate — 같은 값)
 */
function planImages(target: PageEditTarget, lines: SourceLines, known: PageView | undefined): PageImageWrite {
  if (known?.duplicate ?? lines.duplicate(target.index)) throw imageRefused(target.images[0]!.draw, "print");
  return planPageImageWrite(lines, target.index, target.images);
}

/**
 * 쪽 하나를 쓴 결과. dropped: 이 쪽이 더는 가리키지 않게 된 옛 내용·자원 사전(참조 — 다른 곳이 쓰는지는 부르는 쪽이 문서마다 한 번 본다).
 * changed: 실제로 바꾼 글 편집(받아들여졌고 unchanged 가 아닌 것 — 안내 셈에 쓴다). gone: 지우거나 간 원래 그림 객체(출력 문서의 것 — 문서 전체 이름 정리와
 * dataKept 셈), counts: 쓴 그림 편집 수
 */
export interface PageWriteResult {
  readonly status: "written" | "mismatch";
  readonly info: LinePageInfo | null;
  readonly dropped: PDFObject[];
  readonly changed: readonly LineEdit[];
  readonly gone: readonly GoneImage[];
  readonly counts: Omit<ImageWriteReport, "dataKept">;
}
const NO_COUNTS = Object.freeze({ transformed: 0, removed: 0, replaced: 0 });
const MISMATCH: PageWriteResult = Object.freeze({ status: "mismatch", info: null, dropped: [], changed: [], gone: [], counts: NO_COUNTS });
const EMPTY_WRITE: PageWriteResult = Object.freeze({ status: "written", info: null, dropped: [], changed: [], gone: [], counts: NO_COUNTS });

/**
 * 그 쪽(leaf — 저장이 연 문서나 미리보기의 새 문서 안)에 글·그림 편집을 쓴다. 계산은 선반에서 하고(글: computeLines, 그림: planImageEdits), leaf 의 풀린
 * 내용이 선반 쪽 내용과(글 편집이 있으면 원본 모형의 내용과도) 바이트까지 같을 때만 패치를 옮긴다. 다르면 "mismatch"(아무것도 고치지 않는다).
 * 글 편집 거절은 EngineError("line-edit-refused", …, { line }), 그림 편집 거절·두 패치의 겹침은 EngineError("image-edit-refused", …, { image }).
 * 자원은 내용보다 먼저 단다(새 글자 조각 → 갈기의 새 그림·이름 빼기). shelf: 갈기의 새 그림을 만드는 그 문서의 그림 선반(갈기가 없으면 null 이어도 된다)
 */
export async function writePageEdits(ctx: PDFContext, leaf: PDFDict, target0: PageEditTarget, lines: SourceLines, shelf: ImageShelf | null, dropRedacted = false): Promise<PageWriteResult> {
  checkIndex(target0, lines);
  const text = target0.edits.length > 0 || target0.paragraphs.length > 0 ? await planTarget(target0, lines, dropRedacted) : null;
  const target = text?.target ?? target0; // dropRedacted 로 뺀 문단은 쓰지도, 줄 정보에 달지도 않는다
  const images = target.images.length > 0 ? planImages(target, lines, text?.view) : null;
  if (text === null && images === null) return EMPTY_WRITE; // 가려서 거절된 문단만 있던 쪽(dropRedacted) — 쓸 것이 없다
  const here = readPageContent(ctx, leaf);
  if (here === null || (text !== null && !sameBytes(here.bytes, text.view.model!.content)) || (images !== null && !sameBytes(here.bytes, images.content))) return MISMATCH;
  const patches = images === null ? text!.result.patches : mergePagePatches(text?.result.patches ?? [], images.patches, target.images[0]!.draw);
  const gone = images === null ? [] : goneImages(ctx, leaf, images.goneNames); // 이름을 빼기 전에
  const before = leaf.get(N("Contents"));
  const oldResources: PDFObject[] = text === null ? [] : attachAdded(ctx, leaf, target, text.added); // 내용보다 먼저 — 거절이면 내용을 고치지 않는다
  if (images !== null) oldResources.push(...(await attachPageImages(ctx, leaf, images, shelf)));
  const dropped = [...writePageContent(ctx, leaf, here, patches), ...oldResources];
  if (patches.length > 0 && before instanceof PDFRef && ctx.lookup(before) instanceof PDFArray) dropped.push(before);
  const changed = text === null ? [] : target.edits.filter((_, i) => { const o = text.result.outcomes[i]; return o?.ok === true && !o.unchanged; });
  const info = text === null ? null : infoOf(text.view, target.edits, text.result, target, { target, outcomes: text.paragraphs });
  return { status: "written", info, dropped, changed, gone, counts: images?.counts ?? NO_COUNTS };
}

/** 글 편집만 쓴다(그림 편집 없는 writePageEdits — 4단계 부르는 곳·시험의 꼴) */
export function writeLineEdits(ctx: PDFContext, leaf: PDFDict, target: LineTarget, lines: SourceLines): Promise<PageWriteResult> {
  return writePageEdits(ctx, leaf, { ...target, images: [], paragraphs: [], redactions: [] }, lines, null);
}

/**
 * 그 쪽의 줄 정보(subset 미리보기 — 다시 쓰기 뒤에 원본 모형에서 한 번 더 계산한다. 쪽 모형은 선반의 LRU 에 있다). 글·문단 편집이 없으면 null.
 * 문단 편집도 저장과 같이 함께 계산한다(5단계 D — 줄 정보에는 줄 편집의 지금 모습만 싣는다)
 */
export async function lineInfoFor(shelf: LineShelf, sources: ReadonlyMap<SourceId, OpenedDocument>, state: DocState, page: PageId, dropRedacted = false): Promise<LinePageInfo | null> {
  const target = pageEditTargets(state).find((t) => t.page === page && (t.edits.length > 0 || t.paragraphs.length > 0));
  if (target === undefined) return null;
  const doc = sources.get(target.source);
  if (doc === undefined) throw new EngineError("source-missing", "세션에 없는 원본을 가리킵니다");
  const planned = await planTarget(target, await shelf.of(target.source, doc), dropRedacted);
  return planned === null ? null : infoOf(planned.view, target.edits, planned.result, target, { target: planned.target, outcomes: planned.paragraphs });
}

/** 문서마다 한 번: 옛 내용 가운데 그 문서의 어느 객체(쪽 /Contents·폼·다른 배열 등)도 더는 가리키지 않는 것을 지운다(build-orphans.ts) */
export function dropUnreached(ctx: PDFContext, dropped: readonly PDFObject[]): number {
  return dropOrphanedResources(ctx, new Set(dropped.filter((o): o is PDFRef => o instanceof PDFRef)));
}

/** 갈래 → 보고 칸(same-name 만 칸 이름이 다르다) */
const REPORT_KEY = {
  erased: "erased", shifted: "shifted", bold: "bold", imported: "imported", "same-name": "sameName", fallback: "fallback",
} as const satisfies Record<LineTag, keyof LineWriteReport>;

export function countLineEdits(report: { -readonly [K in keyof LineWriteReport]: number }, edits: readonly LineEdit[]): void {
  report.edits += edits.length;
  for (const e of edits) for (const t of LINE_TAGS) if (e.verdict.tags.includes(t)) report[REPORT_KEY[t]] += 1;
}
