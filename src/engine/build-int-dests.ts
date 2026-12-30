// 바탕 문서의 정수 쪽 번호 목적지(과제 7 고침 1, 검토 Minor 4): 로컬 목적지 배열의 첫 원소는 쪽 ref 여야 하지만(ISO 32000-1 12.3.2.2)
// 정수 쪽 번호를 적은 문서가 있고 PDF.js 는 그것을 따른다. 쪽 차례가 바뀌면(삭제·이동·끼워 넣기) 같은 번호가 다른 쪽을 가리키게
// 되므로, 차례가 원본과 다를 때 원본 차례의 쪽 ref 로 고정한다(그 뒤 책갈피·링크 정리가 지운 쪽 대상을 판정한다). 범위 밖 번호는
// null 로(원래도 가리키는 쪽이 없었다 — 끼워 넣은 쪽 수만큼 늘어난 범위로 엉뚱하게 풀리지 않게).
// 보는 자리: 결과에 든 바탕 쪽의 주석(/Dest, /A /GoTo /D), 책갈피 항목(같은 키), 카탈로그 /Dests 값, /Names /Dests 값, /OpenAction.
// 차례가 원본 그대로면 부르지 않는다(정규화본은 바뀌지 않는다). 끼워 넣은 쪽은 복사 전에 build-link-remap.ts 가 푼다.
import { PDFArray, PDFDict, PDFNull, PDFNumber } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { gotoDestIn } from "./build-context.ts";
import { nameLookup } from "./build-dest-names.ts";
import { annotsOn } from "./build-annots.ts";
import { outlineEntries } from "./build-outline-walk.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

/** 목적지(배열 또는 /D 를 가진 사전)의 첫 원소가 정수면 원본 차례의 쪽 ref 로. 고쳤으면 참 */
function pin(c: PDFContext, dest: PDFObject | undefined, refs: readonly PDFRef[]): boolean {
  let v = c.lookup(dest);
  if (v instanceof PDFDict) v = c.lookup(v.get(N("D")));
  if (!(v instanceof PDFArray)) return false;
  const first = c.lookup(v.get(0));
  if (!(first instanceof PDFNumber)) return false;
  const n = first.asNumber();
  v.set(0, Number.isInteger(n) && n >= 0 && n < refs.length ? (refs[n] as PDFRef) : PDFNull);
  return true;
}

/** 정수 쪽 번호 목적지를 고정한다. original: 바탕 원본의 쪽 ref 차례, placed: 결과에 든 바탕 쪽. 고친 수 */
export function pinIntegerDests(pdf: PDFDocument, original: readonly PDFRef[], placed: readonly PDFRef[]): number {
  const c = pdf.context;
  const catalog = pdf.catalog;
  let n = 0;
  const holders = [...annotsOn(c, placed).keys(), ...outlineEntries(c, catalog)];
  for (const h of holders) if (pin(c, gotoDestIn(c, h), original)) n++;
  for (const [, v] of lookupAs(c, catalog.get(N("Dests")), PDFDict)?.entries() ?? []) if (pin(c, v, original)) n++;
  for (const v of nameLookup(c, catalog).tree()?.values() ?? []) if (pin(c, v, original)) n++;
  const open = c.lookup(catalog.get(N("OpenAction")));
  if (pin(c, open instanceof PDFDict ? (hasName(open, "S", "GoTo") ? open.get(N("D")) : undefined) : open, original)) n++;
  return n;
}
