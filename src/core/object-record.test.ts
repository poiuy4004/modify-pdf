import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "./doc-state.ts";
import { attachEditRecord, editRecordOf } from "./edit-record.ts";
import { attachObjectRecord, objectRecordOf } from "./object-record.ts";
import type { ObjectRecord } from "./object-record.ts";

const S = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 2 });

test("objectRecordOf: 기록표를 붙이지 않은 상태는 undefined", () => {
  assert.equal(objectRecordOf(S), undefined);
});

test("attachObjectRecord: 같은 상태 객체를 돌려주고, 붙인 기록을 그대로 읽는다. 다른 상태에는 undefined", () => {
  const s = { ...S };
  const r: ObjectRecord = { page: "a:0", ids: ["obj-1"], verb: "add" };
  assert.equal(attachObjectRecord(s, r), s);
  assert.equal(objectRecordOf(s), r);
  assert.equal(objectRecordOf(S), undefined);
  assert.equal(objectRecordOf({ ...s }), undefined);
});

test("attachObjectRecord: 상태의 필드를 늘리지 않고 쪽 편집 기록표와 섞이지 않는다", () => {
  const s = { ...S };
  attachObjectRecord(s, { page: "a:1", ids: ["obj-2"], verb: "order" });
  assert.deepEqual(Object.keys(s).sort(), ["base", "fieldValues", "imageEdits", "layers", "lineEdits", "objects", "order", "pages", "paragraphEdits", "redactions", "scrubs", "sources"]);
  assert.equal(editRecordOf(s), undefined);
  const t = { ...S };
  attachEditRecord(t, { kind: "delete", pages: ["a:0"], from: 0 });
  assert.equal(objectRecordOf(t), undefined);
});
