// 5단계 B3 과제 17 고침 1(E1·E2): 문서 정보 지우기의 두 틈.
// E1 — /ModDate 는 남은 곳의 곳이 아니다: 저장이 늘 마지막에 새 값으로 덮으므로(build.ts touchModDate) 확인 창 셈과 저장 셈 모두에서 뺀다.
// E2 — 지우는 /Info 열쇠의 값이 간접 글 객체(배열·사전 안 포함)이면 그 객체를 빈 글로 바꾼다 — 다른 주인(카탈로그의 다른 열쇠 등)이 같은
// 객체를 가리켜도 말이 남지 않는다. 글이 아닌 간접 객체는 건드리지 않는다. 셈 단위는 그대로 열쇠.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFNumber, PDFString } from "@cantoo/pdf-lib";
import { appearsAnywhereMany } from "./test-support/leak-search.ts";
import { reopen } from "./test-support/redact-docs.ts";
import { remnantDoc } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731 } from "./test-support/remnant-session.ts";
import { scrubFlow } from "./test-support/scrub-flow.ts";

const MOD = "D:20250101KIM7731";
const ALIAS = "KIM-7731-alias", INNER = "KIM-7731-inner";

/** 1쪽 "KIM 7731". /Info: ModDate(말), Custom → 간접 글(카탈로그 /PieceInfoAlias 도 가리킴), Arr → [간접 글(카탈로그 /ArrAlias 도)], Num → 간접 수(걸린 말과 함께 — 카탈로그 /NumAlias 도) */
async function sharedDoc() {
  const doc = await remnantDoc([["KIM 7731"]]);
  const c = doc.context;
  const alias = c.register(PDFString.of(ALIAS)), inner = c.register(PDFString.of(INNER)), num = c.register(PDFNumber.of(7731));
  c.trailerInfo.Info = c.register(c.obj({ ModDate: PDFString.of(MOD), Custom: alias, Arr: [inner, num], Producer: PDFString.of("x") }));
  doc.catalog.set(PDFName.of("PieceInfoAlias"), alias);
  doc.catalog.set(PDFName.of("ArrAlias"), inner);
  doc.catalog.set(PDFName.of("NumAlias"), num);
  return doc;
}

async function scrubbed() {
  const doc = await sharedDoc();
  const before = await doc.save({ useObjectStreams: false });
  const flow = await scrubFlow(doc);
  const { state, remnants } = await flow.apply(flow.state, [["a:0", AREA_KIM_7731]], { docInfo: true });
  return { before, remnants, out: await flow.build(state) };
}

test("E1: /ModDate 에 말이 있어도 확인 창 셈 = 저장 셈(ModDate 는 세지 않는다), 저장 바이트에 원래 ModDate 가 없다", async () => {
  const { before, remnants, out } = await scrubbed();
  assert.deepEqual(out.detail.scrubs?.docInfo, remnants.scrubsIf.docInfo);
  assert.equal((await appearsAnywhereMany(before, [MOD])).size, 1, "대조 실패 — 입력에 ModDate 가 없다");
  assert.deepEqual([...(await appearsAnywhereMany(out.saved, [MOD]))], []);
  const info = (await reopen(out.saved)).context;
  assert.ok(info.lookup(info.trailerInfo.Info, PDFDict).has(PDFName.of("ModDate")), "저장은 ModDate 를 새로 적는다");
});

test("E2: 다른 주인도 가리키는 간접 글(바로·배열 안)은 비워져 말이 남지 않고, 간접 수는 그대로, 셈은 열쇠 단위로 같다", async () => {
  const { before, remnants, out } = await scrubbed();
  assert.equal((await appearsAnywhereMany(before, [ALIAS, INNER])).size, 2, "대조 실패");
  assert.deepEqual([...(await appearsAnywhereMany(out.saved, [ALIAS, INNER]))], [], "공유한 간접 글이 남았다");
  assert.deepEqual(out.detail.scrubs?.docInfo, remnants.scrubsIf.docInfo);
  assert.equal(remnants.scrubsIf.docInfo.bySource.info, 2, "Custom·Arr 두 열쇠");
  const doc = await reopen(out.saved);
  assert.equal(doc.catalog.lookup(PDFName.of("NumAlias"), PDFNumber).asNumber(), 7731, "글이 아닌 간접 객체를 건드렸다");
  assert.equal(doc.catalog.lookup(PDFName.of("PieceInfoAlias"), PDFString).decodeText(), "");
});
