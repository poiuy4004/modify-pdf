import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { createDeadline } from "../../engine/deadline.ts";
import { readForms } from "../../engine/form-read.ts";
import { FIELD, formDoc } from "../../engine/test-support/form-docs.ts";
import { reduceApp } from "../app-reduce.ts";
import { FORM_SUMMARY, openedWithForms } from "./form-app.ts";

test("손으로 지은 요약의 칸은 실제 읽은 요약의 칸과 같은 모양이다(I2)", async () => {
  const real = readForms(await PDFDocument.load(await formDoc({}), { updateMetadata: false }), createDeadline())!;
  const pick = (s: typeof real, n: string) => s.fields.find((f) => f.name === n)!;
  for (const [name, hand] of [[FIELD.single, pick(FORM_SUMMARY, "person.name")], [FIELD.readOnly, pick(FORM_SUMMARY, "fixed")]] as const) {
    const r = pick(real, name);
    assert.deepEqual(Object.keys(hand).sort(), Object.keys(r).sort());
    assert.equal(hand.kind, r.kind);
    assert.equal(hand.block, r.block);
    assert.deepEqual(hand.original, r.original);
    assert.deepEqual(Object.keys(hand.widgets[0]!).sort(), Object.keys(r.widgets[0]!).sort());
  }
  const state = openedWithForms({ forms: real });
  const next = reduceApp(state, { type: "form-set", name: FIELD.single, value: { kind: "text", text: "홍길동" }, sourceId: state.doc!.sourceId });
  assert.equal(next.doc!.history.past.length, state.doc!.history.past.length + 1);
  assert.equal(next.editNotice?.text, "칸 값을 바꿨습니다");
  assert.equal(reduceApp(state, { type: "form-set", name: FIELD.readOnly, value: { kind: "text", text: "x" }, sourceId: state.doc!.sourceId }), state);
});
