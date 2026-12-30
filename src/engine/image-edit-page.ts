// 요청에 실린 그림 편집의 꼴 검사와 쪽 하나의 그림 편집 계획(5단계 A 과제 3 — 계획 D10·D12, 개정 1 D2′·D12′).
// 판정(image-judge — image-requests.ts)과 글 판정 요청(line-requests.ts·line-replace.ts — 그 쪽 그림 패치와 겹치는 글 편집 거절)이 함께 쓴다.
// 줄 요청이 import 하므로 line-requests.ts 를 import 하지 않는다(값 순환을 피한다 — 모양 오류는 errors.ts 의 글을 그대로 쓴다).
import type { ImageDrawInfo, ImageRefusal } from "../core/image-draw-info.ts";
import { isImageEdit, type ImageEdit } from "../core/image-edits.ts";
import { IMAGE_EDITS_LIMIT } from "../core/image-edit-limits.ts";
import { EngineError, MALFORMED_REQUEST_TEXT } from "./errors.ts";
import { listOnPage, readImagePage } from "./image-draw-page.ts";
import { planImageEdits, type ImagePageSource, type ImagePlan } from "./image-edit-plan.ts";
import type { Patch } from "./line-patch.ts";
import type { SourceLines } from "./line-shelf.ts";

/** 한 쪽의 그림 편집 목록 꼴: 배열, IMAGE_EDITS_LIMIT 이하, 값마다 isImageEdit(정규형), draw 오름차순·중복 없음. 어긋나면 MALFORMED */
export function checkImageEdits(v: unknown): readonly ImageEdit[] {
  const ok = Array.isArray(v) && v.length <= IMAGE_EDITS_LIMIT && (v as unknown[]).every((e, i) => isImageEdit(e) && (i === 0 || (v[i - 1] as ImageEdit).draw < e.draw));
  if (!ok) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  return v as readonly ImageEdit[];
}

/** 쪽 하나의 계획: 받으면 계획과 그 쪽 원천·목록, 거절이면 까닭과 그 편집의 draw(쪽을 읽지 못하면 print — 목록이 그 쪽을 고를 수 없게 했다) */
export type PageImagePlan =
  | { readonly ok: true; readonly plan: ImagePlan; readonly page: ImagePageSource; readonly draws: readonly ImageDrawInfo[] }
  | { readonly ok: false; readonly refused: ImageRefusal; readonly draw: number };

/** 선반 문서의 쪽 index 에서 그림 편집을 계획한다. 쪽 회전은 받지 않는다 — 갈기 맞춤은 편집의 fitRotation 으로 고정한다(최종 검토 I1) */
export function planPageImages(lines: SourceLines, index: number, edits: readonly ImageEdit[]): PageImagePlan {
  const first = edits[0]?.draw ?? 0;
  const page = readImagePage(lines, index);
  const list = page === null ? null : listOnPage(page);
  if (page === null || list === null || list.block !== undefined) return { ok: false, refused: list?.block === "too-many" ? "too-many" : "print", draw: first };
  const plan = planImageEdits(page, list.draws, edits);
  return "refused" in plan ? { ok: false, refused: plan.refused, draw: plan.draw } : { ok: true, plan, page, draws: list.draws };
}

/**
 * 글 판정 요청에 실린 그 쪽 그림 편집(images — 없으면 빈 목록)의 패치(D12′). 패치는 쪽 회전에 달리지 않는다(갈기 맞춤은 편집의 fitRotation — 최종 검토 I1)
 * 그래서 판정(image-judge)·저장과 같은 패치로 겹침을 본다. 계획이 거절되면 빈 목록 — 그 그림 편집은 저장·판정에서 따로 거절된다(겹침을 볼 패치가 없다)
 */
export function imagePatchesFor(lines: SourceLines, index: number, images: readonly ImageEdit[]): readonly Patch[] {
  if (images.length === 0) return [];
  const planned = planPageImages(lines, index, images);
  return planned.ok ? planned.plan.patches : [];
}
