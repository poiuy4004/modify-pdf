// [찾은 것 지우기]의 양식 갈래(5단계 B3 과제 11 — 계획 D18): 칸과 위젯은 빼지 않는다.
//  - /V·/DV·/RV 가운데 하나라도 걸리면(고침 2 — /RV 도 찾는다) 두 값과 서식 있는 값 /RV 를 지우고(고침 1 M2·I4 — 값이 남은 채 모양만 빈 칸이 되지 않게, /RV 는 /V 의 XHTML 사본)
//    그 칸의 모든 위젯 /AP 를 지운다. /DV 의 서식 있는 짝은 ISO 32000 에 없다(/DS 는 글꼴 꾸밈이라 값이 아니다).
//    위젯 = 칸 자신(위젯이면)과 /Kids 아래 위젯 + 결과 쪽 /Annots 의 위젯 가운데 /Parent 사슬이 그 칸에 닿는 것(고침 1 I2 — 과제 7 훑기의
//    walkWidgetChains 가 값을 물려받아 읽는다고 보는 같은 집합, 같은 깊이 한도). 값을 그린 모양 스트림은 닿지 않게 되어 쓸기가 버린다.
//    /NeedAppearances 는 바꾸지 않는다(D18 — 7.4). 칸은 남되 비어 보인다.
//  - /Opt 는 걸린 항목만 뺀 새 배열을 칸에 단다. 뺀 항목이 /V 이면(내보낼 값 — 쌍이면 첫 글, 아니면 그 글) 값도 지운다. 차례 번호 /I 는 옛 차례라 뺀다.
//    항목을 하나라도 빼면 위젯 /AP 도 지운다(고침 1 I1 — 목록 상자의 모양은 보이는 항목을 모두 그린다).
//  - /TU 는 열쇠만 지운다.
// 칸 사전은 결과 문서의 그 칸 하나뿐이라(쪽마다 사본이 없다) 제자리에서 고친다 — 같은 칸을 쓰는 모든 쪽에서 값이 빠져야 한다.
// 아래 훑기는 칸 나무와 같은 한도(FORM_MAX_NODES·FORM_MAX_DEPTH)를 지킨다.
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFString } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject, PDFRef } from "@cantoo/pdf-lib";
import { annotsOn } from "./build-annots.ts";
import { FORM_MAX_DEPTH, FORM_MAX_NODES } from "./build-forms.ts";
import { N } from "./pdf-name.ts";
import { hasName, lookupAs } from "./pdf-lookup.ts";
import { decodePdfText } from "./pdf-text-string.ts";

/** 칸 → /Parent 사슬로 그 칸에 닿는 결과 쪽 위젯들. limited = 사슬 걸음 수가 한도(FORM_MAX_NODES)를 넘어 다 담지 못했다(양식 출처를 limited 로) */
export interface WidgetIndex { readonly byField: ReadonlyMap<PDFDict, readonly PDFDict[]>; readonly limited: boolean }
/** 빈 표(칸 곳이 없으면 만들지 않는다 — 최종 고침 I3) */
export const NO_WIDGETS: WidgetIndex = { byField: new Map(), limited: false };

/**
 * 결과 쪽 위젯마다 자기와 /Parent 사슬(깊이 FORM_MAX_DEPTH, 고리에서 멈춤)의 사전에 그 위젯을 단 표. 목록은 제자리에 더한다(최종 고침 I3 —
 * 한 부모 아래 위젯이 많아도 제곱이 되지 않게). 사슬 걸음 합이 max 를 넘으면 거기서 멈추고 limited
 */
export function widgetIndex(c: PDFContext, kept: readonly PDFRef[], max: number = FORM_MAX_NODES): WidgetIndex {
  const out = new Map<PDFDict, PDFDict[]>();
  let steps = 0;
  for (const w of annotsOn(c, kept).keys()) {
    if (!hasName(w, "Subtype", "Widget")) continue;
    const seen = new Set<PDFDict>();
    for (let node: PDFDict | undefined = w, depth = 1; node !== undefined && !seen.has(node) && depth <= FORM_MAX_DEPTH; depth++) {
      if (++steps > max) return { byField: out, limited: true };
      seen.add(node);
      const list = out.get(node);
      if (list === undefined) out.set(node, [w]);
      else list.push(w);
      node = lookupAs(c, node.get(N("Parent")), PDFDict);
    }
  }
  return { byField: out, limited: false };
}

