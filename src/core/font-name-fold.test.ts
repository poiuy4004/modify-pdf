import { test } from "node:test";
import assert from "node:assert/strict";
import { fallbackFor, foldName, ownedCandidates, sameFontName, serifByName } from "./font-name-fold.ts";

test("foldName: #xx 풀기·꼬리표·구분자·대소문자", () => {
  assert.equal(foldName("ABCDEF+Malgun#20Gothic-Bold"), "malgungothicbold");
  assert.equal(foldName("Noto_Sans KR"), "notosanskr");
  assert.equal(foldName("abcdef+X"), "abcdef+x"); // 소문자 꼬리표는 꼬리표가 아니다
  assert.equal(foldName(""), "");
});

test("sameFontName: 같거나 앞부분이 가족 이름", () => {
  assert.equal(sameFontName("NotoSansKR-Regular", ["Noto Sans KR"]), true);
  assert.equal(sameFontName("NotoSansKR", ["Noto Sans KR"]), true);
  assert.equal(sameFontName("NotoSerifKR", ["Noto Sans KR"]), false);
  assert.equal(sameFontName("NotoSans", ["Noto Sans KR"]), false);
  assert.equal(sameFontName("", [""]), false);
  // 별개 가족은 앞부분이 같아도 아니다(굵기·기울기 낱말만 남을 때만 접두 일치)
  assert.equal(sameFontName("BatangChe", ["Batang"]), false);
  assert.equal(sameFontName("GulimChe", ["Gulim"]), false);
  assert.equal(sameFontName("ArialNarrow", ["Arial"]), false);
  assert.equal(sameFontName("NotoSansCJKkr-Regular", ["Noto Sans KR"]), false);
  assert.equal(sameFontName("Arial,Bold", ["Arial"]), true);
  assert.equal(sameFontName("Arial-BoldMT", ["Arial"]), true);
  assert.equal(sameFontName("Arial,BoldItalic", ["Arial"]), true);
  assert.equal(sameFontName("NotoSansKR-Bold", ["Noto Sans KR"]), true);
  assert.equal(foldName("Arial,Bold"), "arialbold");
  assert.equal(sameFontName("Anything", [""]), false);
});

test("ownedCandidates: 가족이 맞는 것, 굵기가 맞는 것 먼저, 펜글씨는 없다", () => {
  assert.deepEqual(ownedCandidates("BAAAAA+NotoSerifKR-Bold"), ["serif-700", "serif-400"]);
  assert.deepEqual(ownedCandidates("NotoSansKR-Regular"), ["sans-400", "sans-700"]);
  assert.deepEqual(ownedCandidates("NotoSansCJKkr-Regular"), []);
  assert.deepEqual(ownedCandidates("NanumPen-Regular"), []);
  assert.deepEqual(ownedCandidates("Batang"), []);
  assert.deepEqual(ownedCandidates("NotoSansKRChe"), []);
  assert.deepEqual(ownedCandidates("NotoSerifKR,Bold"), ["serif-700", "serif-400"]);
});

test("fallbackFor: Serif 플래그가 참이 아니어도 이름에 명조 낱말이 있으면 명조(pdf-lib 조각은 플래그가 없다 — 과제 11b)", () => {
  assert.equal(fallbackFor({ baseName: "NotoSerifKR-Regular", serif: false, bold: false }), "serif-400");
  assert.equal(fallbackFor({ baseName: "NotoSerifKR-Bold", serif: false, bold: null }), "serif-700");
  for (const name of ["HYMyungjo", "MS-Mincho", "STSong", "MingLiU", "Batang", "SMyeongjo"]) {
    assert.equal(fallbackFor({ baseName: name, serif: false, bold: false }), "serif-400", name);
  }
  // "sans" 가 먼저: sansserif·sans-serif 는 고딕
  for (const name of ["MicrosoftSansSerif", "Sans-Serif", "NotoSansKR-Regular"]) {
    assert.equal(fallbackFor({ baseName: name, serif: false, bold: false }), "sans-400", name);
    assert.equal(fallbackFor({ baseName: name, serif: null, bold: false }), "sans-400", name);
  }
  assert.equal(fallbackFor({ baseName: "Helvetica", serif: false, bold: false }), "sans-400");
  assert.equal(fallbackFor({ baseName: "Helvetica", serif: true, bold: false }), "serif-400", "플래그가 참이면 그대로 명조");
});

test("fallbackFor: 꼴 정보 → 이름 → sans-400", () => {
  assert.equal(fallbackFor({ baseName: "HYGothic-Medium", serif: null, bold: null }), "sans-400");
  assert.equal(fallbackFor({ baseName: "Batang", serif: true, bold: false }), "serif-400");
  assert.equal(fallbackFor({ baseName: "MalgunGothicBold", serif: false, bold: null }), "sans-700");
  assert.equal(fallbackFor({ baseName: "Foo", serif: null, bold: true }), "sans-700"); // /FontWeight 700
  assert.equal(fallbackFor({ baseName: "HYMyeongjo-ExtraBold", serif: null, bold: null }), "serif-700");
  assert.equal(fallbackFor({ baseName: "MS-Mincho", serif: null, bold: null }), "serif-400");
  assert.equal(fallbackFor({ baseName: "Unknown", serif: null, bold: null }), "sans-400");
  assert.equal(fallbackFor({ baseName: "NotoSerifKR-Bold", serif: null, bold: false }), "serif-400"); // 꼴 정보(bold:false)가 이름의 Bold 보다 앞
});

test("ownedCandidates: 조각의 꼴 정보 bold 가 있으면 이름보다 그것으로 굵기 차례를 정한다(과제 10 — 과제 3 검토 M5)", () => {
  assert.deepEqual(ownedCandidates("NotoSansKR", true), ["sans-700", "sans-400"]);
  assert.deepEqual(ownedCandidates("NotoSansKR-Bold", false), ["sans-400", "sans-700"]);
  assert.deepEqual(ownedCandidates("NotoSansKR-Bold", null), ["sans-700", "sans-400"], "null 이면 이름");
});

test("serifByName(과제 11 수정 1 — 명조 낱말 한 곳): 고딕 낱말이 먼저, 그다음 명조 낱말. Times·한글 '명조'·'바탕' 도 명조(입력 칸 글꼴과 대체가 같은 판단)", () => {
  for (const name of ["TimesNewRomanPSMT", "함초롬바탕", "HY신명조", "HYSMyeongJo-Medium", "NotoSerifKR-Regular", "Batang"]) assert.equal(serifByName(name), true, name);
  for (const name of ["MicrosoftSansSerif", "NotoSansKR-Regular", "Malgun Gothic", "Helvetica", "나눔고딕"]) assert.equal(serifByName(name), false, name);
  assert.equal(fallbackFor({ baseName: "TimesNewRomanPSMT", serif: null, bold: null }), "serif-400");
});
