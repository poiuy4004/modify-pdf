import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "./doc-state.ts";
import { formKeyOn } from "./form-key.ts";
import { contentKey, redactPartOf } from "./content-key.ts";
import { subsetState } from "./page-ops.ts";
import { previewState } from "./preview-state.ts";

const base = () => createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount: 2 });
const filled = () => {
  const s = base();
  return { ...s, fieldValues: { "x": { value: { kind: "text", text: "홍길동" }, pages: [1], sans: true } } } as typeof s;
};

test("formKeyOn: 위젯이 있는 쪽만 f+해시, 값 글은 들지 않는다", () => {
  const s = filled();
  const [p0, p1] = s.order;
  assert.equal(formKeyOn(s, p0!), "");
  assert.match(formKeyOn(s, p1!), /^f[0-9a-f]{16}$/);
  assert.ok(!formKeyOn(s, p1!).includes("홍"));
});

test("contentKey: 채운 쪽은 여섯 구간, 채움만 있는 쪽은 가린 쪽이 아니다", () => {
  const s = filled();
  const key = contentKey(s, s.order[1]!);
  assert.match(key, /^__i_r__f[0-9a-f]{16}$/);
  assert.equal(redactPartOf(key), "");
  assert.equal(contentKey(s, s.order[0]!), "");
});

test("subsetState·previewState 는 fieldValues 를 잇는다", () => {
  const s = filled();
  assert.equal(subsetState(s, [s.order[1]!]).fieldValues, s.fieldValues);
  assert.equal(previewState(s, s.order[1]!).fieldValues, s.fieldValues);
});

test("isPristine: 채운 값이 있으면 거짓", async () => {
  const { isPristine } = await import("./doc-state.ts");
  assert.equal(isPristine(base()), true);
  assert.equal(isPristine(filled()), false);
});
