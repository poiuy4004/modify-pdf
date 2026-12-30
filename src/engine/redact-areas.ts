// 편집 요청이 싣는 적용 가리기 영역(5단계 B1 과제 8 — 계획 D25′·D28, 개정 1 M2): 줄 정보·바꾸기·그림 목록 요청의 선택 필드 redactions 의 꼴 검사와
// 쪽 공간 → 사용자 공간 바꾸기. 화면은 상태에 저장된 그대로(상자 원점 기준 쪽 공간)를 보내고, 바꾸기는 엔진의 이 한 곳에서 선반 쪽의
// pageGeometry(leaf).box 로 한다(redact-write.ts redactTargets 와 같은 규칙 — 쪽 공간 + 상자 왼쪽 아래 = 사용자 공간).
import type { Box } from "../core/coords.ts";
import { pageRectToUser } from "../core/redact-geometry.ts";
import { REDACT_AREAS_PER_PAGE } from "../core/redact-limits.ts";
import { isNormalRect } from "../core/redactions.ts";
import { EngineError, MALFORMED_REQUEST_TEXT } from "./errors.ts";
import type { SourceLines } from "./line-shelf.ts";
import { pageGeometry } from "./page-geometry.ts";

/** 선택 필드 redactions: 없으면 빈 목록, 있으면 REDACT_AREAS_PER_PAGE 이하의 정규형 사각형(상태의 영역과 같은 꼴 — isNormalRect) 배열. 어긋나면 MALFORMED */
export function optionalRedactions(v: unknown): readonly Box[] {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > REDACT_AREAS_PER_PAGE || !v.every(isNormalRect)) throw new EngineError("internal", MALFORMED_REQUEST_TEXT);
  return v as readonly Box[];
}

/** 선반 문서의 쪽 index 의 영역들(쪽 공간)을 사용자 공간으로. 빈 목록이면 쪽을 보지 않는다 */
export function userAreas(lines: SourceLines, index: number, rects: readonly Box[]): Box[] {
  if (rects.length === 0) return [];
  const { box } = pageGeometry(lines.doc.getPage(index).node);
  return rects.map((r) => pageRectToUser(r, box));
}
