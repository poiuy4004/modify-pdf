// 굳히기의 위젯 판정·그리기(build-flatten.ts 에서 뗀 것 — 5단계 C 과제 11: 바탕 문서의 칸 굳히기(form-flatten.ts)도 같은 판정을 쓴다).
// 규칙은 build-flatten.ts 머리 주석 그대로(모양 고르기·숨김·꺼진 층·NoRotate·좌표).
import { PDFDict, PDFName, PDFNumber, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { showsWithoutAppearance } from "./build-flatten-shows.ts";
import { num, numbers, placement } from "./build-flatten-geom.ts";
import type { Matrix } from "./build-flatten-geom.ts";
import type { PageNames } from "./page-append.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

export interface Draw {
  readonly ap: PDFRef;
  readonly at: Matrix;
  readonly oc: PDFObject | undefined;
}

const HIDDEN = 2, NO_ROTATE = 16, NO_VIEW = 32;

/** 그릴 모양 스트림의 ref. "off" = 꺼진 상태(그리지 않음, 세지 않음), undefined = 모양 없음 */
function pickAppearance(c: PDFContext, widget: PDFDict): PDFRef | "off" | undefined {
  const raw = lookupAs(c, widget.get(N("AP")), PDFDict)?.get(N("N"));
  const n = c.lookup(raw);
  if (n instanceof PDFStream) return raw instanceof PDFRef ? raw : c.register(n);
  if (!(n instanceof PDFDict)) return undefined;
  const as = c.lookup(widget.get(N("AS")));
  const chosen = as instanceof PDFName ? n.get(as) : undefined;
  return chosen instanceof PDFRef && c.lookup(chosen) instanceof PDFStream ? chosen : "off";
}

/** 위젯 하나를 판정한다: 그릴 것(Draw), 그리지 않음("skip"), 그리지 못함("lost") */
export function judge(c: PDFContext, widget: PDFDict, rotation: number, off: ReadonlySet<PDFObject>): Draw | "skip" | "lost" {
  const flags = lookupAs(c, widget.get(N("F")), PDFNumber)?.asNumber() ?? 0;
  const oc = widget.get(N("OC"));
  if ((flags & (HIDDEN | NO_VIEW)) !== 0 || (oc !== undefined && off.has(c.lookup(oc) as PDFObject))) return "skip";
  const ap = pickAppearance(c, widget);
  if (ap === "off") return "skip";
  if (ap === undefined) return showsWithoutAppearance(c, widget) ? "lost" : "skip";
  if ((flags & NO_ROTATE) !== 0 && rotation % 360 !== 0) return "lost";
  const stream = c.lookup(ap, PDFStream);
  const rect = numbers(c, widget.get(N("Rect")), 4), bbox = numbers(c, stream.dict.get(N("BBox")), 4);
  const matrix = numbers(c, stream.dict.get(N("Matrix")), 6) as Matrix | undefined;
  const at = rect && bbox ? placement(rect, bbox, matrix) : undefined;
  if (at === undefined) return "lost";
  stream.dict.set(N("Type"), N("XObject"));
  stream.dict.set(N("Subtype"), N("Form"));
  return { ap, at, oc };
}

/** 모양들을 그리는 연산(감싸기 뒤에 붙는 본문 — page-append.ts wrapAndAppend). 같은 모양 스트림은 한 이름으로 */
export function paintDraws(names: PageNames, draws: readonly Draw[]): string {
  return draws
    .map((d) => {
      const paint = `q ${d.at.map(num).join(" ")} cm /${names.add("XObject", "MPFm", d.ap)} Do Q`;
      return d.oc === undefined ? paint : `/OC /${names.add("Properties", "MPOc", d.oc)} BDC ${paint} EMC`;
    })
    .join("\n");
}
