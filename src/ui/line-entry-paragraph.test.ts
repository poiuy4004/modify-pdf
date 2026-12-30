// 문단을 고치는 쪽의 줄 칸 막기 시험(5단계 D 과제 14 검토 I1 — line-entry-rules.ts 의 paragraphHoldsPage)
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ParagraphWiring } from "./object-host.ts";
import { layerBodyNeeded, PARAGRAPH_HOLDS_TEXT, paragraphHoldsPage } from "./line-entry-rules.ts";
import { createParagraphSession } from "./paragraph-session.ts";

test("paragraphHoldsPage: 그 쪽에 문단 세션이 열려 있으면 그 쪽의 줄 칸 열기를 막고 까닭을 알린다 — 세션(고치던 글)은 그대로, 다른 쪽은 연다(과제 14 검토 I1)", () => {
  const session = createParagraphSession();
  const open = { page: "p1", chain: [0, 1, 2], lines: [0, 1], text: "고치던 문단 글", taken: [], reopened: false };
  session.open(open);
  const said: string[] = [];
  const say = (t: string): void => void said.push(t);
  const paragraphs = { session } as unknown as ParagraphWiring;
  assert.equal(paragraphHoldsPage(paragraphs, "p1", say), true);
  assert.deepEqual(said, [PARAGRAPH_HOLDS_TEXT]);
  assert.equal(PARAGRAPH_HOLDS_TEXT, "고치던 문단을 끝내거나 취소한 뒤 줄을 고쳐 주세요.");
  assert.equal(session.getState(), open);
  assert.equal(paragraphHoldsPage(paragraphs, "p2", say), false);
  session.close();
  assert.equal(paragraphHoldsPage(paragraphs, "p1", say), false);
  assert.equal(paragraphHoldsPage(undefined, "p1", say), false);
  assert.equal(said.length, 1);
});

test("layerBodyNeeded(과제 15 고침 1 I2): 문단 편집이 있는 쪽은 편집 표시 보기를 꺼도 줄 층 몸통을 둔다 — 받아지지 않는 표시와 [원래대로] 가 늘 보이게", () => {
  assert.equal(layerBodyNeeded("p1", null, null, false, false, false), false);
  assert.equal(layerBodyNeeded("p1", null, null, false, false, true), true, "문단 편집만 있고 표시 보기가 꺼짐");
  assert.equal(layerBodyNeeded("p1", "p1", null, false, false, false), true);
  assert.equal(layerBodyNeeded("p1", "p2", "p1", false, false, false), true);
  assert.equal(layerBodyNeeded("p1", null, null, true, false, false), true);
  assert.equal(layerBodyNeeded("p1", null, null, false, true, false), true);
  assert.equal(layerBodyNeeded("p1", "p2", "p2", false, false, false), false);
});