/** 칸(또는 위젯)과 그 아래(/Kids)의 위젯 + 표에서 /Parent 로 닿는 결과 쪽 위젯 — 한도 안에서, 겹침 없이 */
export function widgetsOf(c: PDFContext, field: PDFDict, index: WidgetIndex): PDFDict[] {
  const out = new Set<PDFDict>(index.byField.get(field) ?? []);
  const seen = new Set<PDFDict>();
  const stack: [PDFDict, number][] = [[field, 1]];
  while (stack.length > 0 && seen.size < FORM_MAX_NODES) {
    const [d, depth] = stack.pop() as [PDFDict, number];
    if (seen.has(d) || depth > FORM_MAX_DEPTH) continue;
    seen.add(d);
    if (hasName(d, "Subtype", "Widget")) out.add(d);
    for (const raw of lookupAs(c, d.get(N("Kids")), PDFArray)?.asArray() ?? []) {
      const kid = lookupAs(c, raw, PDFDict);
      if (kid !== undefined) stack.push([kid, depth + 1]);
    }
  }
  return [...out];
}

/** 칸의 모든 위젯 /AP 를 지운다 */
export function clearAppearances(c: PDFContext, field: PDFDict, index: WidgetIndex): void {
  for (const w of widgetsOf(c, field, index)) w.delete(N("AP"));
}

/** 칸의 두 값과 /RV, 그 칸 모든 위젯의 /AP 를 지운다(고침 1 — 걸린 열쇠만이 아니라 두 값 다: 브리프 「두 값과 … /AP」) */
export function emptyField(c: PDFContext, field: PDFDict, index: WidgetIndex): void {
  for (const k of ["V", "DV", "RV"]) field.delete(N(k));
  clearAppearances(c, field, index);
}

/** 글 값(문자열·이름)의 글. 그 밖은 undefined */
function valueText(c: PDFContext, v: PDFObject | undefined): string | undefined {
  const x = c.lookup(v);
  return x instanceof PDFString || x instanceof PDFHexString || x instanceof PDFName ? decodePdfText(x) : undefined;
}

/** /Opt 의 항목들(간접이면 따라감) */
const optItems = (c: PDFContext, field: PDFDict): PDFObject[] => lookupAs(c, field.get(N("Opt")), PDFArray)?.asArray() ?? [];

/** /Opt 의 그 차례 항목들 가운데 /V(하나 또는 배열)가 고른 것이 있는가 — 지우기 전에 판정한다(대상 모으기와 dropOptItems 가 함께 쓴다) */
export function optIsValue(c: PDFContext, field: PDFDict, indices: readonly number[]): boolean {
  const v = c.lookup(field.get(N("V")));
  const chosen = new Set((v instanceof PDFArray ? v.asArray() : [v]).map((x) => valueText(c, x)).filter((t) => t !== undefined));
  const items = optItems(c, field);
  return indices.some((i) => {
    const item = c.lookup(items[i]);
    return chosen.has(valueText(c, item instanceof PDFArray ? item.get(0) : item) as string);
  });
}

/** /Opt 에서 그 차례 항목들을 뺀 새 배열을 단다(/I 도 뺀다). 뺀 항목 수와 그 가운데 /V 가 있었는가 */
export function dropOptItems(c: PDFContext, field: PDFDict, indices: readonly number[]): { removed: number; wasValue: boolean } {
  const wasValue = optIsValue(c, field, indices);
  const items = optItems(c, field);
  const gone = new Set(indices.filter((i) => i >= 0 && i < items.length));
  if (gone.size === 0) return { removed: 0, wasValue: false };
  field.set(N("Opt"), c.obj(items.filter((_, i) => !gone.has(i))));
  field.delete(N("I"));
  return { removed: gone.size, wasValue };
}
