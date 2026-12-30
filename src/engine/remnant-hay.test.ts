// 결과 쪽 글의 둘째 층(5단계 B3 과제 5 — 계획 D6 ②·D21): remnantHay(남은 곳 찾기 접기)와 findHay(찾기 창 규칙).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import { findHay, remnantHay } from "./remnant-hay.ts";
import { lineDoc, simpleFont, toUnicodeCMap, widthsOf } from "./test-support/line-docs.ts";
import { pageGlyphsOf, remnantDoc } from "./test-support/remnant-docs.ts";

test("remnantHay: 공백을 버리고 라틴만 소문자, 단위마다 글자 번호", async () => {
  const hay = remnantHay(await pageGlyphsOf(await remnantDoc([["KIM 7731"]])));
  assert.equal(hay.text, "kim7731");
  assert.deepEqual([...hay.glyphOf], [0, 1, 2, 4, 5, 6, 7]);
});

test("remnantHay: 줄 끝 하이픈은 다음 줄이 있으면 넣지 않고 줄을 잇는다", async () => {
  const hay = remnantHay(await pageGlyphsOf(await remnantDoc([["call KIM-", "7731 now"]])));
  assert.equal(hay.text, "callkim7731now");
  assert.ok(!hay.glyphOf.includes(8), "하이픈 글자(8)는 들지 않는다");
});

test("remnantHay: 쪽 마지막 줄 끝 하이픈과 줄 가운데 하이픈은 그대로", async () => {
  assert.equal(remnantHay(await pageGlyphsOf(await remnantDoc([["A-B", "KIM-"]]))).text, "a-bkim-");
});

test("remnantHay: 대응 없는 글자는 말과 맞지 않는 글자 하나(\uFFFD)", async () => {
  // ToUnicode 없이 /Differences 의 모르는 이름 — 그 글자는 대응이 없다
  const doc = await lineDoc(["BT /F1 20 Tf 100 600 Td (K) Tj /F2 20 Tf (A) Tj /F1 20 Tf (M) Tj ET"], (c) => ({
    F1: simpleFont(c, { widths: widthsOf({}, 32, 126), embedded: true }),
    F2: simpleFont(c, { widths: widthsOf({}, 32, 126), embedded: true, encoding: { Type: "Encoding", Differences: [65, "zzqunknown"] } }),
  }));
  assert.equal(remnantHay(await pageGlyphsOf(doc)).text, "k\uFFFDm");
});

test("findHay: \"Kim  7731\" 줄을 찾기 창 규칙 \"kim 7731\" 로 찾고 글자 단위로 되짚는다", async () => {
  const pg = await pageGlyphsOf(await remnantDoc([["Kim  7731"]]));
  const hay = findHay(pg);
  const at = hay.text.indexOf("kim 7731");
  assert.ok(at >= 0, `찾지 못함: ${JSON.stringify(hay.text)}`);
  // 글자: K0 i1 m2 ␠3 ␠4 7₅ 7₆ 3₇ 1₈ — 두 공백은 하나로 접히고 그 단위는 첫 공백 글자로
  assert.deepEqual([...hay.glyphOf.slice(at, at + 8)], [0, 1, 2, 3, 5, 6, 7, 8]);
  assert.equal(hay.glyphOf.length, hay.text.length);
});

test("findHay: 가상의 공백(gap)과 줄 사이를 공백 하나로, 그 단위는 앞 글자로", async () => {
  const doc = await remnantDoc([["x"]]);
  doc.getPage(0).node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(
    "BT /F1 20 Tf 100 700 Td [(KIM) -500 (77)] TJ 0 -30 Td (31) Tj ET",
  )));
  const hay = findHay(await pageGlyphsOf(doc));
  assert.equal(hay.text, "kim 77 31 ");
  assert.deepEqual([...hay.glyphOf], [0, 1, 2, 2, 3, 4, 4, 5, 6, 6]);
});

test("I3 줄 끝 하이픈 뒤 같은 줄에 공백 글자만 남았으면 줄 끝 하이픈", async () => {
  assert.equal(remnantHay(await pageGlyphsOf(await remnantDoc([["call KIM- ", "7731 now"]]))).text, "callkim7731now");
  // 쪽 마지막 줄이면 남긴다
  assert.equal(remnantHay(await pageGlyphsOf(await remnantDoc([["KIM-  "]]))).text, "kim-");
});

/** e 와 결합 부호 U+0301 을 다른 글자(코드 0x65·0x41)로 매핑한 문서 — "cafe" + 부호 */
const nfdDoc = () => lineDoc(["BT /F1 20 Tf 100 700 Td (cafeA) Tj ET"], (c) => ({
  F1: simpleFont(c, { widths: widthsOf({}, 32, 126), embedded: true, toUnicode: toUnicodeCMap({ 0x63: "c", 0x61: "a", 0x66: "f", 0x65: "e", 0x41: "́" }, 1) }),
}));

test("M1 결합 부호가 다른 글자로 나뉘어도 NFC 로 접는다 — café 단위는 e(3)~부호(4)", async () => {
  const hay = remnantHay(await pageGlyphsOf(await nfdDoc()));
  assert.equal(hay.text, "café");
  assert.deepEqual([...hay.glyphOf], [0, 1, 2, 3]);
  assert.deepEqual([...hay.glyphEnd], [0, 1, 2, 4]);
});

test("M2 findHay: 두 글자에 걸친 묶음의 단위는 끝 글자까지 가리킨다", async () => {
  const hay = findHay(await pageGlyphsOf(await nfdDoc()));
  const at = hay.text.indexOf("caf");
  assert.ok(at >= 0);
  assert.equal(hay.text.slice(at, at + 4), "caf\u00E9");
  assert.equal(hay.glyphOf[at + 3], 3, "é 는 e 글자(3)에서 시작");
  assert.equal(hay.glyphEnd[at + 3], 4, "é 는 부호 글자(4)까지");
});
