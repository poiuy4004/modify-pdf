// 남은 곳 찾기(스펙 6.5 — 5단계 B3 과제 5, 계획 D6 ①) — build-remnant.ts 와 무관. 결과 문서의 쪽 하나를 글자·줄·판정 상자로 읽는다.
// 가리기 훑기(redact-survey.ts)와 같은 함수들로 짓는다: 내용(readPageContent) → 자원 보기(resourceView) → 글자 읽기(readGlyphs) → 훑기(scanPage)
// → 폼 호출 나무(readFormCalls) → 폼 안 글자 판정(formGlyphJudges) → 줄 묶기(groupLines). 폼 안 글자도 쪽 읽기에 들고, groupLines 가
// inForm·formRun 이 바뀌면 줄을 끊는다(line-group.ts). 쪽 수준 글자의 상자는 judgeOf(가리기 판정 그대로), 폼 안 글자는 호출 읽기의 행렬로 셈한
// 판정이고, 호출 나무를 얻지 못하면(훑기 실패·풀지 못한 폼·상한·짝 어긋남) 폼 안 글자 대체 상자(fallbackGlyphBox — B2 의 상한 물러섬과 같은 넓은 상자)로 한다
// — 글은 그대로 찾고 자리는 넓게 잡는다(남은 곳을 놓치지 않는 쪽). 상한 밖의 까닭과 건너뛴 찍기는 incomplete 로 알린다(고침 1 — 검토 I1).
// 내용·자원·글자를 읽지 못하거나 읽다 던지면 "unreadable"(GC28·B2-18 — 셈으로 보인다). 쪽 글은 엔진 메모리에만 — 알림·기록·보고에 싣지 않는다(GC29).
import type { PDFDict, PDFDocument } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { FIND_SPACE_EM } from "../core/redact-limits.ts";
import { pageResources } from "./build-resource-graph.ts";
import type { FontReader } from "./line-font.ts";
import { GlyphFrames } from "./line-glyph-frames.ts";
import type { PageRead } from "./line-glyphs.ts";
import { readGlyphs } from "./line-glyphs.ts";
import { groupLines, virtualSpace } from "./line-group.ts";
import { resourceView, type ResourceView } from "./line-resources.ts";
import { pageGeometry } from "./page-geometry.ts";
import { readPageContent } from "./page-content.ts";
import { formGlyphJudges, judgeBox } from "./redact-form-glyphs.ts";
import { fallbackGlyphBox, readFormCalls } from "./redact-form-read.ts";
import type { GlyphJudge } from "./redact-glyphs.ts";
import { judgeOf } from "./redact-glyphs.ts";
import { scanPage } from "./redact-scan.ts";

/** 글자 하나: 글(대응표 없으면 null), 판정 상자(사용자 공간), 줄 번호 */
export interface PageGlyph { readonly text: string | null; readonly box: Box; readonly line: number }
/**
 * 쪽 글: 글자(쪽 읽기의 찍힌 차례 — 번호 = 쪽 읽기의 k), 뒤에 가상의 공백이 있는 글자 번호(gapAfter — 편집과 같은 0.2em, findGapAfter — 찾기 창과
 * 같은 FIND_SPACE_EM 0.102em, 과제 14 고침 1), 줄 수, 쪽 상자(placeHitRect 의 기준 — CropBox∩MediaBox).
 * incomplete: 읽힌 글자 밖에 읽지 못한 글이 있을 수 있다(글꼴이 없어 건너뛴 찍기 skipped > 0, 폼 호출 나무의 form·content-unreadable, 훑기 실패 — 검토 I1).
 * 읽힌 글은 그대로 찾고, 보고는 이 쪽을 "unreadable" 쪽과 함께 unreadPages 로 센다(GC17 — 찾지 못한 곳은 셈으로 보인다)
 */
export interface PageGlyphs {
  readonly glyphs: readonly PageGlyph[]; readonly gapAfter: ReadonlySet<number>; readonly findGapAfter: ReadonlySet<number>;
  readonly lineCount: number; readonly pageBox: Box; readonly incomplete: boolean;
}

/** 폼 안 글자 판정(호출 나무를 얻지 못하거나 짝이 어긋나면 null — 대체 상자로)과, 폼을 다 읽지 못했는가(훑기 실패·풀지 못한 폼·짝 어긋남 — form-limit 은 아니다) */
interface FormRead { readonly judges: ReadonlyMap<number, GlyphJudge> | null; readonly incomplete: boolean }

