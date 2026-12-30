import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_FIELD_VALUES, currentValue, isFieldValues, setFieldValue } from "./form-values.ts";
import { textField as text } from "./test-support/form-fields.ts";

test("setFieldValue: 값을 넣고, 원래 값으로 돌리면 항목이 빠져 NO_FIELD_VALUES 로 돌아간다", () => {
  const f = text();
  const one = setFieldValue(NO_FIELD_VALUES, f, { kind: "text", text: "홍길동" });
  assert.deepEqual(one["a.b"], { value: { kind: "text", text: "홍길동" }, pages: [1], sans: true });
  assert.equal(setFieldValue(one, f, { kind: "text", text: "" }), NO_FIELD_VALUES);
});

test("setFieldValue: 같은 값·막힌 칸·종류가 다른 값은 같은 객체", () => {
  const f = text();
  const one = setFieldValue(NO_FIELD_VALUES, f, { kind: "text", text: "x" });
  assert.equal(setFieldValue(one, f, { kind: "text", text: "x" }), one);
  assert.equal(setFieldValue(one, text({ block: "read-only" }), { kind: "text", text: "y" }), one);
  assert.equal(setFieldValue(one, f, { kind: "check", on: true }), one);
});

test("setFieldValue: '__proto__' 같은 이름도 자기 속성으로 든다", () => {
  const f = text({ name: "__proto__" });
  const v = setFieldValue(NO_FIELD_VALUES, f, { kind: "text", text: "x" });
  assert.ok(Object.hasOwn(v, "__proto__"));
  assert.deepEqual(currentValue(v, f), { kind: "text", text: "x" });
});

test("isFieldValues: 꼴 검사(워커 경계)", () => {
  assert.equal(isFieldValues(NO_FIELD_VALUES), true);
  assert.equal(isFieldValues({ a: { value: { kind: "text", text: 1 }, pages: [], sans: false } }), false);
  assert.equal(isFieldValues({ a: { value: { kind: "radio", widget: null }, pages: [0], sans: false } }), true);
  assert.equal(isFieldValues({ a: { value: { kind: "text", text: "" }, pages: [], sans: false, extra: 1 } }), false);
  assert.equal(isFieldValues({ a: { value: { kind: "zzz" }, pages: [], sans: false } }), false);
  assert.equal(isFieldValues([]), false);
});
