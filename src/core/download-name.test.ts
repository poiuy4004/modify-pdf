import { test } from "node:test";
import assert from "node:assert/strict";
import { downloadName, extractName, MAX_NAME_BYTES, splitEntryName, splitZipName } from "./download-name.ts";

const utf8 = (s: string) => new TextEncoder().encode(s).length;

test("brief: 변경 없음은 원래 이름, 변경 있음은 -편집", () => {
  assert.equal(downloadName("계약서.pdf", false), "계약서.pdf");
  assert.equal(downloadName("계약서.pdf", true), "계약서-편집.pdf");
});

test("brief: 확장자는 소문자 .pdf 로, 없으면 붙인다", () => {
  assert.equal(downloadName("a.PDF", true), "a-편집.pdf");
  assert.equal(downloadName("a.PDF", false), "a.pdf");
  assert.equal(downloadName("보고서", false), "보고서.pdf");
});

test("brief: .pdf 가 아닌 확장자는 남기고 .pdf 를 붙인다", () => {
  assert.equal(downloadName("a.txt", false), "a.txt.pdf");
  assert.equal(downloadName("판.1.2", true), "판.1.2-편집.pdf");
});

test("brief: 파일 이름에 못 쓰는 글자는 _", () => {
  assert.equal(downloadName("a/b:c.pdf", false), "a_b_c.pdf");
  assert.equal(downloadName('x\\y*z?"<>|.pdf', false), "x_y_z_____.pdf");
});

// 수정 1차(조정자 지시): 제어 문자는 _ 로 바꾸지 않고 지운다(brief 의 "_ 로" 에서 바뀜)
test("제어 문자(C0·DEL·C1)는 지운다", () => {
  assert.equal(downloadName("탭\t줄\n끝\u007f.pdf", false), "탭줄끝.pdf");
  assert.equal(downloadName("a\u0000b\u001fc\u0080d\u009f.pdf", false), "abcd.pdf");
});

test("방향 제어 문자를 지운다(이름 표시 속임: 보고서 + U+202E + fdp.exe)", () => {
  assert.equal(downloadName("보고서\u202efdp.exe", false), "보고서fdp.exe.pdf");
  const bidi = "\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069\u200e\u200f\u061c";
  assert.equal(downloadName(`가${bidi}나.pdf`, true), "가나-편집.pdf");
});

test("폭 없는 문자(U+200B·200D·2060, U+FEFF)를 지운다", () => {
  assert.equal(downloadName("\ufeff계\u200b약서\u200d.pdf", false), "계약서.pdf");
  // 가운데의 U+FEFF(앞뒤의 것은 trim 이 지우므로 가운데에 둔다 — 과제 14 검토 m2)
  assert.equal(downloadName("계\ufeff약.pdf", false), "계약.pdf");
  assert.equal(downloadName("계\u2060약.pdf", false), "계약.pdf");
});

test("U+200C(ZWNJ)는 지우지 않는다: 페르시아어·인도계 문자의 철자에 쓰인다(과제 14 Ruling)", () => {
  assert.equal(downloadName("می\u200cخواهم.pdf", false), "می\u200cخواهم.pdf");
});

test("줄·문단 구분자(U+2028·2029), 소프트 하이픈(U+00AD), 몽골 모음 구분자(U+180E)를 지운다(과제 14 검토 m3)", () => {
  assert.equal(downloadName("계\u2028약\u2029서\u00ad\u180e.pdf", false), "계약서.pdf");
});

test("한글 채움 문자(U+3164·115F·1160·FFA0)뿐인 이름은 기본 이름(과제 14 검토 m3)", () => {
  assert.equal(downloadName("\u3164\u115f\u1160\uffa0.pdf", false), "문서.pdf");
  assert.equal(downloadName("\u3164 \u3164", true), "문서-편집.pdf");
});

test("지우고 나서 비면 기본 이름", () => {
  assert.equal(downloadName("\u202e\u200b\u0007.pdf", false), "문서.pdf");
  assert.equal(downloadName("\u202e\u200b\u0007", true), "문서-편집.pdf");
});

