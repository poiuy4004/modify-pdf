import assert from "node:assert/strict";
import { test } from "node:test";
import type { PageId } from "../core/doc-state.ts";
import { createParagraphSession } from "./paragraph-session.ts";

const page = "s:0" as PageId;

test("열기·고치기·닫기를 알리고, 같은 값으로 고치면 알리지 않는다", () => {
  const s = createParagraphSession();
  let n = 0;
  const off = s.subscribe(() => n++);
  assert.equal(s.getState(), null);
  s.open({ page, chain: [0, 1, 2], lines: [0, 1], text: "가 나", taken: [], reopened: false });
  s.update({ text: "가 나 다" });
  const held = s.getState();
  s.update({ text: "가 나 다" });
  assert.equal(s.getState(), held);
  assert.equal(n, 2);
  s.update({ lines: [0, 1, 2] });
  assert.deepEqual(s.getState()!.lines, [0, 1, 2]);
  s.close();
  assert.equal(s.getState(), null);
  off();
  s.open({ page, chain: [0, 1], lines: [0, 1], text: "", taken: [], reopened: false });
  assert.equal(n, 4);
});

test("다른 문단 편집에 든 줄(taken)을 더하는 고침은 받지 않는다(D40 — 끝내면 그 문단을 말없이 지우게 된다)", () => {
  const s = createParagraphSession();
  s.open({ page, chain: [0, 1, 2, 3], lines: [0, 1], text: "가", taken: [2, 3], reopened: false });
  const held = s.getState();
  assert.equal(s.update({ lines: [0, 1, 2], text: "가 나" }), false); // 받았는지를 돌려준다(검토 m3 ⓐ — 과제 14 가 문구를 고른다)
  assert.equal(s.getState(), held);
  assert.equal(s.update({ lines: [0, 1], text: "가 나" }), true);
  assert.equal(s.getState()!.text, "가 나");
});

test("두 줄이 못 되는 lines 는 받지 않는다(D3·D11 — PARAGRAPH_MIN_LINES, 검토 m3 ⓑ). 같은 값의 고침은 받았다(true)고 알리지는 않는다", () => {
  const s = createParagraphSession();
  s.open({ page, chain: [0, 1, 2], lines: [0, 1], text: "가", taken: [], reopened: false });
  const held = s.getState();
  assert.equal(s.update({ lines: [1] }), false);
  assert.equal(s.update({ lines: [] }), false);
  assert.equal(s.getState(), held);
  assert.equal(s.update({ text: "가" }), true);
  assert.equal(s.getState(), held);
});

test("닫힌 세션의 update 는 아무것도 하지 않는다", () => {
  const s = createParagraphSession();
  assert.equal(s.update({ text: "가" }), false);
  assert.equal(s.getState(), null);
});
