// 세션의 그림 요청(5단계 A): 목록(image-draws — 과제 2, 계획 D9, 개정 1 D2′)과 판정(image-judge — 과제 3, 계획 D10, 개정 1 D10′).
// 목록·계획은 선반의 읽기 전용 문서(lines.doc)의 쪽 잎·자원·내용에서 셈한다 — 글 모형(PageModel)에 기대지 않으므로 글꼴이 깨져 모형이 없는 쪽도 그림은 다룬다.
// duplicate 판정만 선반에서 본다(lines.duplicate — PageView.duplicate 와 같은 값을 글 모형 없이). 판정은 쓰기 길(planImageEdits)을 그대로 돌려 지문·능력·클립을 보고, 그 쪽 글 편집의 패치(computeLines — 저장과 같은 계산)와
// 겹치면 line-overlap, 받으면 target 이 지우기·갈기일 때만 그 그림 객체가 이 편집 뒤에도 다른 곳에서 그려지는지 센다(sharedElsewhere — image-draw-uses.ts).
import { PDFName, PDFStream, type PDFDict } from "@cantoo/pdf-lib";
import type { ImageDrawList } from "../core/image-draw-info.ts";
import type { ImageEdit } from "../core/image-edits.ts";
import { subdict } from "./build-resource-graph.ts";
import { pageImageDraws } from "./image-draw-page.ts";
import { isDrawnElsewhere } from "./image-draw-uses.ts";
import { checkImageEdits, planPageImages, type PageImagePlan } from "./image-edit-page.ts";
import { patchesClash } from "./image-edit-overlap.ts";
import { checkEdits, computeLines, isIndex, isRecord, linesOf, malformed, optionalImages } from "./line-requests.ts";
import { optionalRedactions, userAreas } from "./redact-areas.ts";
import { optionalParagraphs } from "./paragraph-request-shape.ts";
import { redactDraws } from "./redact-draws.ts";
import type { SourceLines } from "./line-shelf.ts";
import type { EngineRequest, ImageJudgeResult } from "./protocol.ts";
import type { Held, SessionReply } from "./session.ts";

export { pageImageDraws } from "./image-draw-page.ts";

export async function runImageDraws(held: Held, req: Extract<EngineRequest, { type: "image-draws" }>): Promise<SessionReply> {
  const redactions = optionalRedactions(req.redactions);
  const images = optionalImages(req.images);
  const lines = await linesOf(held, req, true);
  // 쪽 까닭만 본다 — 그 쪽의 글 모형(lines.page)을 만들지 않는다(스펙 9.2 성능 후속: 글이 무거운 쪽에서 목록 시간의 대부분이었다).
  // 5단계 B1(D28): 지금 자리가 적용 영역에 걸친 그리기는 redacted(영역이 없으면 그대로)
  const result: ImageDrawList = lines.duplicate(req.index)
    ? { draws: [], block: "duplicate-page" }
    : redactDraws(pageImageDraws(lines, req.index), images, userAreas(lines, req.index, redactions));
  return { response: { id: req.id, ok: true, type: "image-draws", result }, transfer: [] };
}

type JudgeReq = Extract<EngineRequest, { type: "image-judge" }>;
interface OtherPage { readonly index: number; readonly images: readonly ImageEdit[] }

/** 다른 쪽 그림 편집 목록과 쪽 차례의 꼴(쪽 번호는 0 이상 정수 — 범위는 선반을 연 뒤 본다). 어긋나면 MALFORMED */
function checkPlaces(others: unknown, order: unknown): { others: readonly OtherPage[]; order: readonly number[] } {
  if (!Array.isArray(others) || !Array.isArray(order) || !order.every(isIndex)) throw malformed();
  const list = (others as unknown[]).map((o): OtherPage => {
    if (!isRecord(o) || !isIndex(o["index"])) throw malformed();
    return { index: o["index"], images: checkImageEdits(o["images"]) };
  });
  return { others: list, order: order as readonly number[] };
}

