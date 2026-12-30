import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState } from "./doc-state.ts";
import { attachEditRecord, editRecordOf } from "./edit-record.ts";
import type { EditRecord } from "./edit-record.ts";

const S5 = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 5 });

test("editRecordOf: 기록표를 붙이지 않은 상태는 undefined", () => {
  assert.equal(editRecordOf(S5), undefined);
});

test("attachEditRecord: 같은 상태 객체를 돌려주고, 붙인 기록표를 그대로 읽는다", () => {
  const s = { ...S5, order: [...S5.order] };
  const r: EditRecord = { kind: "delete", pages: ["a:1"], from: 1 };
  assert.equal(attachEditRecord(s, r), s);
  assert.equal(editRecordOf(s), r);
  // 다른 상태에는 붙지 않는다
  assert.equal(editRecordOf(S5), undefined);
});

test("attachEditRecord: 상태의 필드를 늘리지 않는다(isPristine 의 모르는 필드 판정과 부딪히지 않게)", () => {
  const s = { ...S5 };
  attachEditRecord(s, { kind: "blank", pages: ["blank-1"], at: 0 });
  assert.deepEqual(Object.keys(s).sort(), ["base", "fieldValues", "imageEdits", "layers", "lineEdits", "objects", "order", "pages", "paragraphEdits", "redactions", "scrubs", "sources"]);
});
