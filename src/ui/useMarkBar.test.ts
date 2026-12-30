// 글자 표시 막대가 뜰 수 있는 때(과제 16 수정 1회차 — 검토 Minor 7: 편집이 막힌 문서에서는 뜨지 않는다)
import { test } from "node:test";
import assert from "node:assert/strict";
import { markBarAllowed } from "./useMarkBar.ts";

const hostOf = (tool: string, blocked: string | null) =>
  ({ store: { getState: () => ({ tool }) }, objects: { blockReason: () => blocked } }) as unknown as Parameters<typeof markBarAllowed>[0];

test("markBarAllowed: 선택 도구이고 편집이 막히지 않았고 누르는 중이 아닐 때만", () => {
  assert.equal(markBarAllowed(hostOf("select", null), false), true);
  assert.equal(markBarAllowed(hostOf("select", "보기 전용 문서라 내용을 넣거나 고칠 수 없습니다"), false), false, "보기 전용·끼워 넣는 중");
  assert.equal(markBarAllowed(hostOf("select", null), true), false, "끌어 고르는 동안");
  assert.equal(markBarAllowed(hostOf("highlight", null), false), false);
});
