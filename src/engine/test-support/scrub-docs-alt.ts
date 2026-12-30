// 엔진 시험 전용(5단계 B3 과제 10 고침 1): 대체 글 지우기의 까다로운 꼴 — 쪽 자원을 폼도 가리킴(C1), /OC 이름 속성(I2), 렉서가 읽지 못하는
// 인라인 사전(I3). 제품 코드가 import 하지 않는다. 쪽 글·영역·말은 scrub-docs.ts 와 같다.
import { PDFArray, PDFName, PDFString } from "@cantoo/pdf-lib";
import { remnantDoc } from "./remnant-docs.ts";
import { PLANT } from "./scrub-docs.ts";

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

/**
 * 쪽 자원 사전 R(간접)의 /Properties P0 = { ActualText PLANT, Lang en }. 쪽 내용이 /Span /P0 BDC 를 쓰고 폼 Fm 을 그린다. Fm 의 /Resources 도 R 이다.
 * formUses 면 폼 내용도 /Span /P0 BDC 를 쓴다(안쪽 쓰임 — 원본에서 지우므로 altKept 가 아니다)
 */
export async function sharedResDoc(formUses = false): Promise<Uint8Array> {
  const doc = await remnantDoc([["plain"]]);
  const c = doc.context;
  const node = doc.getPage(0).node;
  const res = node.Resources()!.clone(c);
  const resRef = c.register(res);
  res.set(PDFName.of("Properties"), c.obj({ P0: c.register(c.obj({ ActualText: PDFString.of(PLANT), Lang: PDFString.of("en") })) }));
  const body = `${formUses ? "/Span /P0 BDC EMC " : ""}0 0 m 5 5 l S`;
  const fm = c.register(c.stream(enc(body), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10], Resources: resRef }));
  res.set(PDFName.of("XObject"), c.obj({ Fm: fm }));
  node.set(PDFName.of("Resources"), resRef);
  node.lookup(PDFName.of("Contents"), PDFArray).push(c.register(c.stream(enc("/Span /P0 BDC EMC q 1 0 0 1 300 300 cm /Fm Do Q"))));
  return doc.save({ useObjectStreams: false });
}

/** 숨긴 층 OCG(/ActualText PLANT — /OCProperties /OCGs 에 등록, /D /OFF)를 쪽 /Properties L0 으로 /OC /L0 BDC 로 쓴다 */
export async function ocDoc(): Promise<Uint8Array> {
  const doc = await remnantDoc([["plain"]]);
  const c = doc.context;
  const ocg = c.register(c.obj({ Type: "OCG", Name: PDFString.of("L"), ActualText: PDFString.of(PLANT) }));
  doc.catalog.set(PDFName.of("OCProperties"), c.obj({ OCGs: [ocg], D: { OFF: [ocg] } }));
  const node = doc.getPage(0).node;
  const res = node.Resources()!.clone(c);
  res.set(PDFName.of("Properties"), c.obj({ L0: ocg }));
  node.set(PDFName.of("Resources"), res);
  node.lookup(PDFName.of("Contents"), PDFArray).push(c.register(c.stream(enc("/OC /L0 BDC 0 0 m 50 50 l S EMC"))));
  return doc.save({ useObjectStreams: false });
}

/** 객체 파서는 읽고 내용 렉서는 읽지 못하는 인라인 사전(간접 참조 꼴 /Foo 1 0 R)에 /ActualText PLANT */
export async function lexBadDoc(): Promise<Uint8Array> {
  const doc = await remnantDoc([["plain"]]);
  const c = doc.context;
  doc.getPage(0).node.lookup(PDFName.of("Contents"), PDFArray).push(c.register(c.stream(enc(`/Span << /ActualText (${PLANT}) /Foo 1 0 R >> BDC EMC`))));
  return doc.save({ useObjectStreams: false });
}
