// 5단계 C 과제 17: verify:forms 판정 함수(checkForm)·보고의 심은 값 찾기·종료 코드를 손으로 만든 결과 객체로 본다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkForm, formExitCode, formLeaks, openFailedCount, vacuityForms, FORM_CRITERIA } from "./form-checks.mjs";

/** 모든 기준이 통과하는 결과(합성 문서 꼴) */
const ok = () => ({
  values: [{ lib: true, pdfjs: true }, { lib: true, pdfjs: true }],
  appearance: [{ text: true, question: false }],
  koreanFonts: { fields: 2, distinct: 2 },
  da: [true, true],
  unchanged: { fields: 3, same: 3 },
  pixels: [{ page: 1, outside: 0 }],
  flatten: { left: 0, diff: [0, 3], signaturesBefore: 1, signatures: 1 },
  xfa: { filled: false, rotate: true, flattenOnly: false },
  synthetic: { optRadio: true, inherited: true },
  redacted: { control: true, leaked: 0 },
});
const status = (r, k) => checkForm(r).criteria[k];

test("모두 맞으면 c1~c9 PASS, 셈은 값이 아니라 수만", () => {
  const out = checkForm(ok());
  for (const k of FORM_CRITERIA) assert.equal(out.criteria[k], "PASS", k);
  assert.equal(out.counts.values, 2);
  assert.equal(out.counts.unchanged, 3);
});

test("기준마다 어긋남 하나면 FAIL", () => {
  const cases = {
    c1: (r) => { r.values[1].pdfjs = false; },
    c2: (r) => { r.appearance[0].question = true; },
    c3: (r) => { r.da[0] = false; },
    c4: (r) => { r.unchanged.same = 2; },
    c5: (r) => { r.pixels[0].outside = 1; },
    c6: (r) => { r.flatten.diff[1] = 5; },
    c7: (r) => { r.xfa.rotate = false; },
    c8: (r) => { r.synthetic.optRadio = false; },
    c9: (r) => { r.redacted.leaked = 1; },
  };
  for (const [k, spoil] of Object.entries(cases)) {
    const r = ok();
    spoil(r);
    assert.equal(status(r, k), "FAIL", k);
    for (const other of FORM_CRITERIA.filter((x) => x !== k)) assert.equal(status(r, other), "PASS", `${k} 를 망쳤는데 ${other}`);
  }
});

test("세부 FAIL: pdf-lib 값·모양 글·한글 글꼴 나눔·남은 칸·XFA 셋·상속 칸·양성 대조", () => {
  const spoil = (f) => { const r = ok(); f(r); return r; };
  assert.equal(status(spoil((r) => { r.values[0].lib = false; }), "c1"), "FAIL");
  assert.equal(status(spoil((r) => { r.appearance[0].text = false; }), "c2"), "FAIL");
  assert.equal(status(spoil((r) => { r.koreanFonts.distinct = 1; }), "c2"), "FAIL", "한글 칸 둘이 글꼴 하나를 나눔(D10)");
  assert.equal(status(spoil((r) => { r.flatten.left = 1; }), "c6"), "FAIL");
  assert.equal(status(spoil((r) => { r.flatten.signatures = 0; }), "c6"), "FAIL", "서명 칸까지 굳힘(D15)");
  assert.equal(status(spoil((r) => { r.xfa.filled = true; }), "c7"), "FAIL");
  assert.equal(status(spoil((r) => { r.xfa.flattenOnly = true; }), "c7"), "FAIL");
  assert.equal(status(spoil((r) => { r.synthetic.inherited = false; }), "c8"), "FAIL");
  assert.equal(status(spoil((r) => { r.redacted.control = false; }), "c9"), "FAIL", "가리지 않은 저장에 그 글자가 없으면 판정이 공허하다");
});

test("대상이 없으면 N/A: 채운 칸 없음·한글 칸 하나·혼합 XFA 아님·표본 문서", () => {
  const r = { ...ok(), values: [], appearance: [], koreanFonts: { fields: 1, distinct: 1 }, da: [], unchanged: { fields: 0, same: 0 }, pixels: [], flatten: null, xfa: null, synthetic: null, redacted: null };
  for (const k of FORM_CRITERIA) assert.equal(status(r, k), "N/A", k);
  // 한글 칸이 하나뿐이면 글꼴 나눔은 보지 않는다 — 모양 글만으로 c2 를 판정
  assert.equal(status({ ...ok(), koreanFonts: { fields: 1, distinct: 1 } }, "c2"), "PASS");
  // 채운 칸이 없으면 XFA 는 회전·굳히기만 본다(filled null)
  assert.equal(status({ ...ok(), xfa: { filled: null, rotate: true, flattenOnly: false } }, "c7"), "PASS");
});

test("자식 오류가 있으면 모든 기준이 FAIL(조용히 N/A 가 되지 않게)", () => {
  const out = checkForm({ error: "열지 못함" });
  for (const k of FORM_CRITERIA) assert.equal(out.criteria[k], "FAIL", k);
});

test("보고 글에 심은 값(KIM-7731·홍길동 — 16진·UTF-16 꼴 포함)이 나오면 찾는다", () => {
  assert.deepEqual(formLeaks(JSON.stringify({ docs: [{ criteria: { c1: "PASS" } }] })), []);
  assert.ok(formLeaks("x kim-7731 y").length > 0, "대소문자 무시");
  assert.ok(formLeaks("값 홍길동").length > 0);
  assert.ok(formLeaks(Buffer.from("홍길동", "utf16le").swap16().toString("hex").toUpperCase()).length > 0);
  assert.ok(formLeaks(Buffer.from("KIM-7731", "latin1").toString("hex")).length > 0);
});

test("종료 코드: FAIL·보고의 값·공허 기준이 있으면 1, 없으면 0", () => {
  const doc = (criteria, group = "sample") => ({ criteria, group });
  const pass = Object.fromEntries(FORM_CRITERIA.map((k) => [k, "PASS"]));
  assert.equal(formExitCode([doc(pass)], []), 0);
  assert.equal(formExitCode([doc({ ...pass, c3: "FAIL" })], []), 1);
  assert.equal(formExitCode([doc(pass)], ["KIM-7731"]), 1);
  // 실행 전체에서 PASS 가 하나도 없는 기준은 공허 — 1
  const noC7 = { ...pass, c7: "N/A" };
  assert.deepEqual(vacuityForms([doc(noC7)]), ["c7"]);
  assert.equal(formExitCode([doc(noC7)], []), 1);
  assert.equal(formExitCode([doc(noC7), doc(pass)], []), 0);
});

test("고침 M3: 판정한 표본이 하나도 없으면(합성 문서만 판정) 공허 \"samples\" — 종료 코드 1, 열기 실패 셈은 따로", () => {
  const pass = Object.fromEntries(FORM_CRITERIA.map((k) => [k, "PASS"]));
  const synthetic = { criteria: pass, group: "synthetic" };
  assert.deepEqual(vacuityForms([synthetic]), ["samples"]);
  assert.equal(formExitCode([synthetic], []), 1);
  assert.deepEqual(vacuityForms([synthetic, { criteria: { c1: "PASS" }, group: "sample" }]), []);
  assert.equal(openFailedCount([{ status: "SKIP", openFailed: true }, { status: "SKIP" }, { status: "PASS" }]), 1);
});
