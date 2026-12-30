import { test } from "node:test";
import assert from "node:assert/strict";
import { reduceApp } from "./app-reduce.ts";
import { FORM_SUMMARY, openedWithForms } from "./test-support/form-app.ts";
import { isPristine } from "../core/doc-state.ts";

const set = (name: string, text: string, sourceId = "doc-1") => ({ type: "form-set", name, value: { kind: "text", text }, sourceId }) as const;

test("form-set: 이력 한 칸, 알림 '칸 값을 바꿨습니다', 실행 취소로 돌아간다", () => {
  const s = openedWithForms();
  const next = reduceApp(s, set("person.name", "홍길동"));
  assert.equal(next.doc!.history.past.length, s.doc!.history.past.length + 1);
  assert.equal(next.editNotice?.text, "칸 값을 바꿨습니다");
  assert.equal(next.editNotice?.undoable, true);
  assert.equal(isPristine(next.doc!.history.present), false);
  const back = reduceApp(next, { type: "undo" });
  assert.equal(back.doc!.history.present.fieldValues, s.doc!.history.present.fieldValues);
});

test("form-set: 모르는 칸·막힌 칸·보기 전용 문서는 같은 상태", () => {
  const s = openedWithForms();
  assert.equal(reduceApp(s, set("없음", "x")), s);
  assert.equal(reduceApp(s, set("fixed", "x")), s);
  const v = openedWithForms({ viewOnly: true });
  assert.equal(reduceApp(v, set("person.name", "x")), v);
});

test("form-set: 같은 값(원래 값)이면 같은 상태, 다 읽지 못한 요약이면 같은 상태", () => {
  const s = openedWithForms();
  assert.equal(reduceApp(s, set("person.name", "")), s);
  const inc = openedWithForms({ forms: { ...FORM_SUMMARY, complete: false } });
  assert.equal(reduceApp(inc, set("person.name", "x")), inc);
});

test("form-set: 바꾼 뒤 실행 취소하면 원래대로 순수 상태다(I1)", () => {
  const s = openedWithForms();
  const back = reduceApp(reduceApp(s, set("person.name", "홍길동")), { type: "undo" });
  assert.equal(isPristine(back.doc!.history.present), true);
});

test("form-set: 원래 값으로 되돌려 입력하면 항목이 지워져 순수 상태다(I1)", () => {
  const s = openedWithForms();
  const filled = reduceApp(s, set("person.name", "홍길동"));
  const reverted = reduceApp(filled, set("person.name", ""));
  assert.notEqual(reverted, filled);
  assert.deepEqual(Object.keys(reverted.doc!.history.present.fieldValues), []);
  assert.equal(isPristine(reverted.doc!.history.present), true);
});

test("form-set: 종류가 맞지 않는 값(글 칸에 체크 값)은 같은 상태(M3)", () => {
  const s = openedWithForms();
  assert.equal(reduceApp(s, { type: "form-set", name: "person.name", value: { kind: "check", on: true }, sourceId: s.doc!.sourceId }), s);
});

test("form-set: 다른 문서(sourceId)에서 온 값은 버린다 — 글꼴을 기다리던 값이 다음 문서에 들어가지 않는다(최종 고침 A1)", () => {
  const s = openedWithForms();
  assert.equal(reduceApp(s, set("person.name", "홍길동", "doc-other")), s);
  const same = reduceApp(s, set("person.name", "홍길동", s.doc!.sourceId));
  assert.notEqual(same, s);
  assert.equal(same.doc!.history.present.fieldValues["person.name"]?.value.kind, "text");
});
