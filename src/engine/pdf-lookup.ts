// 형을 확인하며 따라가기(간접이면 대상). 기대한 형이 아니면 undefined — 던지지 않는다.
// pdf-lib 설치본(2.11.1) PDFContext.lookupMaybe 는 값이 없을 때만 undefined 이고 형이 다르면 UnexpectedObjectTypeError 를 던진다
// (es/core/PDFContext.js). 자원 그래프에는 사전 자리에 이름이 오는 정상 값(/SMask /None 등)이 흔해서, 그대로 쓰면 저장이 거짓으로 실패한다.
import { PDFName } from "@cantoo/pdf-lib";
import type { PDFContext, PDFDict, PDFObject } from "@cantoo/pdf-lib";

export function lookupAs<T extends PDFObject>(ctx: PDFContext, value: PDFObject | undefined, type: Function & { prototype: T }): T | undefined {
  const o = ctx.lookup(value);
  return o instanceof type ? (o as T) : undefined;
}

/**
 * dict 의 key 값이 이름 name 인가 — 값이 간접 객체(이름을 가리키는 참조)여도 풀어서 본다. 뷰어(PDF.js Dict.get·poppler)는 참조를 풀어
 * 읽으므로 /Subtype·/S 같은 이름을 직접 값으로만 비교하면 뷰어와 다른 판정이 된다(과제 6 재검토 M-B·수정 3회차)
 */
export function hasName(dict: PDFDict | undefined, key: string, name: string): boolean {
  return dict !== undefined && dict.lookup(PDFName.of(key)) === PDFName.of(name);
}
