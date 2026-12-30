// 선반의 쪽 하나 → 두 걸음 계획의 쪽 정보(4단계 C 과제 7 — GlyphPage): 조각 열쇠(D4 — 원본 번호·쪽 번호를 묶은 slotOf)와 그 쪽의 지금 /Font
// 자원 이름(D8 — 상속 포함, pageResources 로 읽고 decodeText). 저장(과제 8)도 같은 쪽 자원의 복제를 보므로 같은 이름 집합이다.
import { pageResources, subdict } from "./build-resource-graph.ts";
import { slotOf } from "./line-font-sample-slot.ts";
import type { GlyphPage } from "./line-glyph-plan.ts";
import type { SourceLines } from "./line-shelf.ts";

export function glyphPage(lines: SourceLines, index: number): GlyphPage {
  const ctx = lines.doc.context;
  const fonts = subdict(ctx, pageResources(ctx, lines.doc.getPage(index).node), "Font");
  return {
    slot: (font, name) => slotOf(lines.sourceId, font, index, name),
    names: new Set(fonts === undefined ? [] : fonts.keys().map((k) => k.decodeText())),
  };
}
