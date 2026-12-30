import { test } from "node:test";
import assert from "node:assert/strict";
import { pickPage } from "./object-lines.mjs";

/** 쪽 번호 → 줄 목록인 가짜 세션(판정은 늘 통과 — 원점 유지) */
function fakeCtx(linesByPage) {
  const asked = [];
  const session = {
    lineInfo: async (_base, index) => { asked.push(index); return { lines: linesByPage[index] ?? [] }; },
    lineJudge: async () => ({ ok: true, unchanged: false, verdict: { kind: "same" } }),
  };
  return { ctx: { session, state: { base: "a" }, pages: Object.keys(linesByPage).map((i) => ({ index: Number(i), id: `a:${i}` })) }, asked };
}
const line = (n, text, block = null) => ({ line: n, print: `p${n}`, text, block, box: [0, 0, 1, 1] });

test("pickPage: 첫 개체 쪽에 고칠 줄이 없으면 다음 개체 쪽에서 찾는다(과제 15 재검토 m4 — NONE 8문서)", async () => {
  const { ctx, asked } = fakeCtx({ 2: [line(0, "ab", null), line(1, "가나다라", "ligature")], 5: [line(0, "ABCDE")] });
  const r = await pickPage(ctx);
  assert.equal(r.page.index, 5);
  assert.equal(r.picked.edit.text, "ABDE"); // 가운데 글자(C) 지움
  assert.deepEqual(asked, [2, 5]);
});

test("pickPage: 첫 쪽에서 찾으면 뒤 쪽은 묻지 않고, 어느 쪽에도 없으면 null", async () => {
  const a = fakeCtx({ 0: [line(0, "ABCDE")], 1: [line(0, "XYZW")] });
  assert.equal((await pickPage(a.ctx)).page.index, 0);
  assert.deepEqual(a.asked, [0]);
  const b = fakeCtx({ 0: [line(0, "ab")], 1: [] });
  assert.equal(await pickPage(b.ctx), null);
});
