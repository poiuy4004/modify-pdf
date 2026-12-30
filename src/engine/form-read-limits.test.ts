// 5단계 C 최종 고침 E6·E7: /Opt 항목 수 상한(FORM_OPT_MAX)과 글 칸 /V 풀기 상한(FORM_VALUE_BYTES_MAX). 넘으면 그 칸은 unreadable-value 로 막는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFHexString, PDFName, PDFString, type PDFDocument } from "@cantoo/pdf-lib";
import { FORM_OPT_MAX, FORM_VALUE_BYTES_MAX } from "../core/form-limits.ts";
import { createDeadline } from "./deadline.ts";
import { readForms } from "./form-read.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { load, named } from "./test-support/form-docs-read.ts";

const nm = PDFName.of;
async function field(name: string, mut: (d: PDFDocument, f: PDFDict) => void) {
  const pdf = await load(await formDoc({}));
  mut(pdf, named(pdf, name)[0]!);
  return readForms(pdf, createDeadline({ timeLimitMs: 10_000 }))!.fields.find((f) => f.name === name)!;
}
const opts = (d: PDFDocument, n: number) => d.context.obj(Array.from({ length: n }, (_, i) => PDFString.of(`o${i}`)) as never);

test("E6: /Opt 가 FORM_OPT_MAX 를 넘는 고르기 칸은 unreadable-value, 상한까지는 읽는다", async () => {
  const over = await field(FIELD.combo, (d, f) => f.set(nm("Opt"), opts(d, FORM_OPT_MAX + 1)));
  assert.equal(over.block, "unreadable-value");
  assert.deepEqual(over.options, []);
  const at = await field(FIELD.list, (d, f) => f.set(nm("Opt"), opts(d, FORM_OPT_MAX)));
  assert.equal(at.block, null);
  assert.equal(at.options.length, FORM_OPT_MAX);
});

test("E7: 글 칸 /V 가 FORM_VALUE_BYTES_MAX 를 넘으면(스트림·문자열 모두) unreadable-value, 상한까지는 읽는다", async () => {
  const big = "a".repeat(FORM_VALUE_BYTES_MAX + 1), fit = "a".repeat(FORM_VALUE_BYTES_MAX);
  const stream = await field(FIELD.helv, (d, f) => f.set(nm("V"), d.context.register(d.context.stream(big))));
  assert.equal(stream.block, "unreadable-value");
  assert.equal(stream.original, null);
  const str = await field(FIELD.helv, (_, f) => f.set(nm("V"), PDFString.of(big)));
  assert.equal(str.block, "unreadable-value");
  const hex = await field(FIELD.helv, (_, f) => f.set(nm("V"), PDFHexString.of("61".repeat(FORM_VALUE_BYTES_MAX + 1))));
  assert.equal(hex.block, "unreadable-value");
  const ok = await field(FIELD.helv, (d, f) => f.set(nm("V"), d.context.register(d.context.stream(fit))));
  assert.equal(ok.block, null);
  assert.equal((ok.original as { text: string }).text.length, FORM_VALUE_BYTES_MAX);
});
