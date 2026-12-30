// 텍스트 상자 써넣기(3단계 계획 과제 7·설계 결정 7·8, 스펙 5.2). 배치는 text-layout.ts, 글꼴은 font-shelf.ts.
// 글꼴은 문서마다 열쇠별로 한 번, 실제로 찍는 글꼴만 부분 글꼴로 넣는다(덧붙임 A1 S2 — 다섯 모두 subset: true). /BaseFont 는
// `${태그}+${PostScript 이름}`(customName — pdf-lib 기본의 무작위 접미사를 쓰지 않는다). 태그·.notdef 는 subset-font.ts.
// 연산: q {frameMatrix} cm {색} rg BT, 줄마다 1 0 0 1 x y Tm, 덩어리마다 /이름 크기 Tf <글리프> Tj, ET Q. 불투명도는 draw-objects.ts 가 건다(덧붙임 A4).
// pdf-lib 의 embedFont 는 비동기라 쓰기 전에 prepare 로 배치를 재고 글꼴을 넣어 둔다(draw 는 동기).
import type { PDFDocument, PDFFont } from "@cantoo/pdf-lib";
import { frameMatrix } from "../core/object-geometry.ts";
import type { FontKey, TextObject } from "../core/objects.ts";
import { colorOps, fmt, matrixOp } from "./content-ops.ts";
import type { TextWriter } from "./draw-objects.ts";
import type { PageNames } from "./page-append.ts";
import { EngineError } from "./errors.ts";
import type { FontShelf } from "./font-shelf.ts";
import { embedSubset } from "./subset-font.ts";
import { glyphIdsOf, layoutText } from "./text-layout.ts";
import type { TextLayout } from "./text-layout.ts";

/** 쓰는 글꼴 자원 이름의 접두사(설계 결정 11) */
const FONT_PREFIX = "MPFt";

/** 개체 하나의 배치(한 번만 잰다) */
type LayoutOf = (o: TextObject) => TextLayout;

/**
 * 준비: 개체 차례대로 재고(캐시), 처음 쓰는 글꼴을 그 차례로 넣는다(객체 번호가 실행마다 같게). 태그는 글꼴마다 찍을 글리프 차례에서.
 * 넣은 글꼴은 fonts 에 둔다.
 */
async function prepareText(pdf: PDFDocument, shelf: FontShelf, fonts: Map<FontKey, PDFFont>, layoutOf: LayoutOf, objects: readonly TextObject[]): Promise<void> {
  const ids = new Map<FontKey, number[]>();
  const seen = new Map<FontKey, Set<number>>();
  for (const o of objects) {
    for (const line of layoutOf(o).lines) {
      for (const run of line.runs) {
        if (!ids.has(run.font)) (ids.set(run.font, []), seen.set(run.font, new Set()));
        const list = ids.get(run.font)!, has = seen.get(run.font)!;
        for (const id of glyphIdsOf(run)) if (!has.has(id)) (has.add(id), list.push(id));
      }
    }
  }
  // 재는 동안 GSUB 가 낸(cmap 이 닿지 않는) 글리프 객체를 빼고 찍는 차례로 다시 만든다(되읽기 결정성 — glyph-canon.ts).
  // 보유 글꼴 다섯에서는 이 잊기(와 FontShelf.create 의 잊기)를 빼도 결과가 갈리는 입력을 찾지 못했다(최종 검토 A2.M4 — fontkit 은
  // GSUB 결과의 글자열을 입력 글리프의 정한 글자열에서 받는다. 본고딕·본명조의 GSUB 전용 합자 534개(합자 표 전수)·홑글자 대치 70개(글자마다
  // 문맥 다섯)에서 입력을 바꿔도 다른 글자열이 나온 글리프는 없었다). 죽은 방어가 아니라 한 글리프를 여러 입력이 내는 글꼴(4단계의 사용자 글꼴)을 위한 방어로 둔다.
  shelf.forgetVariants();
  for (const [key, list] of ids) fonts.set(key, await embedSubset(pdf, shelf, key, list));
}

/** 찍기: 준비에서 잰 배치(l)를 줄마다 Tm, 덩어리마다 Tf·Tj 로 쓴다 */
function drawTextLines(fonts: ReadonlyMap<FontKey, PDFFont>, o: TextObject, l: TextLayout, names: PageNames): ReturnType<TextWriter["draw"]> {
  const parts = ["q", matrixOp(frameMatrix(o.frame)), colorOps(o.color, false), "BT"];
  for (const line of l.lines) {
    if (line.runs.length === 0) continue;
    parts.push(`1 0 0 1 ${fmt(line.x)} ${fmt(line.baseline)} Tm`);
    for (const run of line.runs) {
      const font = fonts.get(run.font);
      if (font === undefined) throw new EngineError("internal", "넣지 않은 글꼴입니다");
      parts.push(`/${names.add("Font", FONT_PREFIX, font.ref)} ${fmt(o.size)} Tf ${font.encodeText(run.text).toString()} Tj`);
    }
  }
  parts.push("ET", "Q");
  return { ops: parts.join(" "), fallbackChars: l.fallbackChars, missingChars: l.missingChars };
}

/** 준비(prepareText)와 찍기(drawTextLines)를 잇는다. 배치는 개체마다 한 번 잰다 */
export function createTextWriter(pdf: PDFDocument, shelf: FontShelf): TextWriter {
  const fonts = new Map<FontKey, PDFFont>();
  const laid = new WeakMap<TextObject, TextLayout>();
  const layoutOf: LayoutOf = (o) => {
    let l = laid.get(o);
    if (l === undefined) {
      l = layoutText({ text: o.text, font: o.font, size: o.size, lineHeight: o.lineHeight, align: o.align, width: o.frame.w }, shelf);
      laid.set(o, l);
    }
    return l;
  };
  return {
    prepare: (objects) => prepareText(pdf, shelf, fonts, layoutOf, objects),
    draw(o, names) {
      const l = laid.get(o);
      if (l === undefined) throw new EngineError("internal", "텍스트 배치를 먼저 재지 않았습니다");
      return drawTextLines(fonts, o, l, names);
    },
  };
}