test("한글 조합에 쓰이는 글자는 그대로(첫가끝 자모·한글 채움 문자)", () => {
  const oldHangul = "\u1100\u119e\u11a8"; // 옛한글: 조합형으로만 쓸 수 있어 NFC 뒤에도 남는다
  const filler = "\u3164\u115f\u1160";
  assert.equal(downloadName(`${oldHangul}${filler}.pdf`, false), `${oldHangul}${filler}.pdf`);
});

test("brief: 빈 이름은 문서.pdf", () => {
  assert.equal(downloadName("", false), "문서.pdf");
  assert.equal(downloadName("", true), "문서-편집.pdf");
  assert.equal(downloadName(".pdf", false), "문서.pdf");
  assert.equal(downloadName("   ", false), "문서.pdf");
});

test("brief 밖: 끝의 점·공백은 지운다(Windows 가 지워 이름이 바뀐다)", () => {
  assert.equal(downloadName("보고서. .pdf", false), "보고서.pdf");
  assert.equal(downloadName("  앞뒤 공백  .pdf", false), "앞뒤 공백.pdf");
  assert.equal(downloadName("끝점...", false), "끝점.pdf");
});

test("brief 밖: Windows 예약 이름은 앞에 _ 를 붙인다(대소문자·뒤 확장자 무관)", () => {
  assert.equal(downloadName("CON.pdf", false), "_CON.pdf");
  assert.equal(downloadName("nul", false), "_nul.pdf");
  assert.equal(downloadName("com1.pdf", false), "_com1.pdf");
  assert.equal(downloadName("LPT9.pdf", false), "_LPT9.pdf");
  assert.equal(downloadName("aux.tar.pdf", false), "_aux.tar.pdf");
  // 예약 이름이 아닌 것
  assert.equal(downloadName("CON.pdf", true), "CON-편집.pdf");
  assert.equal(downloadName("console.pdf", false), "console.pdf");
  assert.equal(downloadName("com10.pdf", false), "com10.pdf");
});

test("brief 밖: NFD(맥 파일 이름)는 NFC 로 모은다", () => {
  const nfd = "계약서.pdf".normalize("NFD");
  assert.notEqual(nfd, "계약서.pdf");
  assert.equal(downloadName(nfd, false), "계약서.pdf");
});

test("brief 밖: UTF-8 255바이트를 넘으면 이름 줄기를 잘라 .pdf·-편집 을 지킨다", () => {
  assert.equal(MAX_NAME_BYTES, 255);
  const long = "가".repeat(120); // 360바이트
  const plain = downloadName(`${long}.pdf`, false);
  assert.ok(utf8(plain) <= 255, `${utf8(plain)}`);
  assert.ok(plain.endsWith(".pdf"));
  assert.equal(plain, `${"가".repeat(83)}.pdf`); // 83×3 + 4 = 253
  const edited = downloadName(`${long}.pdf`, true);
  assert.ok(utf8(edited) <= 255);
  assert.ok(edited.endsWith("-편집.pdf"));
  assert.equal(edited, `${"가".repeat(81)}-편집.pdf`); // 243 + 7 + 4 = 254
});

test("brief 밖: 자를 때 서로게이트 쌍(이모지)을 반으로 가르지 않고, 자른 끝의 점·공백도 지운다", () => {
  const name = downloadName(`${"😀".repeat(70)}.pdf`, false); // 4바이트 × 70 = 280
  assert.ok(utf8(name) <= 255);
  assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(name), "짝 잃은 서로게이트");
  assert.equal(name, `${"😀".repeat(62)}.pdf`);
  const dotted = downloadName(`${"a".repeat(250)} .....pdf`, false);
  assert.ok(utf8(dotted) <= 255);
  assert.equal(dotted, `${"a".repeat(250)}.pdf`);
});

