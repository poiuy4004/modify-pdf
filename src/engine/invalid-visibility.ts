// 열기 판정(structure-check.ts): 읽지 못한 객체(PDFInvalidObject — 다시 쓰기에서 null 이 된다, invalid-objects.ts) 가운데 화면에
// 보일 수 있는 자리에서 닿는 것(과제 2b 재검토 I2, 과제 6 재검토 r3 6g-I2). 그런 객체를 null 로 바꾸면 화면(정규화본)과 저장에서
// 보이던 것이 조용히 바뀐다(R10: 쪽 내용이 빈 쪽으로, 도장·도형 주석이 사라짐, /OCProperties 가 빠져 꺼 둔 층이 드러남).
// 기본은 **보기 전용**이다: 트레일러(/Root)에서 닿는 무효 객체는 아래 "보이지 않는 자리"에서만 닿을 때만 열고 개수를 알린다(droppedObjects).
//  ① 쪽(등)의 /Annots 배열 원소이고, 날바이트 맨 바깥 사전에서 /Subtype /Link 가 보이며 /AP 키가 없는 주석(이름 #xx 를 푼다,
//     invalid-raw.ts) — 실제 표본(clik·samsungfire)의 깨진 링크 주석. 테두리(/Border 0 아닌 너비)가 있으면 그 테두리는 사라진다(받아들인 한계).
//     판별은 날바이트 **전체**로 한다(엔진 재검토 r4 Minor 3 — 앞부분만 보면 그 뒤의 진짜 /Subtype·/AP 를 놓친다). 상한
//     (HIDDEN_LINK_MAX)을 넘거나 맨 바깥 키가 중복되면(뷰어마다 첫 값·마지막 값을 달리 고른다) 모호하므로 링크로 보지 않는다(→ 보기 전용).
//  ② 트레일러 /Info, 카탈로그 /Metadata(XMP) ③ 이름 목적지(카탈로그 /Dests, /Names 의 /Dests 아래) ④ 카탈로그 /StructTreeRoot 아래(구조 정보).
// 같은 객체가 이 자리 밖에서도 닿으면 보기 전용이다. 그 밖(/Annots 배열 자체, 링크가 아닌 주석, 링크의 /AP, /OCProperties, /AcroForm,
// 쪽·쪽 트리·내용·자원, /Names 의 다른 트리, /Thumb 등 전부)은 보기 전용이다.
// 카탈로그 /Outlines 아래(책갈피)도 보기 전용이다(엔진 재검토 r4 Minor 2): 항목 하나가 null 이 되면 /Next 사슬이 끊겨 그 뒤 형제가 모두
// 사라지는데(첫 항목이면 책갈피 전부), "읽지 못한 부분 1개" 알림으로는 그 규모를 알 수 없다.
// pdf-lib 설치본(2.11.1) 확인: PDFDict.entries, PDFArray.asArray, PDFContext.lookup(무효 객체는 PDFInvalidObject 로 준다),
// PDFContext.trailerInfo.Root.
import { PDFArray, PDFDict, PDFInvalidObject, PDFRef, PDFStream } from "@cantoo/pdf-lib";
import type { PDFDocument, PDFObject } from "@cantoo/pdf-lib";
import { invalidHead, topLevelKeys } from "./invalid-raw.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

/** 카탈로그에서 보이지 않는 자리의 키(②③④) */
const HIDDEN_CATALOG_KEYS: ReadonlySet<string> = new Set(["Metadata", "Dests", "StructTreeRoot"]);
/** ① 판별에 날바이트 전체를 꺼내는 상한(링크 주석이 이보다 크면 모호한 것으로 본다 — 메모리 보호) */
export const HIDDEN_LINK_MAX = 4 * 1024 * 1024;
const ANNOTS = "Annots";

/** ① 보이지 않는 링크 주석으로 볼 무효 객체인가: 날바이트 전체의 맨 바깥 사전에 /Subtype /Link 가 보이고 /AP 키가 없으며 키가 중복되지 않는다 */
export function isHiddenLink(obj: PDFObject | undefined): boolean {
  if (!(obj instanceof PDFInvalidObject)) return false;
  const raw = invalidHead(obj, HIDDEN_LINK_MAX);
  if (!raw.whole) return false;
  const top = topLevelKeys(raw.bytes);
  return top !== null && !top.duplicated && top.subtype === "Link" && !top.keys.has("AP");
}

/** 보이지 않는 자리를 건너뛰고 /Root 에서 닿는 참조(반복문, 방문 집합). /Annots 배열은 ① 링크 원소를 빼고 따라간다 */
function shownRefs(pdf: PDFDocument, hiddenLinks: ReadonlySet<PDFRef>): Set<PDFRef> {
  const ctx = pdf.context;
  const catalog = ctx.lookup(ctx.trailerInfo.Root);
  const names = catalog instanceof PDFDict ? lookupAs(ctx, catalog.get(N("Names")), PDFDict) : undefined;
  const hidden = (dict: PDFDict, key: string): boolean => (dict === catalog && HIDDEN_CATALOG_KEYS.has(key)) || (dict === names && key === "Dests");
  const refs = new Set<PDFRef>();
  const done = new Set<PDFObject>(); // 끝까지 따라간 것
  const annotsDone = new Set<PDFObject>(); // /Annots 로 따라간 것(링크 원소를 뺐다)
  const stack: [PDFObject | undefined, boolean][] = [[ctx.trailerInfo.Root, false]];
  while (stack.length > 0) {
    const [item, asAnnots] = stack.pop() as [PDFObject | undefined, boolean];
    if (item instanceof PDFRef) refs.add(item);
    const o = item instanceof PDFRef ? ctx.lookup(item) : item;
    if (done.has(o as PDFObject) || (asAnnots && annotsDone.has(o as PDFObject))) continue;
    if (o instanceof PDFArray && asAnnots) {
      annotsDone.add(o);
      for (const a of o.asArray()) if (!(a instanceof PDFRef && hiddenLinks.has(a))) stack.push([a, false]);
      continue;
    }
    const dict = o instanceof PDFStream ? o.dict : o;
    if (dict instanceof PDFDict) {
      done.add(o as PDFObject);
      for (const [k, v] of dict.entries()) if (!hidden(dict, k.decodeText())) stack.push([v, k.decodeText() === ANNOTS]);
    } else if (o instanceof PDFArray) {
      done.add(o);
      for (const v of o.asArray()) stack.push([v, false]);
    }
  }
  return refs;
}

/** invalid(트레일러에서 닿는 무효 객체의 ref) 가운데 보이지 않는 자리 밖에서 닿는 것(번호 차례 그대로) — 보기 전용 사유 */
export function visibleInvalid(pdf: PDFDocument, invalid: readonly PDFRef[]): PDFRef[] {
  if (invalid.length === 0) return [];
  const hiddenLinks = new Set(invalid.filter((r) => isHiddenLink(pdf.context.lookup(r))));
  const shown = shownRefs(pdf, hiddenLinks);
  return invalid.filter((r) => shown.has(r));
}
