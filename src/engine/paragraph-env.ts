// 문단 판정의 재료(겹침 장애물·가린 줄)와 줄 요청 쪽 도우미(5단계 D 과제 9 — 계획 D18·D35, GC19). computeLines(line-requests.ts)가 문단이 있을 때만 쓴다.
import type { Box } from "../core/coords.ts";
import type { GlyphNeed } from "../core/line-info.ts";
import { ContentSyntaxError } from "./content-tokens.ts";
import { ClipDepthError } from "./image-draw-clip.ts";
import { readImagePage } from "./image-draw-page.ts";
import type { ImagePageSource } from "./image-edit-plan.ts";
import type { PageView, SourceLines } from "./line-shelf.ts";
import type { ParagraphOutcome } from "./paragraph-apply.ts";
import { scanBoxes } from "./paragraph-grow.ts";
import type { ParagraphInput, PlanEnv } from "./paragraph-plan.ts";
import { redactedOn } from "./redact-lines.ts";
import { scanPage, type ScanItem } from "./redact-scan.ts";

/** 쪽 내용 훑기. 내용 문법이 깨졌거나 q 중첩이 너무 깊으면(image-draw-page.ts 의 listOnPage 가 잡는 둘) unreadable */
export function safeScan(page: ImagePageSource): readonly ScanItem[] | "unreadable" {
  try {
    return scanPage(page.ctx, page.content, page.resources);
  } catch (e) {
    if (e instanceof ContentSyntaxError || e instanceof ClipDepthError) return "unreadable";
    throw e;
  }
}

/**
 * 겹침 판정의 재료: 그 쪽을 훑은 칠·그림·폼 상자(읽지 못하면 빈 목록 — 겹침을 알리지 못할 뿐 쓰기는 같다)와 주석 상자, 적용된 가리기 사각형(쪽 공간)에
 * 걸친 줄 번호와 사용자 공간 영역(D35 — 줄 정보의 redacted 와 같은 판정). view.model 이 있어야 한다(부르는 쪽이 본다)
 */
export function planEnvOf(lines: SourceLines, index: number, view: PageView, redactions: readonly Box[]): PlanEnv {
  const page = readImagePage(lines, index);
  const items = page === null ? "unreadable" : safeScan(page);
  const gone = redactedOn(lines, index, view.model!, redactions);
  const boxes = items === "unreadable" ? { paint: [], shapes: [] } : scanBoxes(items);
  return { paint: boxes.paint, shapes: boxes.shapes, annots: view.annots, redacted: gone.lines, areas: gone.areas };
}
export const NO_ENV: PlanEnv = Object.freeze({ paint: [], annots: [] });

/** glyph-missing 으로 거절된 문단에 그 문단의 needs(열쇠 = 첫 줄)를 단다 — 줄 편집의 withNeeds 와 같은 규칙: 판정의 글자가 needs 에 있을 때만 */
export function withParagraphNeeds(outcomes: readonly ParagraphOutcome[], inputs: readonly ParagraphInput[], needs: ReadonlyMap<number, readonly GlyphNeed[]>): ParagraphOutcome[] {
  return outcomes.map((o, i) => {
    const n = needs.get(inputs[i]!.lines[0]!);
    return !o.ok && o.reason === "glyph-missing" && o.char !== undefined && n !== undefined && n.some((x) => x.chars.includes(o.char!)) ? { ...o, needs: n } : o;
  });
}
