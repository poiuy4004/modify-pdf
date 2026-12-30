// src/engine/paragraph-room.ts
// 다시 나눈 줄을 놓을 자리의 판정(5단계 D — 스펙 8.2, 계획 D17·D18·D32·D34·D37). planParagraph 가 줄을 놓은 뒤 이 차례로 본다:
// 늘어난 줄이 쪽 상자 밖(page-end) → 늘어난 줄이 문단 밖 글과 같은 기준선(collides) → 원래 줄 자리에 찍는 줄이 그런 글과 같은 기준선(overprint) →
// 찍는 줄의 판정 상자가 클립 밖(clipped) → 늘어난 줄과 문단 밖 장애물의 겹침(알림 — 거절이 아니다).
// 거절은 모두 줄 번호를 싣지 않는다(문단 전체의 자리 문제 — D37 의 "line 은 원본 줄 번호"를 어기지 않도록 아예 싣지 않는다).
import type { ImageClip } from "../core/image-draw-info.ts";
import type { Box4 } from "../core/paragraph-info.ts";
import { PARAGRAPH_CLIP_TOL_PT } from "../core/paragraph-limits.ts";
import type { PageModel } from "./line-apply.ts";
import { lineBoxAt, unionBox } from "./paragraph-box.ts";
import { clipAt, rowInClip } from "./paragraph-clip.ts";
import { beyondPage, collides, obstaclesOf, overlapsOf } from "./paragraph-grow.ts";
import type { ParagraphShape } from "./paragraph-shape.ts";
import type { StampRow } from "./paragraph-stamp.ts";

export type RoomRefusal = "page-end" | "collides" | "overprint" | "clipped";
export type RoomResult = { readonly ok: true; readonly grown: number; readonly overlaps: readonly Box4[] } | { readonly ok: false; readonly reason: RoomRefusal };
/** 놓은 줄: 찍는 줄(바뀐 원래 줄 + 늘어난 줄 — 늘어난 줄은 언제나 뒤쪽), 다시 나눈 줄마다의 판정 상자(위 → 아래) */
export interface RoomRows { readonly rows: readonly StampRow[]; readonly boxes: readonly Box4[] }

/**
 * D34: 찍는 줄의 판정 상자는 네 변 모두 클립 사각형 안이어야 한다. 세로는 원래 문단 줄 상자가 이미 나가 있던 만큼만 넓히고 가로는 넓히지 않는다.
 * 사각형이 아닌(또는 읽지 못한) 클립이면 줄 수가 느는 편집만 막는다 — 원래 줄이 보이던 자리 안에서는 받는다(알려진 한계 — 위험 15)
 */
function clipRefuses(shape: ParagraphShape, clip: ImageClip, rowBoxes: readonly Box4[], grown: number): boolean {
  if (clip.kind === "complex") return grown > 0;
  if (clip.kind === "none") return false;
  const own = unionBox(shape.geoms.map((g) => g.line.box));
  const room: Box4 = [clip.box[0], Math.min(clip.box[1], own[1]), clip.box[2], Math.max(clip.box[3], own[3])];
  return rowBoxes.some((b) => !rowInClip(room, b, PARAGRAPH_CLIP_TOL_PT));
}

export function roomFor(model: PageModel, shape: ParagraphShape, placed: RoomRows, env: { readonly paint: readonly Box4[]; readonly annots: readonly Box4[]; readonly shapes?: readonly Box4[] }): RoomResult {
  const no = (reason: RoomRefusal): RoomResult => ({ ok: false, reason });
  const grownBoxes = placed.boxes.slice(shape.geoms.length);
  if (grownBoxes.some((b) => beyondPage(b, model.deps.bounds))) return no("page-end");
  const spans = placed.rows.map((r) => ({ x: r.x, y: r.y, width: r.line.width })); // 찍는 줄 전부
  if (collides(model, shape, spans.slice(spans.length - grownBoxes.length))) return no("collides"); // D32
  if (collides(model, shape, spans)) return no("overprint"); // D37 — 원래 줄 자리에 찍는 줄이 같은 기준선의 문단 밖 글과 닿는다
  // 본뜬 글자 자리의 클립 = 도장이 물려받는 클립: 도장은 마지막 줄 블록의 ET 뒤(같은 q 안)에 놓이고, 줄마다 클립 세대가 같아야 문단이 선다(shapeOf)
  const show = model.read.shows[shape.base.show];
  const clip: ImageClip = show === undefined ? { kind: "complex" } : clipAt(model.content, show.start);
  const rowBoxes = placed.rows.map((r) => lineBoxAt(r.x, r.y, r.line.width, shape.base.sizePt));
  if (clipRefuses(shape, clip, rowBoxes, grownBoxes.length)) return no("clipped");
  const overlaps = grownBoxes.length === 0 ? [] : overlapsOf(grownBoxes, obstaclesOf(model, shape, env.paint, env.annots, env.shapes));
  return { ok: true, grown: grownBoxes.length, overlaps };
}
