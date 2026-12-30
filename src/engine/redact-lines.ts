// 가린 줄(5단계 B1 과제 8 — 계획 D25′, 개정 1 C2·I11): 적용 영역(사용자 공간)에 걸친 줄을 줄 정보에서 막는다 — block "redacted", text "".
// 걸침 판정은 가리기와 **같은** 글자 판정 상자(redact-glyphs.ts judgeOf·glyphHits, 행렬은 GlyphFrames.inkFrame)로 해서 "줄이 영역에 걸친다"가
// 가리기가 지우는 것과 어긋나지 않게 한다. 글자 하나라도 걸치면 줄 전체가 redacted 다. 고친 줄(판정이 있는 줄)은 지금 모습의 잉크 상자가 걸쳐도 막는다 —
// 가리기는 고친 뒤의 내용에서 글자를 지우므로 편집 글이 새면 안 된다(더 막는 쪽이 안전).
// 지문·판정·서식은 그대로 둔다(편집 값이 그 줄을 가리키는 열쇠 — 화면에 글로 보이지 않는다).
// 5단계 B2 과제 8a(D33·개정 1 I13): 폼 안 글자는 가리기 계획과 같은 판정 상자(폼 호출 읽기의 행렬 — redact-form-glyphs.ts formJudgesOf)로 본다.
// 판정을 얻지 못하면("unknown" — 쪽 막힘·form-limit, 또는 판정 목록에 없는 글자) 폼 안 글자가 든 줄은 영역이 쪽과 겹치기만 해도 막는다.
// 과제 10 이 판정 없이 줄 잉크로 막던 B1 갈래(forms 를 주지 않는 길)를 지웠다 — 부르는 곳은 모두 formJudgesOf 를 넘긴다.
import type { Box } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import type { LineInfo, LinePageInfo } from "../core/line-info.ts";
import { appliedOn } from "../core/redactions.ts";
import type { SourceLines } from "./line-shelf.ts";
import { userAreas } from "./redact-areas.ts";
import { boxesOverlap } from "../core/redact-geometry.ts";
import type { PageModel } from "./line-apply.ts";
import { GlyphFrames } from "./line-glyph-frames.ts";
import { glyphHits, judgeOf, type GlyphJudge } from "./redact-glyphs.ts";
import { formJudgesOf } from "./redact-line-forms.ts";

const overlapsAny = (box: LineInfo["ink"], areas: readonly Box[]): boolean => areas.some((a) => boxesOverlap(box, a));

/**
 * 폼 안 글자의 판정(D33): 쪽 읽기의 글자 k → 판정(formGlyphJudges), 또는 "unknown"(얻지 못함)
 */
export type FormGlyphJudges = ReadonlyMap<number, GlyphJudge> | "unknown";

/** 원본 모형에서 글자 판정 상자가 영역에 걸친 줄의 번호. 폼 안 글자는 forms 의 판정으로 — 판정이 없으면(blind) 영역이 쪽과 겹치기만 해도 막는다 */
function hitLines(model: PageModel, areas: readonly Box[], forms: FormGlyphJudges): Set<number> {
  const frames = new GlyphFrames(model.read);
  const out = new Set<number>();
  const pageHit = overlapsAny(model.deps.bounds, areas);
  for (const line of model.lines) {
    let blind = false; // 계획과 같은 판정이 없는 폼 안 글자가 있다
    for (let k = line.first; k <= line.last; k++) {
      const g = model.read.glyphs[k]!; // 줄 묶기가 글자 차례(k)로 범위를 잡는다 — glyphs[k].k === k
      const inForm = g.inForm || g.show < 0;
      const known = inForm && typeof forms === "object" ? forms.get(k) : undefined;
      blind ||= inForm && known === undefined;
      const judge = inForm ? known : judgeOf(g, frames.inkFrame(g));
      if (judge !== undefined && areas.some((a) => glyphHits(judge, a))) {
        out.add(line.n);
        break;
      }
    }
    if (blind && pageHit) out.add(line.n);
  }
  return out;
}

/** 줄 정보의 가린 줄을 막는다. 영역이 없거나 걸친 줄이 없으면 info 그대로(같은 객체). forms = formJudgesOf(D33) */
export function redactLines(model: PageModel, info: LinePageInfo, areas: readonly Box[], forms: FormGlyphJudges): LinePageInfo {
  if (areas.length === 0 || info.lines.length === 0) return info;
  const hit = hitLines(model, areas, forms);
  const covered = (l: LineInfo): boolean => hit.has(l.line) || (l.verdict !== null && overlapsAny(l.ink, areas));
  if (!info.lines.some(covered)) return info;
  return { ...info, lines: info.lines.map((l) => (covered(l) ? { ...l, text: "", block: "redacted" } : l)) };
}

/**
 * 미리보기 응답이 싣는 줄 정보(page-preview.ts — copy·subset 두 길)를 가린다(과제 8 수정 1 — 검토 Critical 1). 그 쪽(page)의 **적용된** 영역을
 * 원본 선반 쪽 index 의 상자로 사용자 공간으로 바꿔 줄 정보 요청과 같은 redactLines 로. 정보가 없거나 적용 영역이 없으면 그대로(같은 객체).
 * 모형은 선반의 원본 모형(줄 정보가 계산된 그 모형 — LRU 에 있다)
 */
export async function redactPreviewLines(info: LinePageInfo | null, state: DocState, page: PageId, lines: SourceLines, index: number): Promise<LinePageInfo | null> {
  if (info === null) return info;
  const applied = appliedOn(state, page);
  if (applied.length === 0) return info;
  const view = await lines.page(index);
  // 모형이 없으면 줄 정보도 줄이 없다(unreadable·duplicate) — 줄이 있는데 모형이 없으면 모두 막는다(일어나지 않아야 한다)
  if (view.model === null) return { ...info, lines: info.lines.map((l) => ({ ...l, text: "", block: "redacted" })) };
  const areas = userAreas(lines, index, applied.map((r) => r.rect));
  return redactLines(view.model, info, areas, formJudgesOf(lines, index, view.model, areas)); // 폼 안 글자는 계획과 같은 판정(과제 8b)
}

const NOT_REDACTED: { readonly lines: ReadonlySet<number>; readonly areas: readonly Box[] } = Object.freeze({ lines: new Set<number>(), areas: [] });
/**
 * 적용된 영역(쪽 공간 사각형 rects)에 걸친 줄 번호와 사용자 공간 영역(5단계 D — D35). 줄 정보의 redacted(redactLines)와 같은 판정이다(폼 안 글자 포함).
 * 영역이 없으면 빈 것
 */
export function redactedOn(lines: SourceLines, index: number, model: PageModel, rects: readonly Box[]): { readonly lines: ReadonlySet<number>; readonly areas: readonly Box[] } {
  if (rects.length === 0) return NOT_REDACTED;
  const areas = userAreas(lines, index, rects);
  return { lines: hitLines(model, areas, formJudgesOf(lines, index, model, areas)), areas };
}
