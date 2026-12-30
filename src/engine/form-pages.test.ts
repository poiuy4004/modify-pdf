// 5단계 C 과제 10 — 개정 1 C1·I13: 쪽 지움·미리보기와 채우기. FIELD.korean 은 쪽 2, FIELD.helv 는 쪽 1(form-docs-fields.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { previewFilled, saveFilled } from "./test-support/form-session.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { DUP_RADIO } from "./test-support/form-docs-spec.ts";
import { EngineError } from "./errors.ts";
import { asStates } from "./test-support/form-read-out.ts";
import { PDFDict, PDFDocument } from "@cantoo/pdf-lib";
import { createDeadline } from "./deadline.ts";
import { fillButtons } from "./form-fill-buttons.ts";
import { placedWidgets, placements } from "./form-place.ts";
import { readForms } from "./form-read.ts";
import { walkFields } from "./form-walk.ts";
import { N } from "./pdf-name.ts";

test("C1: 쪽 2 의 한글 값이 있어도 쪽 1 미리보기는 sans 짐 없이 된다(previewState + payloadForPage)", async () => {
  const p1 = await previewFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "한글" } }, 1);
  assert.ok(p1.bytes.byteLength > 0);
  const p2 = await previewFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "한글" } }, 2);
  assert.ok(p2.bytes.byteLength > 0); // D30: 다 채웠으면 unfilled 키가 없다
  assert.equal(Object.hasOwn(p1, "unfilled"), false);
  // 개정 2 N3: 쪽 2 를 sans 짐 없이 부르면 칸별 try 가 삼키지 않고 font-unavailable 로 거절한다(변이 (i) 도 쪽 1 에서 이 오류로 잡힌다)
  await assert.rejects(previewFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "한글" } }, 2, { noSans: true }), (e) => e instanceof EngineError && e.code === "font-unavailable");
});

test("I13: 채운 칸의 쪽을 지우고 저장 — 셈 0, 오류 없음", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "한글" } }, { deletePage: 2 });
  assert.equal(out.detail.forms, undefined);
});

test("I13: 쪽 1 을 지우고 쪽 2 의 한글 칸을 채우고 찾은 것 지우기를 켠 저장 — 채운 칸의 위젯이 맞게 찾아진다", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "한글" } }, { deletePage: 1, scrub: "없는말" });
  assert.equal(out.detail.forms?.substitute, 1);
});

test("넘김 3: 남은 위젯이 일부뿐인 체크 — 남은 위젯에서 켜진다(쪽 1 을 지워도 쪽 2 의 단추는 채운다)", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.check]: { kind: "check", on: true } }, { deletePage: 1 });
  assert.equal(out.detail.forms?.filled, 1);
  assert.deepEqual(asStates(out.reloaded, FIELD.check), ["Yes"]);
});

test("넘김 3: 비unison 라디오의 고른 위젯이 결과 쪽에 없으면(남은 위젯만 넘김) /V·/AS 를 쓰지 않고 skipped", async () => {
  const pdf = await PDFDocument.load(await formDoc({ dupRadio: true }), { updateMetadata: false });
  const acro = pdf.context.lookup(pdf.catalog.get(N("AcroForm")), PDFDict);
  const field = readForms(pdf, createDeadline({ timeLimitMs: 10_000 }))!.fields.find((f) => f.name === DUP_RADIO)!;
  const walked = walkFields(pdf.context, acro).fields.find((f) => f.name === DUP_RADIO)!;
  const placed = placedWidgets(walked, placements(pdf.context, pdf.getPages().map((p) => p.ref)));
  const remaining = placed.filter((p) => p.index !== 1); // 고른 위젯(켬 이름 B)이 지운 쪽에 있었던 꼴
  const before = walked.dict.get(N("V"));
  assert.equal(fillButtons(walked, field, { kind: "radio", widget: 1 }, remaining), "skipped");
  assert.equal(walked.dict.get(N("V")), before);
  assert.ok(remaining.every((p) => p.w.dict.get(N("AS"))?.toString() === "/Off"));
  assert.equal(fillButtons(walked, field, { kind: "radio", widget: 0 }, remaining), "filled"); // 남은 위젯(A)은 그대로 채운다
});
