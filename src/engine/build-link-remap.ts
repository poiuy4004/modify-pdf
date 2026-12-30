// 끼워 넣은 쪽 사이 링크(결정 P2 = source-remap, addenda 과제 7): copyPages 전에 원본 사본에서 링크마다 대상 쪽 번호를 읽어 두고,
// 복사 뒤 결과의 새 쪽 ref 로 다시 적는다. /Dest 배열 꼴과 /A /GoTo /D 꼴 둘 다. 이름·정수 쪽 번호 목적지는 원본에서 풀어 명시
// 목적지(원래 보기 방식 그대로)로 적는다(끼워 넣는 문서의 이름표는 가져오지 않는다). 함께 들어오지 않은 쪽을 가리키거나 풀리지 않는
// 링크는 복사 전에 /Annots 에서 뺀다(링크가 아닌 주석은 대상만 뗀다).
// 복사 전에 대상 쪽 자리를 null 로 바꾸므로 복사기(PDFObjectCopier)가 대상 쪽을 고아 사본으로 끌고 오지 않는다.
// 표시: 복사할 주석 사전에 MARK(원본 쪽 번호)를 적어 두면 복사기가 그대로 옮긴다(설치본 core/PDFObjectCopier.ts copyPDFDict —
// 모든 키를 복사). 복사 뒤 결과의 끼워 넣은 쪽들에서 MARK 를 찾아 다시 적고 지운다. 원본 사본은 이 저장 한 번만 쓰고 버린다.
import { PDFArray, PDFDict, PDFNull, PDFNumber, PDFRef } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { gotoDestIn } from "./build-context.ts";
import { nameKey, nameLookup } from "./build-dest-names.ts";
import type { NameLookup } from "./build-dest-names.ts";
import { filterAnnots, isLink } from "./build-links.ts";
import { isPageObject } from "./build-sweep.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";

const MARK = N("ModifyPdfLinkTarget");

/** 대상 배열(사전이면 /D)과 그 첫 원소 */
function destArray(c: PDFContext, dest: PDFObject): PDFArray | undefined {
  let v = c.lookup(dest);
  if (v instanceof PDFDict) v = c.lookup(v.get(N("D")));
  return v instanceof PDFArray ? v : undefined;
}

/** 링크의 대상 배열을 첫 원소가 null 인 새 배열로 바꾸어 단다(나눠 쓰는 배열·동작 사전은 바꾸지 않는다) */
function detachTarget(c: PDFContext, annot: PDFDict, arr: PDFArray): void {
  const fresh = c.obj([PDFNull, ...arr.asArray().slice(1)]);
  if (annot.get(N("Dest")) !== undefined) {
    annot.set(N("Dest"), fresh);
    return;
  }
  const action = (lookupAs(c, annot.get(N("A")), PDFDict) as PDFDict).clone(c);
  action.set(N("D"), fresh);
  annot.set(N("A"), action);
}

type Plan = { kind: "keep" } | { kind: "drop" } | { kind: "remap"; target: number; arr: PDFArray };

const KEEP: Plan = { kind: "keep" };
const DROP: Plan = { kind: "drop" };

/**
 * 링크(또는 쪽 이동 대상을 가진 주석)를 어떻게 할지. 이름·문자열 목적지는 원본 사본의 /Dests·이름 트리로 풀어(검토 I1 — 결과에서는
 * 바탕의 같은 이름으로 엉뚱하게 풀린다) 명시 목적지로 다시 적는다. 첫 원소가 쪽 ref 이거나 정수 쪽 번호(비규격이지만 PDF.js 가 따른다 —
 * 검토 Minor 4)이고 그 쪽이 함께 들어오면 다시 적고, 아니면 뺀다. 풀리지 않는 이름도 뺀다.
 */
function planLink(c: PDFContext, names: NameLookup, annot: PDFDict, index: ReadonlyMap<PDFRef, number>, copied: ReadonlySet<number>): Plan {
  const dest = gotoDestIn(c, annot);
  if (dest === undefined) return KEEP;
  const key = nameKey(c.lookup(dest) as PDFObject);
  const named = key !== undefined;
  const arr = named ? destArray(c, names.find(key) ?? PDFNull) : destArray(c, dest);
  if (arr === undefined) return named ? DROP : KEEP;
  const first = c.lookup(arr.get(0));
  const j = first instanceof PDFNumber ? first.asNumber() : arr.get(0) instanceof PDFRef ? index.get(arr.get(0) as PDFRef) : undefined;
  if (j !== undefined && copied.has(j)) return { kind: "remap", target: j, arr };
  if (first instanceof PDFNumber || named) return DROP;
  return isPageObject(first) ? DROP : KEEP; // 쪽이 아닌 대상 — 건드리지 않는다
}

/** 링크가 아닌 주석의 쪽 이동 대상을 뗀다(주석은 남긴다) */
function stripGoto(c: PDFContext, annot: PDFDict): void {
  annot.delete(N("Dest"));
  if (hasName(lookupAs(c, annot.get(N("A")), PDFDict), "S", "GoTo")) annot.delete(N("A"));
}

/**
 * 복사 전: 복사할 쪽(copied, 원본 쪽 번호)의 주석에서 쪽 이동 대상을 정리하고 남길 것에 표시를 단다. 대상이 함께 들어오지 않는 링크는
 * 주석째 빼고(droppedLinks), 링크가 아닌 주석은 대상만 뗀다(removedActions)
 */
export function prepareSourceLinks(src: PDFDocument, copied: readonly number[]): { droppedLinks: number; removedActions: number } {
  const c = src.context;
  const pages = src.getPages();
  const index = new Map(pages.map((p, i) => [p.ref, i] as const));
  const names = nameLookup(c, src.catalog);
  const copiedSet = new Set(copied);
  let droppedLinks = 0, removedActions = 0;
  for (const i of copiedSet) {
    const leaf = pages[i]?.node;
    if (leaf === undefined) continue;
    droppedLinks += filterAnnots(c, leaf, (annot) => {
      if (annot === undefined) return true;
      const plan = planLink(c, names, annot, index, copiedSet);
      if (plan.kind === "drop") {
        if (isLink(annot)) return false;
        stripGoto(c, annot);
        removedActions++;
      } else if (plan.kind === "remap") {
        detachTarget(c, annot, plan.arr);
        annot.set(MARK, PDFNumber.of(plan.target));
      }
      return true;
    });
  }
  return { droppedLinks, removedActions };
}

/** 복사 뒤: 결과의 끼워 넣은 쪽(refs)에서 표시 단 링크의 대상을 결과 쪽 ref(placed: 원본 쪽 번호 → 결과 ref)로 적는다 */
export function finishSourceLinks(pdf: PDFDocument, refs: readonly PDFRef[], placed: ReadonlyMap<number, PDFRef>): void {
  const c = pdf.context;
  for (const ref of refs) {
    for (const raw of lookupAs(c, lookupAs(c, ref, PDFDict)?.get(N("Annots")), PDFArray)?.asArray() ?? []) {
      const annot = lookupAs(c, raw, PDFDict);
      const mark = lookupAs(c, annot?.get(MARK), PDFNumber);
      if (annot === undefined || mark === undefined) continue;
      annot.delete(MARK);
      const target = placed.get(mark.asNumber());
      const arr = destArray(c, gotoDestIn(c, annot) as PDFObject);
      if (target !== undefined && arr !== undefined) arr.set(0, target);
    }
  }
}
