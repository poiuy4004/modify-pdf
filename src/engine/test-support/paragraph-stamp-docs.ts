// 문단 도장 시험의 공용 도우미(5단계 D 과제 6): 폭표·문서·도장 만들기·편집 꼴. paragraph-stamp*.test.ts 가 함께 쓴다.
import assert from "node:assert/strict";
import type { PageModel } from "../line-apply.ts";
import type { EditInput } from "../line-plan.ts";
import { flowParagraph } from "../paragraph-flow.ts";
import { shapeOf } from "../paragraph-shape.ts";
import { anchorOf, buildStamp, type StampPlan } from "../paragraph-stamp.ts";
import { lineDoc, modelOf, simpleFont, widthsOf } from "./line-docs.ts";

export const STAMP_WIDTHS = widthsOf({ A: 600, B: 600, C: 600, " ": 600 }, 32, 126);
export const stampFonts = (c: Parameters<typeof simpleFont>[0]) => ({ F1: simpleFont(c, { widths: STAMP_WIDTHS, embedded: true }) });
export const stampDoc = async (body: string): Promise<PageModel> => modelOf(await lineDoc([body], stampFonts));
/** 세 줄 문단(줄 0~2) + 뒤 블록 한 줄(줄 3) */
export const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET BT /F1 10 Tf 100 600 Td (ABC) Tj ET";

/** 줄 at(원본 줄 번호)의 자리에 글 text 한 줄을 찍는 도장 */
export function stampAt(m: PageModel, lines: number[], at: number, text: string): StampPlan {
  const s = shapeOf(m, lines);
  assert.ok(s.ok, JSON.stringify(s));
  const f = flowParagraph(m, s.shape, text);
  assert.ok(f.ok && f.lines.length === 1);
  const g = s.shape.geoms.find((x) => x.line.n === at)!;
  const r = buildStamp(m, s.shape.base, anchorOf(m, s.shape.geoms.at(-1)!.line)!, [{ x: g.left, y: g.y, line: f.lines[0]! }]);
  assert.ok(r.ok, JSON.stringify(r));
  return r.stamp;
}
export const erase = (m: PageModel, n: number): EditInput => ({ line: n, print: m.lines[n]!.print, text: "" });
export const carry = (m: PageModel, n: number, stamp: StampPlan): EditInput => ({ line: n, print: m.lines[n]!.print, text: m.lines[n]!.text, stamp });
