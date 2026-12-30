// 남은 곳 찾기(스펙 6.5 — 5단계 B3 과제 6, 고침 1) — build-remnant.ts 와 무관. 같은 그림의 다른 그리기(계획 D11).
// 대상 = B2 가 그리기를 지우거나 다시 쓴 원래 그림 스트림(GoneImage.stream — withDependents 로 마스크·대체 그림이 이미 든다) 가운데 결과 문서에서 닿는 것.
// 결과 쪽(rebuilt.kept 의 잎) 하나에서:
//  - 쪽 수준 그리기(listImageDraws — 순번·CTM 규칙이 B2 와 한 곳)가 대상을 그리면 그 자리 = 그리기 행렬의 단위 정사각형 상의 경계 상자를 쪽 상자
//    (pageGeometry — CropBox∩MediaBox)와 교집합으로 자른 것(판정 R2). 클립은 보지 않는다(보이는 부분보다 넓게). 변이 REDACT_MIN_SIZE 보다 얇으면
//    가운데를 두고 넓히되 쪽 상자 안으로 민다. 꼭짓점이 유한하지 않거나, 교집합이 비거나(쪽 밖 그리기), 쪽 공간 사각형이 정규형(isNormalRect —
//    워커 경계 거르기의 조건)이 아니면 자리 대신 셈(unlocated). 그래서 hits.rects 는 늘 정규형이다.
//  - 퇴화 행렬·모르는 CTM(image-draws.ts 의 0 행렬)의 그리기도 셈으로.
//  - "too-many" 쪽은 자리를 정하지 않고 쪽 수준 대상 그리기 수(drawSpans — 상한 없는 같은 걸음)를 센다.
//  - 폼·Type3 글리프·타일 무늬·소프트 마스크 그룹 안, 대상을 마스크로 쓰는 그림, 주석 모양 안은 셈만(remnant-image-forms.ts — 판정 R1, 검토 I2·M2).
//  - 쪽 내용을 읽지 못하면(내용 없음·풀기 실패·문법 오류·q 중첩 초과) 쪽 /XObject 의 대상 이름 수, 그것이 0 이어도 자원 그래프로 대상에 닿으면 1(GC17).
import type { PDFDict, PDFDocument, PDFStream, PDFContext } from "@cantoo/pdf-lib";
import type { Box, Matrix } from "../core/coords.ts";
import type { PageId } from "../core/doc-state.ts";
import { classifyMatrix, quadOf } from "../core/image-matrix.ts";
import { boundsOf } from "../core/redact-geometry.ts";
import type { RemnantPageHits } from "../core/remnant-report.ts";
import { pageResources, subdict } from "./build-resource-graph.ts";
import { drawSpans, listImageDraws } from "./image-draws.ts";
import { pageGeometry } from "./page-geometry.ts";
import { readPageContent } from "./page-content.ts";
import { N } from "./pdf-name.ts";
import { appearanceImageDraws, formImageDraws } from "./remnant-image-forms.ts";
import { reachesTarget, targetNames } from "./remnant-image-reach.ts";
import type { PageRoom } from "../core/redact-fresh-rects.ts";
import { boxHits } from "./remnant-page-hits.ts";
import { placeHitRect } from "./remnant-rect.ts";

/**
 * 그리기 행렬 m 의 자리(쪽 공간 — 단위 정사각형 상의 경계 상자를 쪽 상자로 자르고 넓힘). 정규형 자리를 낼 수 없으면 null.
 * 자르기·넓힘은 글의 걸린 곳과 같은 한 곳(remnant-rect.ts placeHitRect — 과제 14 고침 1)이다
 */
const drawBox = (m: Matrix, box: Box): Box | null => placeHitRect(boundsOf(quadOf(m)), box);

/** 쪽 수준 그리기의 자리들과 자리를 정하지 못한 대상 그리기 수. 쪽 내용의 문법 오류·q 중첩 초과는 던진다 */
function pageLevel(ctx: PDFContext, content: Uint8Array, resources: PDFDict | undefined, targets: ReadonlySet<PDFStream>, pageBox: Box): { boxes: Box[]; unlocated: number } {
  const draws = listImageDraws(ctx, content, resources);
  if (draws === "too-many") return { boxes: [], unlocated: drawSpans(ctx, content, resources).filter((s) => targets.has(s.stream)).length };
  const xobjects = subdict(ctx, resources, "XObject");
  const boxes: Box[] = [];
  let unlocated = 0;
  for (const d of draws) {
    const stream = ctx.lookup(xobjects?.get(N(d.name))); // 목록이 그림으로 푼 그 이름(image-draws.ts imageTarget 과 같은 찾기)
    if (!targets.has(stream as PDFStream)) continue;
    const at = classifyMatrix(d.ctm) === "degenerate" ? null : drawBox(d.ctm, pageBox);
    if (at === null) unlocated++;
    else boxes.push(at);
  }
  return { boxes, unlocated };
}

/** 쪽 내용을 읽지 못한 쪽의 셈: 쪽 /XObject 의 대상 이름 수, 0 이면 자원 그래프로 대상에 닿을 때 1 */
const unreadCount = (ctx: PDFContext, resources: PDFDict | undefined, targets: ReadonlySet<PDFStream>): number =>
  targetNames(ctx, resources, targets) || (reachesTarget(ctx, resources, targets) ? 1 : 0);

/**
 * 결과 쪽 잎 leaf(쪽 번호 page)에서 targets 를 그리는 다른 그리기: 쪽 수준 그리기의 자리(hits — 쪽 공간·정규형, room 까지 싣고 넘으면 capped)와
 * 자리를 정하지 못한 그리기 수(unlocated — 폼·글리프·무늬·그룹·주석 모양 안, 대상을 마스크로 쓰는 그림, "too-many"·퇴화 행렬·쪽 밖, 읽지 못한 쪽 내용)
 */
export function imageDrawHits(pdf: PDFDocument, leaf: PDFDict, page: PageId, targets: ReadonlySet<PDFStream>, room: number | PageRoom): { hits: RemnantPageHits; unlocated: number } {
  const ctx = pdf.context;
  const pageBox = pageGeometry(leaf).box;
  const none = boxHits([], page, room);
  if (targets.size === 0) return { hits: none, unlocated: 0 };
  const resources = pageResources(ctx, leaf);
  const inAppearances = appearanceImageDraws(ctx, leaf, resources, targets);
  const content = readPageContent(ctx, leaf);
  if (content === null) return { hits: none, unlocated: inAppearances + unreadCount(ctx, resources, targets) };
  try {
    const at = pageLevel(ctx, content.bytes, resources, targets, pageBox);
    const inside = formImageDraws(ctx, content.bytes, resources, targets);
    return { hits: boxHits(at.boxes, page, room), unlocated: at.unlocated + inside + inAppearances };
  } catch {
    return { hits: none, unlocated: inAppearances + unreadCount(ctx, resources, targets) };
  }
}
