import { test } from "node:test";
import assert from "node:assert/strict";
import { xmlText } from "./xml-text.ts";

test("xmlText: 꼬리표를 공백으로, 속성 값과 엔티티를 글로", () => {
  const t = xmlText('<x:xmpmeta><rdf:Description pdf:Author="홍&amp;길동"><dc:title>KIM&#x2D;7731 &lt;a&gt;</dc:title></rdf:Description></x:xmpmeta>');
  assert.match(t, /홍&길동/);
  assert.match(t, /KIM-7731 <a>/);
  assert.doesNotMatch(t, /xmpmeta|Description|dc:title/);
});

test("xmlText: 작은따옴표 속성, 10진 엔티티, 모르는 엔티티는 그대로", () => {
  const t = xmlText("<a b='x&#45;y' c=\"&foo; &#xFFFFFFF;\">z</a>");
  assert.match(t, /x-y/);
  assert.match(t, /&foo; &#xFFFFFFF;/);
  assert.match(t, /z/);
});

test("xmlText: 속성 값 안의 > 에서 꼬리표가 끊기지 않는다", () => {
  const t = xmlText('<a title="1 > 0 홍길동">본문</a>');
  assert.match(t, /1 > 0 홍길동/);
  assert.match(t, /본문/);
  assert.doesNotMatch(t, /title=/);
});

test("xmlText: 닫히지 않은 꼬리표·CDATA 의 나머지도 글로 남긴다", () => {
  assert.match(xmlText('<a>앞</a><b c="홍길동'), /홍길동/);
  assert.match(xmlText("<a><![CDATA[KIM-7731"), /KIM-7731/);
});

test("xmlText: 닫는 > 가 없는 < 가 많아도 한 번 훑고 끝난다", () => {
  const started = performance.now();
  const t = xmlText(`${"<".repeat(1_000_000)}"`);
  assert.ok(t.length >= 1_000_000);
  assert.ok(performance.now() - started < 2000);
});

test("xmlText: CDATA 와 주석 안의 글도 글로(CDATA 는 엔티티를 풀지 않는다)", () => {
  const t = xmlText("<a><![CDATA[KIM-7731 <b> &amp;]]></a><!-- 010-0000-0000 -->");
  assert.match(t, /KIM-7731 <b> &amp;/);
  assert.match(t, /010-0000-0000/);
});

test("xmlText: 꼬리표가 아닌 < 는 글로 두고 뒤의 글을 놓치지 않는다(검토 M3)", () => {
  const t = xmlText("<t>홍길동 < 비밀값</t><u>1<2 &lt; 3</u>");
  assert.match(t, /홍길동 < 비밀값/);
  assert.match(t, /1<2 < 3/);
  assert.doesNotMatch(t, /<\/?[tu]>/);
});

test("xmlText: CDATA 글은 제자리에 둔다 — 엔티티와 CDATA 가 나눈 말도 이어진다(과제 7 고침 1 M4)", () => {
  assert.match(xmlText("<p>KIM&#45;<![CDATA[77]]>31</p>").replace(/\s/g, ""), /KIM-7731/);
});

test("xmlText: 주석은 제자리에 글을 넣지 않아 앞뒤 글이 이어지고, 주석 글은 끝에 덧붙인다(과제 7 고침 2 I2)", () => {
  const t = xmlText("<p>홍길<!--a-->동</p>");
  assert.match(t.replace(/\s/g, ""), /^홍길동/);
  assert.match(t, /a/);
});

test("xmlText: CDATA 앞뒤 글과 엔티티가 이어 붙지 않는다(과제 7 고침 2 m9)", () => {
  assert.doesNotMatch(xmlText("<p>&#4<![CDATA[5;]]></p>"), /-/);
  assert.match(xmlText("<p>&#4<![CDATA[5;]]></p>"), /&#45;/);
  assert.doesNotMatch(xmlText("<p><![CDATA[&#4]]>5;</p>"), /-/);
});
