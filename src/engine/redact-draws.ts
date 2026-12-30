// 가린 그림(5단계 B1 과제 8 — 계획 D28, 개정 1 I12): 지금 자리가 적용 영역(사용자 공간)에 걸친 원래 그림 그리기는 그림 편집으로 아무것도 할 수 없다
// (옮겨서 가리기 밖으로 되살리는 길을 막는다). 지금 자리 = 그 그리기의 그림 편집을 넣은 결과 행렬(effectiveMatrix — 화면·저장과 같은 셈)의 사각형:
// 가리기는 그림 편집을 쓴 뒤의 내용에서 그림을 지우므로(build.ts — 편집 다음 가리기) 옮겨 들어온 그림이 가려지고, 옮겨 나간 그림은 가려지지 않는다.
// 지운 그림도 그 자리로 본다(되돌리면 다시 그 자리에 그려진다). 걸침 판정은 가리기의 그림 판정(redact-page-judge.ts pickImages)과 같은 경계 상자·닫힌 겹침.
// 행렬을 모르거나 퇴화한 그리기(목록이 0 행렬을 싣는다)는 어디에 그려지는지 모르므로 영역이 하나라도 있으면 막는다(더 막는 쪽이 안전).
import type { Box } from "../core/coords.ts";
import type { ImageAbilities, ImageDrawInfo, ImageDrawList } from "../core/image-draw-info.ts";
import type { ImageEdit } from "../core/image-edits.ts";
import { classifyMatrix, effectiveMatrix, quadOf } from "../core/image-matrix.ts";
import { boundsOf, boxesOverlap } from "../core/redact-geometry.ts";
import { safeBox } from "./redact-page-judge.ts";

const REDACTED: ImageAbilities = Object.freeze({ transform: "none", remove: false, replace: false, why: "redacted" });

/** 그리기의 지금 자리가 영역 가운데 하나에 걸치는가(편집은 draw·지문이 맞을 때만 넣는다 — 맞지 않는 편집은 저장이 거절한다) */
function crosses(d: ImageDrawInfo, edits: readonly ImageEdit[], areas: readonly Box[]): boolean {
  if (classifyMatrix(d.ctm) === "degenerate") return true;
  const edit = edits.find((e) => e.draw === d.draw && e.print === d.print);
  const box = safeBox(boundsOf(quadOf(effectiveMatrix(d.ctm, edit))));
  return areas.some((a) => boxesOverlap(box, a));
}

/** 목록의 가린 그리기를 막는다. 영역이 없거나 걸친 그리기가 없으면 list 그대로(같은 객체) */
export function redactDraws(list: ImageDrawList, edits: readonly ImageEdit[], areas: readonly Box[]): ImageDrawList {
  if (areas.length === 0 || list.draws.length === 0) return list;
  const hit = list.draws.map((d) => crosses(d, edits, areas));
  if (!hit.includes(true)) return list;
  return { ...list, draws: list.draws.map((d, i) => (hit[i] ? { ...d, abilities: REDACTED } : d)) };
}
