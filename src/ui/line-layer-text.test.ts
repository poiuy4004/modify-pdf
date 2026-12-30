import { test } from "node:test";
import assert from "node:assert/strict";
import { LINE_TEXT, PAGE_BLOCK_TEXT } from "../app/line-text.ts";
import type { LineBlock, LineInfo } from "../core/line-info.ts";
import { layerView, lineLabel, openedNotice } from "./line-layer-text.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";

const line = (n: number, text: string, block: LineBlock | null = null): LineInfo =>
  lineInfoOf({ line: n, print: "0".repeat(16), text, box: [0, 0, 1, 1], order: n, block, size: 10, fontName: "F", verdict: null, overAnnots: false });

test("lineLabel: 지금 글, 고칠 수 없으면 까닭이 붙는다, 빈 글은 '빈 줄'", () => {
  assert.equal(lineLabel(line(0, "Hello World")), "Hello World");
  assert.equal(lineLabel(line(0, "세로", "rotated")), "세로 — 기울거나 돌아간 글은 고칠 수 없습니다");
  assert.equal(lineLabel(line(0, "")), LINE_TEXT.emptyLine);
});

test("layerView: 네 상태", () => {
  assert.deepEqual(layerView(undefined), { kind: "loading" });
  assert.deepEqual(layerView({ status: "loading" }), { kind: "loading" });
  assert.deepEqual(layerView({ status: "failed", reason: LINE_TEXT.failed }), { kind: "failed", text: LINE_TEXT.failed });
  assert.deepEqual(layerView({ status: "ready", info: { lines: [], block: null } }), { kind: "empty", text: LINE_TEXT.empty });
  assert.deepEqual(layerView({ status: "ready", info: { lines: [line(0, "x")], block: "duplicate-page" } }), { kind: "empty", text: PAGE_BLOCK_TEXT["duplicate-page"] });
  const lines = [line(0, "x")];
  assert.deepEqual(layerView({ status: "ready", info: { lines, block: null } }), { kind: "lines", lines });
});

test("openedNotice: 줄 수 안내, 빈 결과·오류 문구, 읽는 중이면 없음", () => {
  assert.equal(openedNotice({ status: "ready", info: { lines: [line(0, "a"), line(1, "b")], block: null } }), "글 고치기: 줄 2개. 위·아래 화살표로 줄을 고르고 Enter 로 고칩니다");
  assert.equal(openedNotice({ status: "ready", info: { lines: [], block: "no-text" } }), "이 쪽에는 고칠 수 있는 글이 없습니다");
  assert.equal(openedNotice({ status: "failed", reason: LINE_TEXT.failed }), LINE_TEXT.failed);
  assert.equal(openedNotice({ status: "loading" }), null);
});

test("lineLabel: 가린 줄(5단계 B1 D25′)은 '가린 줄' + 까닭 — 글이 와도 싣지 않는다", () => {
  assert.equal(lineLabel(line(0, "", "redacted")), "가린 줄 — 가린 영역에 든 줄은 고칠 수 없습니다");
  assert.equal(lineLabel(line(0, "남은 글", "redacted")), "가린 줄 — 가린 영역에 든 줄은 고칠 수 없습니다");
});
