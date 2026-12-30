// 선택적 내용 층(OCG)의 기본 상태와, 끼워 넣은 쪽이 쓰는 층을 바탕 /OCProperties 에 합치기(과제 7 고침 1, 검토 I3).
// 뷰어(PDF.js·poppler)는 /OCProperties /OCGs 에 없는 층을 켠 것으로 그린다. 끼워 넣은 원본의 /OCProperties 는 따라오지 않으므로,
// 합치지 않으면 원본 기본 구성에서 꺼져 있던 층의 내용이 결과에서 보인다(화면은 원본 정규화본 — 층이 꺼져 있다).
// 방법: 복사 전에 원본 사본(이 저장 한 번만 쓰고 버린다)의 층 사전마다 표시(MARK: 기본 상태가 꺼짐인가)를 적는다. 복사기는 쪽에서 닿는
// 층만 모든 키째 복사한다(설치본 core/PDFObjectCopier.ts copyPDFDict). 복사 뒤 결과의 간접 객체에서 표시를 찾아 지우고, 그 층을
// 바탕 /OCGs 에 더하며 꺼져 있던 것은 /D 에서도 꺼지게 적는다(바탕 /D /BaseState 가 /OFF 면 켜진 것을 /ON 에). 바탕에
// /OCProperties 가 없으면 만든다. 바탕에 쓸 만한 /D 가 없으면 바탕의 옛 /OCGs 를 버리고 새로 적는다(mergeInsertedLayers 주석, 재검토 M-C). 원본 /D 의 /Order·/AS·/RBGroups·/Locked·/Intent 와 대체 구성(/Configs)은 옮기지 않는다
// (docs/stage2-notes.md — 보이는 상태만 맞춘다).
import { PDFArray, PDFBool, PDFDict, PDFRef } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

const MARK = N("ModifyPdfLayerOff");

const items = (c: PDFContext, v: PDFObject | undefined): PDFObject[] => lookupAs(c, v, PDFArray)?.asArray() ?? [];

/** 문서의 층 목록과 기본 구성(/D) */
function layerConfig(c: PDFContext, catalog: PDFDict): { ocgs: PDFObject[]; d: PDFDict | undefined } {
  const props = lookupAs(c, catalog.get(N("OCProperties")), PDFDict);
  return { ocgs: items(c, props?.get(N("OCGs"))), d: lookupAs(c, props?.get(N("D")), PDFDict) };
}

/** 기본 구성의 /BaseState 가 /OFF 인가(간접 이름도 풀어서 — 뷰어도 풀어 읽는다, 재검토 M-A) */
export function baseStateOff(c: PDFContext, d: PDFDict | undefined): boolean {
  return d !== undefined && c.lookup(d.get(N("BaseState"))) === N("OFF");
}

/** 기본 구성에서 꺼진 층(사전). /BaseState /OFF 면 /ON 에 없는 모든 층, 아니면 /OFF 에 든 층 */
export function defaultOffLayers(c: PDFContext, catalog: PDFDict): Set<PDFObject> {
  const { ocgs, d } = layerConfig(c, catalog);
  const look = (xs: PDFObject[]): Set<PDFObject> => new Set(xs.map((x) => c.lookup(x) as PDFObject));
  if (d !== undefined && baseStateOff(c, d)) {
    const on = look(items(c, d.get(N("ON"))));
    return new Set([...look(ocgs)].filter((g) => !on.has(g)));
  }
  return look(items(c, d?.get(N("OFF"))));
}

/** 복사 전: 원본 사본의 층마다 기본 상태를 표시한다. 층이 있었으면 참 */
export function markSourceLayers(src: PDFDocument): boolean {
  const c = src.context;
  const off = defaultOffLayers(c, src.catalog);
  let any = false;
  for (const raw of layerConfig(c, src.catalog).ocgs) {
    const g = lookupAs(c, raw, PDFDict);
    if (g === undefined) continue;
    g.set(MARK, off.has(g) ? PDFBool.True : PDFBool.False);
    any = true;
  }
  return any;
}

/** 복사 뒤: 결과에 복사된 층(표시 있는 간접 객체)을 바탕 /OCProperties 에 합친다. 합친 층 수 */
export function mergeInsertedLayers(pdf: PDFDocument): number {
  const c = pdf.context;
  const found: [PDFRef, boolean][] = [];
  for (const [ref, obj] of c.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFDict) || !obj.has(MARK)) continue;
    found.push([ref, obj.get(MARK) === PDFBool.True]);
    obj.delete(MARK);
  }
  if (found.length === 0) return 0;
  const props = lookupAs(c, pdf.catalog.get(N("OCProperties")), PDFDict) ?? c.obj({});
  pdf.catalog.set(N("OCProperties"), pdf.catalog.get(N("OCProperties")) ?? props);
  const had = lookupAs(c, props.get(N("D")), PDFDict);
  const d = had ?? c.obj({});
  if (had === undefined) {
    // 바탕에 쓸 만한 /D 가 없었다(재검토 M-C): 뷰어는 층 설정 전체를 무시하고 모두 그렸다(PDF.js optionalContentConfig 가 null, poppler 도
    // 설정을 버린다). 여기서 /D 를 만들면 바탕 층에 설정이 살아나(PDF.js 는 /Usage /ViewState /OFF 도 적용한다 — /ON 에 적어도 꺼진다)
    // 바탕 쪽 그림이 바뀐다. 그래서 바탕의 옛 /OCGs 를 버리고 끼워 넣은 층만 적는다 — 목록에 없는 층은 두 뷰어 모두 켠 것으로 그린다.
    props.set(N("D"), d);
    props.delete(N("OCGs"));
  }
  appendUnique(c, props, "OCGs", found.map(([r]) => r));
  const baseOff = baseStateOff(c, d);
  appendUnique(c, d, baseOff ? "ON" : "OFF", found.filter(([, off]) => off !== baseOff).map(([r]) => r));
  return found.length;
}

/** holder[key] 배열 뒤에 겹치지 않게 더한 새 배열을 단다(나눠 쓰는 배열을 바꾸지 않는다) */
function appendUnique(c: PDFContext, holder: PDFDict, key: string, refs: readonly PDFRef[]): void {
  const old = items(c, holder.get(N(key)));
  const seen = new Set(old);
  const add = refs.filter((r) => !seen.has(r));
  if (add.length > 0) holder.set(N(key), c.obj([...old, ...add]));
}
