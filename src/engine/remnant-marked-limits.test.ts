// 5단계 B3 최종 고침(미뤄 둔 T10 M6·M7): 읽지 못한 인라인 속성 사전은 대체 글 열쇠가 보일 때만 읽지 못함으로 세고,
// 안쪽 쓰임 이름 사전의 셈은 문자열 상한을 사전마다가 아니라 모두 함께 지킨다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, PDFString } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { markedSeen, scanMarked } from "./remnant-marked.ts";

const index = buildTermIndex(["kim7731"]);

async function pageWith(body: string) {
  const doc = await PDFDocument.create();
  const p = doc.addPage();
  p.node.set(PDFName.of("Contents"), doc.context.register(doc.context.stream(new TextEncoder().encode(body))));
  return { doc, leaf: p.node };
}

test("M6: 못 읽는 인라인 사전 — 대체 글 열쇠가 없으면 0, 있으면 읽지 못함 1", async () => {
  const none = await pageWith("/Span <</MCID 0 /Foo ] >> BDC EMC");
  assert.equal(scanMarked(none.doc, none.leaf, index).scan.unreadable, 0);
  const alt = await pageWith("/Span <</ActualText (x) /Foo ] >> BDC EMC");
  assert.equal(scanMarked(alt.doc, alt.leaf, index).scan.unreadable, 1);
});

test("M7: 안쪽 쓰임 이름 사전 수가 함께 쓰는 상한을 넘으면 limited", async () => {
  const { doc, leaf } = await pageWith("q Q");
  const c = doc.context;
  const props = Object.fromEntries([0, 1, 2].map((i) => [`P${i}`, c.register(c.obj({ ActualText: PDFString.of("x") }))]));
  leaf.set(PDFName.of("Resources"), c.obj({ Properties: props } as never));
  assert.equal(scanMarked(doc, leaf, index, markedSeen(2)).scan.limited, true);
  assert.equal(scanMarked(doc, leaf, index, markedSeen(3)).scan.limited, false);
});
