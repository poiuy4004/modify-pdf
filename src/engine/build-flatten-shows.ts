// 굳히기(build-flatten.ts)에서 모양(/AP /N)이 없는 위젯이 원본에서 보였을지(검토 Minor 8 — 알림을 과장하지 않는다).
// 뷰어(poppler 는 모양을 만들어 그리고, PDF.js 는 값이 있는 글 칸 등에 모양을 만든다)는 칸 값이나 /MK 의 배경·테두리 색으로 그린다.
// 그래서 값(/V — 칸 사슬 /Parent 에서 물려받음, 빈 글·/Off·빈 배열은 없는 것)이나 /MK /BG·/BC 색이 있으면 "보였다"로 본다.
// 둘 다 없으면 원래도 보이던 것이 없으므로 그리지 못했다고 세지 않는다. 판정은 넉넉한 쪽(보였을 수 있으면 센다)이다.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

const PARENT_DEPTH = 32;

/** 칸 값이 비었는가 */
function emptyValue(v: PDFObject | undefined): boolean {
  if (v === undefined) return true;
  if (v instanceof PDFString || v instanceof PDFHexString) return v.asBytes().length === 0;
  if (v instanceof PDFName) return v === N("Off");
  if (v instanceof PDFArray) return v.size() === 0;
  return false;
}

/** 위젯(칸 사슬 포함)의 값 /V. 없으면 undefined */
function inheritedValue(c: PDFContext, widget: PDFDict): PDFObject | undefined {
  let node: PDFDict | undefined = widget;
  for (let depth = 0; node !== undefined && depth < PARENT_DEPTH; depth++) {
    const v = node.get(N("V"));
    if (v !== undefined) return c.lookup(v);
    node = lookupAs(c, node.get(N("Parent")), PDFDict);
  }
  return undefined;
}

/** /MK 의 색 배열이 비지 않았는가 */
function hasColor(c: PDFContext, mk: PDFDict | undefined, key: string): boolean {
  const arr = lookupAs(c, mk?.get(N(key)), PDFArray);
  return arr !== undefined && arr.size() > 0;
}

/** 모양 없는 위젯을 뷰어가 무언가로 그렸을 수 있는가 */
export function showsWithoutAppearance(c: PDFContext, widget: PDFDict): boolean {
  if (!emptyValue(inheritedValue(c, widget))) return true;
  const mk = lookupAs(c, widget.get(N("MK")), PDFDict);
  return hasColor(c, mk, "BG") || hasColor(c, mk, "BC");
}
