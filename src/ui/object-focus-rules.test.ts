import { test } from "node:test";
import assert from "node:assert/strict";
import type { ToolId } from "../app/app-store.ts";
import { objectTabStop, selectsOnFocus } from "./object-focus-rules.ts";

const INSERT: readonly ToolId[] = ["text", "image", "signature", "rect", "ellipse", "line", "arrow", "draw", "highlight", "underline", "strike", "note"];

test("선택 도구: 지금 쪽이거나 포커스가 그 쪽 안이면 개체 요소가 Tab 정지점(0), 아니면 -1 — 기존 규칙 그대로", () => {
  assert.equal(objectTabStop("select", true, false), 0);
  assert.equal(objectTabStop("select", false, true), 0);
  assert.equal(objectTabStop("select", false, false), -1);
});

test("넣기 도구가 켜진 동안 개체 요소는 Tab 정지점에서 빠진다(최종 검토 B.I1 — 속성 패널의 [칠하기]에 앞으로 Tab 으로 닿게)", () => {
  for (const tool of INSERT) {
    assert.equal(objectTabStop(tool, true, false), -1, tool);
    assert.equal(objectTabStop(tool, true, true), -1, tool);
  }
});

test("포커스로 고르기: 선택 도구이고 조용한 포커스(포인터·되살리기)가 아닐 때만", () => {
  assert.equal(selectsOnFocus("select", false, false), true);
  assert.equal(selectsOnFocus("select", true, false), false);
  for (const tool of INSERT) assert.equal(selectsOnFocus(tool, false, false), false, tool);
});

// 최종 검토 앱 I1: 갈기 진행률 바의 [취소]에서 Tab 하면 다음 그림 요소가 포커스를 받아 그 그림을 고르고, 막대가 새로 마운트되며 갈기가 취소됐다
test("그림 판정·갈기가 도는 동안(drawn.busy)에는 그림·개체 요소가 포커스를 받아도 고르지 않는다 — 막대가 그대로 남아 진행이 이어진다", () => {
  assert.equal(selectsOnFocus("select", false, true), false);
  assert.equal(selectsOnFocus("select", true, true), false);
});
