// 쪽 내용에 덧붙이기(3단계 계획 설계 결정 11·13, 스펙 5.1): 기존 쪽 내용을 q…Q 로 감싸 그래픽 상태를 닫고 뒤에 새 내용을 붙인다.
// 2단계 위젯 굳히기(build-flatten.ts)와 3단계 개체 써넣기(draw-objects.ts)가 함께 쓴다. 원래 내용 스트림 객체는 그대로 두고
// /Contents 배열만 [q 스트림, …원래, 덧붙인 스트림] 으로 바꾼다(짝 없는 Q 가 있는 스트림만 그 Q 를 지운 사본으로).
import { PDFArray, PDFDict, PDFRef } from "@cantoo/pdf-lib";
import type { PDFContext, PDFObject } from "@cantoo/pdf-lib";
import { pageResources } from "./build-resource-graph.ts";
import { contentBalance, joinedBalance, withoutExcessQ } from "./content-balance.ts";
import { N } from "./pdf-name.ts";
import { lookupAs } from "./pdf-lookup.ts";

export type ResourceCategory = "XObject" | "Properties" | "Font" | "ExtGState";

/** 쪽 자원을 얕게 복사하고 범주 하위 사전도 복사해, 겹치지 않는 새 이름으로 값을 넣는다(나눠 쓰는 사전은 고치지 않는다) */
export class PageNames {
  private readonly res: PDFDict;
  private readonly subs = new Map<string, PDFDict>();
  private readonly named = new Map<PDFObject, string>();
  private readonly c: PDFContext;

  constructor(c: PDFContext, leaf: PDFDict) {
    this.c = c;
    this.res = pageResources(c, leaf)?.clone(c) ?? c.obj({});
    leaf.set(N("Resources"), this.res);
  }

  /** 같은 값(같은 객체)은 같은 이름 하나로 */
  add(cat: ResourceCategory, prefix: string, value: PDFObject): string {
    const known = this.named.get(value);
    if (known !== undefined) return known;
    let sub = this.subs.get(cat);
    if (sub === undefined) {
      sub = lookupAs(this.c, this.res.get(N(cat)), PDFDict)?.clone(this.c) ?? this.c.obj({});
      this.res.set(N(cat), sub);
      this.subs.set(cat, sub);
    }
    let k = 0;
    while (sub.has(N(`${prefix}${k}`))) k++;
    sub.set(N(`${prefix}${k}`), value);
    this.named.set(value, `${prefix}${k}`);
    return `${prefix}${k}`;
  }
}

/**
 * 기존 내용을 q…Q 로 감싸고 body(names) 가 만든 연산자를 뒤에 붙인다. 감싸기: 넘치는 Q 는 지운 사본으로 바꾸고(뷰어처럼 없는 것으로),
 * 앞에 q 하나, 뒤에 기존 내용이 열어 둔 것(q·BT·BMC/BDC·BX)을 열린 차례의 역순으로 닫고(Q·ET·EMC·EX — content-balance.ts)
 * 마지막에 우리 q 를 닫는 Q. 그래서 덧붙인 내용은 원래 내용의 그래픽 상태·글자 개체·표시 내용(꺼진 층·구조 요소)·호환 구역 밖에 있다.
 * 내용을 읽지 못하면 false 이고 아무것도 바꾸지 않는다(감싸기를 보장할 수 없다 — 부르는 쪽이 정한다). 스트림을 하나씩 세다 읽지
 * 못하면 이어 붙여 다시 센다(joinedBalance). 내용이 끝에 연산자 없는 피연산자를 남기면 뷰어가 이어지는 첫 닫기 연산에 그것을 붙이는데,
 * PDF.js·poppler 모두 넘치는 피연산자를 버리고 그 연산을 실행한다(수정 1회차에서 확인) — 거절하지 않는다.
 * 꼬리 스트림은 압축하지 않는다: 2단계 굳히기의 출력 바이트를 바꾸지 않기 위해서다(저장 때의 압축은 pdf-lib 에 맡긴다).
 */
export function wrapAndAppend(c: PDFContext, leaf: PDFDict, body: (names: PageNames) => string): boolean {
  const contents = leaf.get(N("Contents"));
  const list = contents === undefined ? [] : c.lookup(contents) instanceof PDFArray ? (c.lookup(contents) as PDFArray).asArray() : [contents];
  const streams = list.map((x) => c.lookup(x) as PDFObject);
  const bal = contentBalance(streams) ?? joinedBalance(streams);
  if (bal === null) return false;
  const names = new PageNames(c, leaf);
  const text = body(names);
  const head = c.register(c.stream("q\n"));
  const tail = c.register(c.stream(`\n${bal.closing.map((op) => `${op}\n`).join("")}Q\n${text}\n`));
  leaf.set(N("Contents"), c.obj([head, ...withoutExcessQ(c, list, bal), tail]));
  return true;
}

/** wrapAndAppend 가 방금 덧붙인 꼬리 스트림(쪽 /Contents 직접 배열의 마지막 원소 — 5단계 B1 개정 1 I2 의 ownStart). 없으면 null */
export function appendedTail(leaf: PDFDict): PDFRef | null {
  const contents = leaf.get(N("Contents"));
  const last = contents instanceof PDFArray && contents.size() > 0 ? contents.get(contents.size() - 1) : undefined;
  return last instanceof PDFRef ? last : null;
}
