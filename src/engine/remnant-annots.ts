// 주석·양식 출처 찾기(5단계 B3 과제 7 — 계획 D10): 결과 쪽(kept — D1) /Annots 의 위젯이 아닌 주석의 /Contents·/RC·/T·/Subj,
// /AcroForm /Fields 나무의 모든 칸(부모 칸 포함)의 /V·/DV(문자열·이름·글 스트림·배열)·/Opt(문자열과 [내보낼 값, 보일 값] 쌍)·/TU,
// 서식 있는 값 /RV(XHTML 문자열·스트림 — /RC 와 같은 xmlText 길. 과제 11 고침 2 — 값이 /RV 에만 남는 꼴을 놓치지 않게).
// 위젯 모양 스트림 안의 글은 이 출처가 아니다(D10). 칸 나무는 build-forms.ts 와 같은 한도(노드 FORM_MAX_NODES·깊이 FORM_MAX_DEPTH)로
// 반복문으로 훑고, 넘으면 field 를 limited 로 센다. 이미 본 칸(두 부모에 걸린 칸·고리)은 다시 보지 않는다 — 이미 센 글이라 놓침이 없다.
// 고침 1(검토 I1): PDF.js 는 위젯 사전에서부터 /V·/DV 를 상속으로, /TU 는 위젯에서만 읽는다. 그래서 ① /T 없는 위젯 아이도 나무에서 보고,
// ② /Fields 에서 닿지 않는 결과 쪽 위젯과 그 /Parent 사슬도 같은 seen·한도 안에서 한 번 더 본다. 곳의 owner 는 값이 실제로 든 사전이다.
// 과제 13(조정자 판정 7): 위젯 사전의 /Contents(대체 설명 글)는 annot 이 아니라 field 출처의 곳이다(주인 그 위젯, 열쇠 Contents).
// 과제 11(D18 — N8): 이 앱이 이번 다시 쓰기에서 써넣은 주석(writtenAnnots — draw-annots.ts)은 annot 곳에 넣지 않고 notes 로 따로 센다(지우지 않는다).
import { PDFArray, PDFDict } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import type { TermIndex } from "../core/remnant-match.ts";
import { annotsOn } from "./build-annots.ts";
import { writtenAnnots } from "./draw-annots.ts";
import { FORM_MAX_DEPTH, FORM_MAX_NODES } from "./build-forms.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";
import { SourceTally, textOf, type SourceScan } from "./remnant-place.ts";

const ANNOT_KEYS = ["Contents", "RC", "T", "Subj"] as const;
const FIELD_KEYS = ["V", "DV", "TU"] as const;

/** 값 하나를 센다. 배열이면(여러 고른 /V, /Opt) 항목마다 index 로, 쌍 항목은 두 글을 같은 index 로 */
function addValue(c: PDFContext, t: SourceTally, owner: PDFDict, key: string, value: PDFObject | undefined): void {
  const arr = lookupAs(c, value, PDFArray);
  if (arr === undefined) return void t.add({ source: t.source, owner, key }, textOf(c, value));
  arr.asArray().forEach((item, index) => {
    const pair = lookupAs(c, item, PDFArray);
    for (const v of pair?.asArray() ?? [item]) t.add({ source: t.source, owner, key, index }, textOf(c, v));
  });
}

/** 칸 나무의 모든 칸과 위젯 아이를 visit 한다(본 것은 seen 에). 한도를 넘으면 onLimit 을 부르고 멈춘다 */
function walkFields(c: PDFContext, catalog: PDFDict, seen: Set<PDFDict>, visit: (field: PDFDict) => void, onLimit: () => void): void {
  const form = lookupAs(c, catalog.get(N("AcroForm")), PDFDict);
  const stack: [PDFObject, number][] = (lookupAs(c, form?.get(N("Fields")), PDFArray)?.asArray() ?? []).map((raw) => [raw, 1]);
  while (stack.length > 0) {
    const [raw, depth] = stack.pop() as [PDFObject, number];
    const field = lookupAs(c, raw, PDFDict);
    if (field === undefined || seen.has(field)) continue;
    if (depth > FORM_MAX_DEPTH || seen.size >= FORM_MAX_NODES) return onLimit();
    seen.add(field);
    visit(field);
    for (const k of lookupAs(c, field.get(N("Kids")), PDFArray)?.asArray() ?? []) stack.push([k, depth + 1]);
  }
}

/** 위젯마다 자기와 /Parent 사슬을 위로 visit 한다. 본 사전에서 멈추고(두 번 세지 않음·고리), 깊이·노드 한도를 넘으면 onLimit */
function walkWidgetChains(c: PDFContext, widgets: Iterable<PDFDict>, seen: Set<PDFDict>, visit: (field: PDFDict) => void, onLimit: () => void): void {
  for (const widget of widgets) {
    let node: PDFDict | undefined = widget;
    for (let depth = 1; node !== undefined && !seen.has(node); depth++) {
      if (depth > FORM_MAX_DEPTH || seen.size >= FORM_MAX_NODES) return onLimit();
      seen.add(node);
      visit(node);
      node = lookupAs(c, node.get(N("Parent")), PDFDict);
    }
  }
}

/** 직접 쓴 메모 가운데 말이 걸린 것: 걸린 수와 그 주석이 든 결과 쪽(ref — 쪽 PageId 는 부르는 쪽이 kept ↔ order 로 바꾼다) */
export interface NoteScan { readonly hits: number; readonly pages: readonly PDFRef[] }
/** 메모를 훑지 않았거나 걸린 것이 없음 */
export const NO_NOTES: NoteScan = Object.freeze({ hits: 0, pages: Object.freeze([]) });

/** 결과 쪽 주석과 칸 나무의 글에서 말을 찾는다 */
export function scanAnnotsAndFields(pdf: PDFDocument, kept: readonly PDFRef[], index: TermIndex): Record<"annot" | "field", SourceScan> & { notes: NoteScan } {
  const c = pdf.context;
  const annot = new SourceTally("annot", index);
  const note = new SourceTally("annot", index);
  const written = writtenAnnots(pdf);
  const notePages = new Set<PDFRef>();
  const widgets: PDFDict[] = [];
  for (const [d, page] of annotsOn(c, kept)) {
    if (hasName(d, "Subtype", "Widget")) {
      widgets.push(d);
      continue;
    }
    const t = written.has(d) ? note : annot;
    let n = 0;
    for (const key of ANNOT_KEYS) n += t.add({ source: "annot", owner: d, key }, textOf(c, d.get(N(key)), key === "RC"));
    if (t === note && n > 0) notePages.add(page);
  }
  const field = new SourceTally("field", index);
  const seen = new Set<PDFDict>();
  const visit = (d: PDFDict): void => {
    for (const key of FIELD_KEYS) addValue(c, field, d, key, d.get(N(key)));
    addValue(c, field, d, "Opt", d.get(N("Opt")));
    field.add({ source: "field", owner: d, key: "RV" }, textOf(c, d.get(N("RV")), true)); // 서식 있는 값(XHTML — /RC 와 같은 길, 과제 11 고침 2)
    if (hasName(d, "Subtype", "Widget")) field.add({ source: "field", owner: d, key: "Contents" }, textOf(c, d.get(N("Contents")))); // 위젯 설명 글(과제 13 판정 7)
  };
  walkFields(c, pdf.catalog, seen, visit, () => field.limit());
  walkWidgetChains(c, widgets, seen, visit, () => field.limit());
  return { annot: annot.result(), field: field.result(), notes: { hits: note.result().hits, pages: [...notePages] } };
}
