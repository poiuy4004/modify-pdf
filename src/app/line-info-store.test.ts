// 4단계 A 과제 11: 줄 정보 창고(쪽·판마다, LRU)와 판 열쇠.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addObject } from "../core/object-ops.ts";
import { putLineEdit } from "../core/line-edits.ts";
import { rotatePages } from "../core/page-ops.ts";
import { addRedaction, appliedKey, markApplied, redactionsOn } from "../core/redactions.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import { createLineInfoStore, lineVersion } from "./line-info-store.ts";
import { baseState } from "./test-support/open-doc.ts";
import { rect } from "./test-support/object-fixtures.ts";
import { createDocState } from "../core/doc-state.ts";
import { putParagraphEdit } from "../core/paragraph-edit-ops.ts";
import { paragraphEditsKey, paragraphEditsOn } from "../core/paragraph-edits.ts";

const info = (n: number): LinePageInfo => ({ lines: [], block: n === 0 ? "no-text" : null });

test("상한을 넘으면 가장 오래 쓰지 않은 판이 나가고, get 이 쓴 차례를 새로 적는다", () => {
  const s = createLineInfoStore(2);
  s.set("a:0", "v", { status: "ready", info: info(0) });
  s.set("a:1", "v", { status: "ready", info: info(1) });
  assert.ok(s.get("a:0", "v") !== undefined); // a:0 을 새로 씀 → a:1 이 가장 오래됨
  s.set("a:2", "v", { status: "loading" });
  assert.equal(s.get("a:1", "v"), undefined);
  assert.ok(s.get("a:0", "v") !== undefined);
  assert.deepEqual(s.get("a:2", "v"), { status: "loading" });
});

test("판이 다르면 다른 칸이다. delete 는 그 칸만", () => {
  const s = createLineInfoStore();
  s.set("a:0", "0#", { status: "loading" });
  assert.equal(s.get("a:0", "90#"), undefined);
  s.set("a:0", "90#", { status: "failed", reason: "x" });
  s.delete("a:0", "0#");
  assert.equal(s.get("a:0", "0#"), undefined);
  assert.deepEqual(s.get("a:0", "90#"), { status: "failed", reason: "x" });
});

test("subscribe 는 set·delete·clear 에 불리고 끊을 수 있다", () => {
  const s = createLineInfoStore();
  let n = 0;
  const off = s.subscribe(() => void n++);
  s.set("a:0", "v", { status: "loading" });
  s.delete("a:0", "v");
  s.delete("a:0", "v"); // 없는 칸 — 알리지 않는다
  s.set("a:0", "v", { status: "loading" });
  s.clear();
  assert.equal(n, 4);
  off();
  s.set("a:0", "v", { status: "loading" });
  assert.equal(n, 4);
});

test("lineVersion: 개체를 더해도 같고, 글 편집·회전이 바뀌면 달라진다", () => {
  const s0 = baseState("a", 2);
  const v0 = lineVersion(s0, "a:0");
  assert.equal(lineVersion(addObject(s0, "a:0", "obj-1", rect()), "a:0"), v0);
  const edited = putLineEdit(s0, "a:0", { line: 1, print: "0123456789abcdef", text: "x", verdict: { tags: [], erased: 0, overflow: false } });
  assert.notEqual(lineVersion(edited, "a:0"), v0);
  assert.equal(lineVersion(edited, "a:1"), lineVersion(s0, "a:1"));
  assert.notEqual(lineVersion(rotatePages(s0, ["a:0"], 90), "a:0"), v0);
});

test("lineVersion: 적용된 가리기 영역이 있으면 뒤에 #r + appliedKey, 적용하지 않은 영역만이면 판 그대로(5단계 B1 C2)", () => {
  const s0 = baseState("a", 2);
  const v0 = lineVersion(s0, "a:0");
  const added = addRedaction(s0, "a:0", [10, 20, 30, 40])!;
  assert.equal(lineVersion(added.state, "a:0"), v0);
  const applied = markApplied(added.state, { "a:0": [added.id] });
  assert.equal(lineVersion(applied, "a:0"), `${v0}#r${appliedKey(redactionsOn(applied, "a:0"))}`);
  assert.equal(lineVersion(applied, "a:1"), lineVersion(s0, "a:1"));
});

test("lineVersion: 문단 편집이 있으면 #p 꼬리가 붙고, 없으면 예전 그대로", () => {
  const base = createDocState({ id: "s", name: "a.pdf", byteLength: 1, pageCount: 1 });
  assert.equal(lineVersion(base, "s:0"), "0#");
  const P = "0123456789abcdef";
  const s = putParagraphEdit(base, "s:0", { lines: [0, 1], prints: [P, P], text: "가", verdict: { lines: 1, grown: 0, overlap: false } });
  assert.equal(lineVersion(s, "s:0"), `0##${paragraphEditsKey(paragraphEditsOn(s, "s:0"))}`);
});
