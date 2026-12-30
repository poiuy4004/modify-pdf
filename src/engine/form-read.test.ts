import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import { createDeadline } from "./deadline.ts";
import { readForms } from "./form-read.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";

const read = async (spec = {}) => readForms(await PDFDocument.load(await formDoc(spec), { updateMetadata: false }), createDeadline())!;
const field = (s: Awaited<ReturnType<typeof read>>, n: string) => s.fields.find((f) => f.name === n)!;

test("readForms: 7.2 의 읽을 것(종류·위젯 쪽·사각형·플래그·목록·내보내기 값·지금 값·스크립트)", async () => {
  const s = await read();
  assert.equal(s.complete, true);
  assert.equal(s.xfa, "none");
  assert.equal(field(s, FIELD.single).kind, "text");
  assert.equal(field(s, FIELD.comb).comb, true);
  assert.equal(field(s, FIELD.comb).maxLen, 5);
  assert.equal(field(s, FIELD.multi).multiline, true);
  assert.equal(field(s, FIELD.readOnly).block, "read-only");
  assert.equal(field(s, FIELD.required).required, true);
  assert.equal(field(s, FIELD.script).script, true);
  assert.equal(field(s, FIELD.radio).unison, true);
  assert.deepEqual(field(s, FIELD.radioOpt).widgets.map((w) => w.onState), ["0", "1", "2"]);
  assert.deepEqual(field(s, FIELD.radioOpt).options.map((o) => o.value), ["basic", "basic", "pro"]);
  assert.deepEqual(field(s, FIELD.combo).options, [{ value: "SEL", label: "서울" }, { value: "BUS", label: "부산" }]);
  assert.equal(field(s, FIELD.list).multiSelect, true);
  assert.equal(field(s, FIELD.check).widgets[0]!.page, 1);
  assert.deepEqual(field(s, FIELD.check).original, { kind: "check", on: false });
});

test("readForms: 겹친 이름은 duplicate-name, 순수 XFA 는 모두 xfa-only, 혼합 XFA 는 hybrid", async () => {
  assert.equal(field(await read({ duplicate: true }), FIELD.helv).block, "duplicate-name");
  const pure = await read({ xfa: true, dynamicXfa: true });
  assert.equal(pure.xfa, "pure");
  assert.ok(pure.fields.every((f) => f.block === "xfa-only"));
  assert.equal((await read({ xfa: true })).xfa, "hybrid");
});

test("readForms: 서명 칸은 signature·kind other·original null 로 막힌다", async () => {
  const s = await read({ signature: true });
  const sig = s.fields.find((f) => f.block === "signature")!;
  assert.equal(sig.kind, "other");
  assert.equal(sig.original, null);
});

test("readForms: 사슬이 깨진 칸(순환·/Parent 없음)은 broken-tree, 다른 칸은 그대로(개정 1 C2)", async () => {
  for (const spec of [{ cycle: true }, { orphan: true }]) {
    const s = await read(spec);
    assert.equal(field(s, FIELD.single).block, "broken-tree");
    assert.equal(field(s, FIELD.helv).block, null);
  }
});

test("readForms: /XFA 만 있고 /Fields [] 면 pure(개정 1 I12)", async () => {
  const s = await read({ xfaOnly: true });
  assert.equal(s.xfa, "pure");
  assert.equal(s.fields.length, 0);
});

test("readForms: 쪽에 없는 위젯은 세지 않는다 — gender 의 번호는 쪽에 달린 것만(개정 1 I14)", async () => {
  const s = await read({ strayKid: true });
  assert.deepEqual(field(s, FIELD.radio).widgets.map((w) => w.onState), ["M", "F", "M"]);
});

test("readForms: DA 크기·정렬", async () => {
  const s = await read();
  assert.equal(field(s, FIELD.auto).fontSize, 0);
  assert.equal(field(s, FIELD.helv).fontSize, 9);
  assert.equal(field(s, FIELD.helv).align, 0);
});
