// 5단계 C 과제 16 — D30: 미리보기 응답이 채우지 못한 칸의 이름만 싣는다(값은 싣지 않는다 — GC21).
import { test } from "node:test";
import assert from "node:assert/strict";
import { previewFilled } from "./test-support/form-session.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";

test("D30: 그 쪽에서 채우지 못한 칸의 이름만 싣고 값은 싣지 않는다", async () => {
  const out = await previewFilled(await formDoc({}), { [FIELD.combo]: { kind: "choice", values: ["XXX"] }, [FIELD.check]: { kind: "check", on: true } }, 2, { raw: true });
  assert.deepEqual(out.unfilled, [FIELD.combo]);
  assert.equal(JSON.stringify(out).includes("XXX"), false);
});

test("D30: 다 채웠으면 키가 없다", async () => {
  const out = await previewFilled(await formDoc({}), { [FIELD.check]: { kind: "check", on: true } }, 2);
  assert.equal(Object.hasOwn(out, "unfilled"), false);
});
