import { test } from "node:test";
import assert from "node:assert/strict";
import { createStatusHub } from "./preview-status-hub.ts";

test("미리보기 상태 알림 모으기: 쪽마다의 글을 하나로(빈 글은 빼고 같은 글은 한 번) — 낭독 영역은 문서에 하나(최종 검토 B.M3)", () => {
  const hub = createStatusHub();
  let calls = 0;
  const off = hub.subscribe(() => void calls++);
  assert.equal(hub.text(), "");
  hub.set("p1", "실패");
  hub.set("p2", "");
  hub.set("p3", "실패");
  hub.set("p4", "기다림");
  assert.equal(hub.text(), "실패 기다림");
  hub.set("p4", "기다림"); // 같으면 알리지 않는다
  assert.equal(calls, 3);
  hub.remove("p1");
  hub.remove("p3");
  assert.equal(hub.text(), "기다림");
  off();
  hub.remove("p4");
  assert.equal(calls, 5);
  assert.equal(hub.text(), "");
});
