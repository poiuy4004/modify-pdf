// verify:images 자식의 열기 뒤 정규화(5단계 A 최종 검토 앱 M6): 정규화가 실패하는 문서는 앱이 보기 전용으로 연다(editable-source.ts normalize-failed)
// — 자식이 죽어 "출력 없음" FAIL 이 되지 않고, 열기 실패처럼 까닭을 단 SKIP 이 된다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeOrSkip } from "./image-open.mjs";

test("normalizeOrSkip: 정규화가 되면 null, 실패하면 까닭을 단 SKIP(보기 전용)", async () => {
  const calls = [];
  assert.equal(await normalizeOrSkip({ normalize: async (id) => void calls.push(id) }, "base"), null);
  assert.deepEqual(calls, ["base"]);
  const r = await normalizeOrSkip({ normalize: async () => { throw new Error("깨진 xref"); } }, "base");
  assert.deepEqual(r, { skip: "정규화 실패 — 앱은 보기 전용으로 연다(깨진 xref)" });
});
