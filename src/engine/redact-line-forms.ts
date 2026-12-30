// 줄 정보·바꾸기·미리보기 요청의 폼 안 글자 판정(5단계 B2 과제 8b — 8a 검토 연결 1·M2). 가리기 계획은 폼 안 글자를 폼 호출 읽기의
// 행렬로 보므로(redact-form-plan.ts), 가린 줄도 같은 판정(formGlyphJudges)으로 막아야 "줄이 가려졌다"와 "가리기가 지운다"가 어긋나지 않는다.
// 판정은 **원본** 내용(선반 쪽 모형 — 편집 전)과 원래 쪽 자원으로 만든다(가리기 계획이 읽는 것과 같다). 계획이 그 폼 글자를 판정하지 못하는 경우
// (쪽 막힘·호출 수 상한 form-limit·풀지 못한 폼·짝 어긋남)는 "unknown" — 폼 안 글자가 든 줄을 영역이 쪽과 겹치기만 해도 막는다(더 막는 쪽).
import type { Box } from "../core/coords.ts";
import { pageResources } from "./build-resource-graph.ts";
import type { PageModel } from "./line-apply.ts";
import type { SourceLines } from "./line-shelf.ts";
import { formGlyphJudges } from "./redact-form-glyphs.ts";
import { readFormCalls } from "./redact-form-read.ts";
import { pickGlyphs } from "./redact-glyphs.ts";
import type { FormGlyphJudges } from "./redact-lines.ts";
import { scanPage } from "./redact-scan.ts";

/**
 * 선반 쪽 index 의 원본 모형(model)에서 폼 안 글자 k → 판정, 또는 "unknown". 영역이 없거나 폼 안 글자가 없으면 빈 판정(계산하지 않는다 —
 * 폼 안 글자가 없으면 판정을 볼 일이 없다)
 */
export function formJudgesOf(lines: SourceLines, index: number, model: PageModel, areas: readonly Box[]): FormGlyphJudges {
  if (areas.length === 0 || !model.read.glyphs.some((g) => g.inForm || g.show < 0)) return new Map();
  const ctx = lines.doc.context;
  const resources = pageResources(ctx, lines.doc.getPage(index).node);
  const items = scanPage(ctx, model.content, resources);
  if (items === "unreadable") return "unknown";
  // 계획(redact-survey.ts surveyPage)과 같은 쪽 막힘 판정 — 쪽이 막히면 계획도 폼 글자를 판정하지 않는다
  if (pickGlyphs(model.read, []).pageBlocked !== null) return "unknown";
  const tree = readFormCalls(ctx, model.content, resources, model.deps.res, items);
  if (!("calls" in tree)) return "unknown";
  return formGlyphJudges(model.read, tree.calls) ?? "unknown";
}
