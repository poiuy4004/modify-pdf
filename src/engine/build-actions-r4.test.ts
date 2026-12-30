// 엔진 재검토 r4 I1(+ Minor 6 순환은 뺀 수에 세지 않음): /AA(추가 동작 사전) 안의 동작을 일부만 거른 경우(대상 일부가 지운 쪽 칸)에도 거른 사본이 실제로 달려야 한다.
// 그러지 않으면 지운 쪽 칸 값이 동작을 거쳐 남거나(기준 (나)), 지운 쪽 위젯 모양까지 따라와 마지막 그물이 정상 문서를 실패시킨다(기준 (다)).
// 자리 셋(링크 /AA /E, 쪽 /AA /O, 카탈로그 /AA /WC) × 지운 쪽 위젯 /AP 유무.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFString } from "@cantoo/pdf-lib";
import type { PDFObject } from "@cantoo/pdf-lib";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { annotsOf, keepPages, load, name } from "./test-support/build7.ts";
import { S, acroForm, link, pagesDoc, pg, textWidget } from "./test-support/fix7-docs.ts";

type Place = "link" | "page" | "catalog";
const KEY: Record<Place, string> = { link: "E", page: "O", catalog: "WC" };

/** 2쪽: 쪽0 칸 a, 쪽1 칸 b(값 비밀, 모양 선택). place 의 /AA 에 ResetForm /Fields [a, b] */
const aaDoc = (place: Place, withAp: boolean): Promise<Uint8Array> => pagesDoc(2, (p) => {
  const w0 = textWidget(p, pg(p, 0), "a", { V: S("A-KEEP") });
  const w1 = textWidget(p, pg(p, 1), "b", { V: S("V-DEL-SECRET") }, withAp ? "AP-DEL-SECRET" : undefined);
  acroForm(p, [w0, w1]);
  const aa = p.ctx.obj({ [KEY[place]]: { S: "ResetForm", Fields: [w0, w1] } });
  if (place === "link") link(p, pg(p, 0), { AA: aa });
  else if (place === "page") p.ctx.lookup(pg(p, 0), PDFDict).set(name("AA"), aa);
  else p.doc.catalog.set(name("AA"), aa);
});

/** 결과에서 그 자리의 /AA 동작 사전 */
function aaAction(doc: Awaited<ReturnType<typeof load>>, place: Place): PDFDict {
  const holder = place === "link" ? (annotsOf(doc, 0).find((a) => a.get(name("Subtype")) === name("Link")) as PDFDict)
    : place === "page" ? (doc.getPages()[0]?.node as PDFDict) : doc.catalog;
  const aa = doc.context.lookup(holder.get(name("AA")), PDFDict);
  return doc.context.lookup(aa.get(name(KEY[place])), PDFDict);
}

for (const place of ["link", "page", "catalog"] as const) for (const withAp of [false, true]) {
  test(`/AA 부분 거르기(${place}, 지운 쪽 모양 ${withAp ? "있음" : "없음"}): 저장되고 지운 칸 값·모양이 없으며 남긴 칸만 가리킨다`, async () => {
    const out = await keepPages(await aaDoc(place, withAp), [0]);
    for (const needle of ["V-DEL-SECRET", "AP-DEL-SECRET"]) assert.equal(await appearsAnywhere(out.bytes, needle), false, needle);
    const doc = await load(out.bytes);
    const action = aaAction(doc, place);
    assert.equal(action.get(name("S")), name("ResetForm"));
    const fields = doc.context.lookup(action.get(name("Fields")), PDFArray).asArray();
    assert.equal(fields.length, 1);
    const kept = doc.context.lookup(fields[0] as PDFObject, PDFDict);
    assert.equal((kept.get(name("T")) as PDFString).decodeText(), "a");
    assert.equal(out.detail.removedActions, 0); // 동작은 남았다(대상 일부만 빠짐)
  });
}

test("지운 것과 무관한 동작 /Next 순환(URI→URI→처음)을 끊어도 뺀 동작으로 세지 않는다(재검토 r4 Minor 6) — 두 URI 는 남는다", async () => {
  const bytes = await pagesDoc(2, (p) => {
    const a1 = p.ctx.nextRef(), a2 = p.ctx.nextRef();
    p.ctx.assign(a1, p.ctx.obj({ S: "URI", URI: S("https://a.test/"), Next: a2 }));
    p.ctx.assign(a2, p.ctx.obj({ S: "URI", URI: S("https://b.test/"), Next: a1 }));
    link(p, pg(p, 0), { A: a1 });
  });
  const out = await keepPages(bytes, [0]);
  assert.equal(out.detail.removedActions, 0);
  assert.ok(!out.notices.includes("actions-removed"));
  const doc = await load(out.bytes);
  const first = doc.context.lookup(annotsOf(doc, 0)[0]?.get(name("A")), PDFDict);
  const second = doc.context.lookup(first.get(name("Next")), PDFDict);
  assert.deepEqual([first, second].map((a) => (a.get(name("URI")) as PDFString).decodeText()), ["https://a.test/", "https://b.test/"]);
});