/** 요청 모양: 글 편집·그림 편집·target(그림 편집 가운데 하나의 draw)·다른 쪽·쪽 차례 */
function checkJudge(req: JudgeReq) {
  const edits = checkEdits(req.lines);
  const images = checkImageEdits(req.images);
  const target = isIndex(req.target) ? images.find((e) => e.draw === req.target) : undefined;
  if (target === undefined) throw malformed();
  // 5단계 D 과제 10(개정 2 F4): 그 쪽의 문단 편집·적용된 가리기 영역(없으면 빈 목록 — 지금과 같다)
  return { edits, images, target, ...checkPlaces(req.others, req.order), paragraphs: optionalParagraphs(req.paragraphs), redactions: optionalRedactions(req.redactions) };
}

/** 지운·간 그리기 순번(상태의 그림 편집 — D10′: 남은 그리기에서 뺀다) */
const goneDraws = (images: readonly ImageEdit[]): Set<number> => new Set(images.filter((e) => e.removed === true || e.replacement !== undefined).map((e) => e.draw));

/** target 그림 객체가 상태를 저장한 결과에서 이 편집 뒤에도 그려지는가(D10′ — order 의 쪽만, 지운·간 그리기는 빼고) */
function sharedElsewhere(lines: SourceLines, page: Extract<PageImagePlan, { ok: true }>, index: number, target: ImageEdit, images: readonly ImageEdit[], others: readonly OtherPage[], order: readonly number[]): boolean {
  const ctx = page.page.ctx;
  const stream = ctx.lookup(subdict(ctx, page.page.resources, "XObject")?.get(PDFName.of(page.draws[target.draw]!.name)));
  if (!(stream instanceof PDFStream)) return true; // 목록이 그림으로 풀었으므로 일어나지 않는다 — 모르면 남았다고 본다
  const skipOf = (i: number): Set<number> => goneDraws(i === index ? images : (others.find((o) => o.index === i)?.images ?? []));
  const pages: { leaf: PDFDict; skip: Set<number> }[] = [...new Set(order)].map((i) => ({ leaf: lines.doc.getPage(i).node, skip: skipOf(i) }));
  return isDrawnElsewhere(ctx, stream, pages);
}

export async function runImageJudge(held: Held, req: JudgeReq): Promise<SessionReply> {
  const { edits, images, target, others, order, paragraphs, redactions } = checkJudge(req);
  const lines = await linesOf(held, req, true);
  if ([...order, ...others.map((o) => o.index)].some((i) => i >= lines.builder.total)) throw malformed();
  const reply = (result: ImageJudgeResult): SessionReply => ({ response: { id: req.id, ok: true, type: "image-judge", result }, transfer: [] });
  // 같은 쪽 객체가 두 자리인 쪽은 목록이 고를 수 없게 했다(duplicate-page) — 그 쪽의 편집은 그리기를 가리킬 수 없다
  if (lines.duplicate(req.index)) return reply({ ok: false, why: "print" }); // 글 모형 없이(목록과 같다) — 글 편집이 있으면 computeLines 가 만든다
  const page = planPageImages(lines, req.index, images);
  if (!page.ok) return reply({ ok: false, why: page.refused });
  if (edits.length > 0 || paragraphs.length > 0) {
    // 저장과 같은 계산 — 받아진 편집(문단의 지우기·도장 포함)의 패치만 든다. 가린 문단은 blocked 로 빠진다(D35)
    const { result } = await computeLines(lines, req.index, edits, undefined, paragraphs, redactions);
    if (result !== null && patchesClash(result.patches, page.plan.patches)) return reply({ ok: false, why: "line-overlap" });
  }
  const gone = target.removed === true || target.replacement !== undefined;
  return reply({ ok: true, sharedElsewhere: gone && sharedElsewhere(lines, page, req.index, target, images, others, order) });
}
