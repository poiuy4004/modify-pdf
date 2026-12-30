// 체크·라디오 채우기 시험 — 9.1 C ⑧ 과 D12
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument } from "@cantoo/pdf-lib";
import { createDeadline } from "./deadline.ts";
import { fillButtons } from "./form-fill-buttons.ts";
import { placedWidgets, placements } from "./form-place.ts";
import { readForms } from "./form-read.ts";
import { walkFields } from "./form-walk.ts";
import { N } from "./pdf-name.ts";
import { DUP_RADIO } from "./test-support/form-docs-spec.ts";
import { formDoc } from "./test-support/form-docs.ts";
import { fillAndReload } from "./test-support/form-session.ts";
import { asStates, rawVName } from "./test-support/form-read-out.ts";
import { pdfjsFieldObjects } from "./test-support/form-pdfjs.ts";
import { FIELD } from "./test-support/form-docs.ts";

test("체크: /V 와 모든 위젯 /AS 가 켬 이름", async () => {
  const r = await fillAndReload({ [FIELD.check]: { kind: "check", on: true } });
  assert.equal(rawVName(r, FIELD.check), "Yes");
  assert.deepEqual(asStates(r, FIELD.check), ["Yes"]);
});

test("체크 끄기: /V·/AS 모두 Off", async () => {
  const r = await fillAndReload({ [FIELD.check]: { kind: "check", on: false } });
  assert.equal(rawVName(r, FIELD.check), "Off");
  assert.deepEqual(asStates(r, FIELD.check), ["Off"]);
});

test("라디오 /Opt 겹친 내보내기 값: 둘째 위젯을 고르면 둘째만 켜지고 /V 는 그 켬 이름 '1'", async () => {
  const r = await fillAndReload({ [FIELD.radioOpt]: { kind: "radio", widget: 1 } });
  assert.equal(rawVName(r, FIELD.radioOpt), "1");
  assert.deepEqual(asStates(r, FIELD.radioOpt), ["Off", "1", "Off"]);
});

test("RadiosInUnison: 켬 이름이 같은 위젯이 함께 켜진다", async () => {
  const r = await fillAndReload({ [FIELD.radio]: { kind: "radio", widget: 0 } });
  assert.deepEqual(asStates(r, FIELD.radio), ["M", "Off", "M"]);
});

test("쪽에 없는 위젯이 /Kids 맨 앞에 있어도 번호는 쪽에 달린 것만 센다(I14)", async () => {
  const r = await fillAndReload({ [FIELD.radio]: { kind: "radio", widget: 1 } }, { strayKid: true });
  assert.equal(rawVName(r, FIELD.radio), "F");
  assert.deepEqual(asStates(r, FIELD.radio), ["Off", "F", "Off"]);
});

test("라디오 선택 없음(null): /V Off, 모든 위젯 Off", async () => {
  const r = await fillAndReload({ [FIELD.radioOpt]: { kind: "radio", widget: null } });
  assert.equal(rawVName(r, FIELD.radioOpt), "Off");
  assert.deepEqual(asStates(r, FIELD.radioOpt), ["Off", "Off", "Off"]);
});

test("범위 밖 위젯 번호: 건너뛰고 칸은 그대로", async () => {
  const r = await fillAndReload({ [FIELD.radioOpt]: { kind: "radio", widget: 7 } });
  assert.equal(rawVName(r, FIELD.radioOpt), null);
  assert.deepEqual(asStates(r, FIELD.radioOpt), ["Off", "Off", "Off"]);
});

test("PDF.js getFieldObjects 로 다시 읽어도 같은 값(①) — 라디오는 내보내기 값, 위젯 구분은 /AS(I2)", async () => {
  const r = await fillAndReload({ [FIELD.check]: { kind: "check", on: true }, [FIELD.radioOpt]: { kind: "radio", widget: 2 } });
  const objs = await pdfjsFieldObjects(r);
  assert.equal(objs.get(FIELD.check)!.find((o) => o.value !== undefined)!.value, "Yes");
  assert.equal(objs.get(FIELD.radioOpt)!.find((o) => o.value !== undefined)!.value, "pro");
  assert.deepEqual(asStates(r, FIELD.radioOpt), ["Off", "Off", "2"]);
});

test("비unison 라디오: 켬 이름이 겹쳐도 고른 위젯 하나만 켜진다(I1)", async () => {
  const r = await fillAndReload({ [DUP_RADIO]: { kind: "radio", widget: 0 } }, { dupRadio: true });
  assert.equal(rawVName(r, DUP_RADIO), "A");
  assert.deepEqual(asStates(r, DUP_RADIO), ["A", "Off", "Off"]);
});

test("fillButtons 반환값: 범위 밖 skipped, 정상 filled(M2)", async () => {
  const pdf = await PDFDocument.load(await formDoc({}), { updateMetadata: false });
  const acro = pdf.context.lookup(pdf.catalog.get(N("AcroForm")), PDFDict);
  const field = readForms(pdf, createDeadline({ timeLimitMs: 10_000 }))!.fields.find((f) => f.name === FIELD.radioOpt)!;
  const walked = walkFields(pdf.context, acro).fields.find((f) => f.name === FIELD.radioOpt)!;
  const widgets = placedWidgets(walked, placements(pdf.context, pdf.getPages().map((p) => p.ref)));
  assert.equal(fillButtons(walked, field, { kind: "radio", widget: 9 }, widgets), "skipped");
  assert.equal(fillButtons(walked, field, { kind: "radio", widget: 1 }, widgets), "filled");
});