/** 폼 안 글자가 없어도 본다 — 풀지 못한 폼은 글자를 내지 않고 지나가므로(검토 I1 ②) */
function formRead(pdf: PDFDocument, content: Uint8Array, resources: PDFDict | undefined, res: ResourceView, read: PageRead): FormRead {
  const items = scanPage(pdf.context, content, resources);
  if (items === "unreadable") return { judges: null, incomplete: true };
  const tree = readFormCalls(pdf.context, content, resources, res, items);
  if ("calls" in tree) return { judges: formGlyphJudges(read, tree.calls), incomplete: false };
  return { judges: null, incomplete: tree.blocked !== "form-limit" };
}

/** 글자마다 판정 상자(쪽 수준은 judgeOf, 폼 안은 호출 판정 또는 대체 상자) */
function glyphBoxes(read: PageRead, forms: ReadonlyMap<number, GlyphJudge> | null): Box[] {
  const frames = new GlyphFrames(read);
  return read.glyphs.map((g) => {
    if (!(g.inForm || g.show < 0)) return judgeBox(judgeOf(g, frames.inkFrame(g)));
    const j = forms?.get(g.k);
    return j === undefined ? fallbackGlyphBox(g) : judgeBox(j);
  });
}

/** 쪽 읽기 → 쪽 글(줄 번호·gap 자리는 groupLines 의 줄에서) */
function pageGlyphsOf(read: PageRead, boxes: readonly Box[], leaf: PDFDict, incomplete: boolean): PageGlyphs {
  const { rotation, box: pageBox } = pageGeometry(leaf);
  const findGapAfter = new Set<number>();
  const lines = groupLines(read, rotation, (g, h, gap) => {
    if (virtualSpace(g, h.text, gap, FIND_SPACE_EM)) findGapAfter.add(g.k);
  });
  const lineOf = new Int32Array(read.glyphs.length);
  const gapAfter = new Set<number>();
  lines.forEach((l, n) => {
    lineOf.fill(n, l.first, l.last + 1);
    for (const u of l.units) if (u.kind === "gap") gapAfter.add(u.before - 1);
  });
  const glyphs = read.glyphs.map((g, i) => ({ text: g.text, box: boxes[i]!, line: lineOf[i]! }));
  return { glyphs, gapAfter, findGapAfter, lineCount: lines.length, pageBox, incomplete };
}

/**
 * 결과 문서의 쪽 하나(leaf 는 그 문서의 쪽 사전 — rebuilt.kept 의 것)를 읽는다. reader 는 같은 문서의 글꼴 읽개.
 * 읽기(내용·자원·글꼴·폼)의 `catch {}` 는 둔다(최종 검토 Minor 1 판정): ① 잡은 결과가 "unreadable" → unreadPages 로 화면에 보인다(GC17 —
 * 조용한 0 이 아니다). ② B2-18·GC28 이 요구하는 꼴이다(깨진 쪽 하나가 계획 전체를 멈추지 않는다). ③ try 안에 turn.check 가 없어 취소를
 * 삼키지 않는다. ④ 뒤의 그림·표시된 내용 걸음은 try 밖에서 따로 돌고 각자 잡는다. 순수 셈인 pageGlyphsOf 는 try 밖이다 — 우리 코드의 회귀가
 * "읽지 못한 쪽"으로 낮춰져 숨지 않고 계획의 내부 오류로 드러난다(remnant-plan 의 방침). 검증기의 "코퍼스 unreadPages 0" 판정이 상시 기준이다.
 */
export async function readPageGlyphs(pdf: PDFDocument, leaf: PDFDict, reader: FontReader): Promise<PageGlyphs | "unreadable"> {
  let read: NonNullable<ReturnType<typeof readGlyphs>>, boxes: ReturnType<typeof glyphBoxes>, incomplete: boolean;
  try {
    const content = readPageContent(pdf.context, leaf);
    if (content === null) return "unreadable";
    const resources = pageResources(pdf.context, leaf);
    const res = await resourceView(pdf.context, resources, reader);
    const got = readGlyphs(content.bytes, res);
    if (got === null) return "unreadable";
    const forms = formRead(pdf, content.bytes, resources, res, got);
    [read, boxes, incomplete] = [got, glyphBoxes(got, forms.judges), got.skipped > 0 || forms.incomplete];
  } catch {
    return "unreadable";
  }
  return pageGlyphsOf(read, boxes, leaf, incomplete);
}
