// 5단계 B3 최종 고침(T17 m5): /Info 값이 다른 주인도 가리키는 간접 배열·사전이고 그 안에 **직접 글**이 있으면, 열쇠만 지워서는 다른 주인 쪽에 글이 남는다.
// 말이 걸린 직접 글은 그 자리(배열 칸·사전 열쇠)에서 빈 글로 바꾼다. 말이 없는 직접 글과 /Info 만 가진 직접 배열은 건드리지 않는다. 셈은 열쇠 단위 그대로.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFName, PDFString } from "@cantoo/pdf-lib";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { remnantDoc } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731 } from "./test-support/remnant-session.ts";
import { scrubFlow } from "./test-support/scrub-flow.ts";

const IN_ARR = "KIM-7731-arr", IN_DICT = "KIM-7731-dict", PLAIN = "plain-shared";

/** /Info: Arr → 간접 배열 [(IN_ARR) (PLAIN)] (카탈로그 /ArrAlias 도), Dict → 간접 사전 << /V (IN_DICT) >> (카탈로그 /DictAlias 도) */
async function sharedDirectDoc() {
  const doc = await remnantDoc([["KIM 7731"]]);
  const c = doc.context;
  const arr = c.register(c.obj([PDFString.of(IN_ARR), PDFString.of(PLAIN)]));
  const dict = c.register(c.obj({ V: PDFString.of(IN_DICT) }));
  c.trailerInfo.Info = c.register(c.obj({ Arr: arr, Dict: dict }));
  doc.catalog.set(PDFName.of("ArrAlias"), arr);
  doc.catalog.set(PDFName.of("DictAlias"), dict);
  return doc;
}

test("m5: 공유 간접 배열·사전 안의 말 걸린 직접 글은 비워지고, 말 없는 직접 글은 그대로, 셈은 열쇠 단위로 같다", async () => {
  const doc = await sharedDirectDoc();
  const before = await doc.save({ useObjectStreams: false });
  const flow = await scrubFlow(doc);
  const { state, remnants } = await flow.apply(flow.state, [["a:0", AREA_KIM_7731]], { docInfo: true });
  const out = await flow.build(state);
  assert.equal((await appearsAnywhereMany(before, [IN_ARR, IN_DICT])).size, 2, "대조 실패");
  assert.deepEqual([...(await appearsAnywhereMany(out.saved, [IN_ARR, IN_DICT]))], [], "공유한 간접 배열·사전 안의 직접 글이 남았다");
  assert.deepEqual(out.detail.scrubs?.docInfo, remnants.scrubsIf.docInfo);
  const again = await reopen(out.saved);
  const arr = again.catalog.lookup(PDFName.of("ArrAlias"), PDFArray);
  assert.equal(arr.lookup(1, PDFString).decodeText(), PLAIN, "말 없는 직접 글을 건드렸다");
  assert.equal(again.catalog.lookup(PDFName.of("DictAlias"), PDFDict).lookup(PDFName.of("V"), PDFString).decodeText(), "");
});