test("예약 이름은 _ 를 붙인 뒤에 길이를 맞춘다: 255바이트를 넘지 않는다", () => {
  const long = "CON." + "a".repeat(260);
  for (const changed of [false, true]) {
    const name = downloadName(long, changed);
    assert.ok(name.startsWith("_CON."), name);
    assert.ok(new TextEncoder().encode(name).length <= MAX_NAME_BYTES, String(new TextEncoder().encode(name).length));
  }
  assert.equal(new TextEncoder().encode(downloadName(long, false)).length, MAX_NAME_BYTES);
});

// ── 과제 13: 추출·나누기 이름 ─────────────────────────────────────────────────────────────

test("extractName: 원래 이름-추출.pdf (확장자는 대소문자 없이 떼고 소문자로 붙인다)", () => {
  assert.equal(extractName("보고서.pdf"), "보고서-추출.pdf");
  assert.equal(extractName("보고서"), "보고서-추출.pdf");
  assert.equal(extractName("a.PDF"), "a-추출.pdf");
  assert.equal(extractName(" 이름/에:금지*글자.pdf "), "이름_에_금지_글자-추출.pdf", "downloadName 과 같은 정리");
});

test("splitZipName·splitEntryName: 번호는 total 의 자릿수만큼 0 으로 채운다", () => {
  assert.equal(splitZipName("보고서.pdf"), "보고서-나누기.zip");
  assert.equal(splitEntryName("보고서.pdf", 1, 4), "보고서-1.pdf");
  assert.equal(splitEntryName("보고서.pdf", 3, 12), "보고서-03.pdf");
  assert.equal(splitEntryName("보고서.pdf", 7, 500), "보고서-007.pdf");
  assert.equal(splitEntryName("보고서.pdf", 12, 12), "보고서-12.pdf");
});

test("250바이트짜리 이름 → 255바이트 이하, 접미사·번호·확장자가 온전하다(자르는 것은 원래 이름 쪽)", () => {
  const long = `${"가".repeat(82)}ab.pdf`; // 246 + 2 + 4 = 252바이트(확장자 포함)
  const name250 = `${"a".repeat(246)}.pdf`; // 250바이트
  for (const original of [long, name250, `${"😀".repeat(70)}.pdf`]) {
    const ex = extractName(original);
    assert.ok(utf8(ex) <= MAX_NAME_BYTES && ex.endsWith("-추출.pdf"), ex);
    const zip = splitZipName(original);
    assert.ok(utf8(zip) <= MAX_NAME_BYTES && zip.endsWith("-나누기.zip"), zip);
    const entry = splitEntryName(original, 7, 500);
    assert.ok(utf8(entry) <= MAX_NAME_BYTES && entry.endsWith("-007.pdf"), entry);
    assert.ok(!/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(ex + zip + entry), "짝 잃은 서로게이트");
  }
});

test("예약 이름 판정은 붙인 뒤의 이름 기준(downloadName 과 같음): 접미사가 붙으면 예약 이름이 아니다", () => {
  assert.equal(extractName("con.pdf"), "con-추출.pdf");
  assert.equal(splitEntryName("NUL", 1, 2), "NUL-1.pdf");
  assert.equal(extractName("aux.x.pdf"), "_aux.x-추출.pdf", "첫 점 앞이 예약 이름이면 _");
});

test("과제 15 검토 B-9: 점으로 시작하는 이름은 앞 점을 지운다(풀거나 내려받으면 숨김 파일이 되지 않게)", () => {
  assert.equal(splitEntryName(".hidden.pdf", 1, 12), "hidden-01.pdf");
  assert.equal(downloadName(".hidden.pdf", true), "hidden-편집.pdf");
  assert.equal(downloadName("...보고서.pdf", false), "보고서.pdf");
  assert.equal(extractName(" .숨김.pdf"), "숨김-추출.pdf");
  assert.equal(splitZipName(".pdf"), "문서-나누기.zip");
  assert.equal(downloadName("...", false), "문서.pdf");
  assert.equal(downloadName("a.b.pdf", false), "a.b.pdf", "가운데 점은 그대로");
});
