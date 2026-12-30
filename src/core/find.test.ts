import { test } from "node:test";
import assert from "node:assert/strict";
import { findInPage, nextMatchIndex, prepareQuery, type Match, type TextItem } from "./find.ts";

const items = (...strs: string[]): TextItem[] => strs.map((str) => ({ str, hasEOL: false }));
const pos = (item: number, offset: number) => ({ item, offset });

test("prepareQuery: 앞뒤 공백 제거, 공백 묶음은 한 칸, 소문자. 빈 입력은 ''", () => {
  assert.equal(prepareQuery("  Hello   World "), "hello world");
  assert.equal(prepareQuery(""), "");
  assert.equal(prepareQuery(" \t\n "), "");
  assert.equal(prepareQuery("a \tb"), "a b");
});

test("prepareQuery: NFC 로 모은다(조합형 자모 검색어)", () => {
  assert.equal(prepareQuery("한글".normalize("NFD")), "한글");
});

test("한 항목 안: 'Hello World' 에서 world", () => {
  assert.deepEqual(findInPage(items("Hello World"), "world", 0), [{ page: 0, start: pos(0, 6), end: pos(0, 11) }]);
});

test("항목에 걸침: ['계약', '서'] 에서 계약서", () => {
  assert.deepEqual(findInPage(items("계약", "서"), "계약서", 3), [{ page: 3, start: pos(0, 0), end: pos(1, 1) }]);
});

test("줄 넘김: hasEOL 뒤에는 공백 한 칸 — '갑은 을에게' 는 1건, '갑은을에게' 는 0건", () => {
  const t: TextItem[] = [{ str: "갑은", hasEOL: true }, { str: "을에게", hasEOL: false }];
  assert.deepEqual(findInPage(t, "갑은 을에게", 0), [{ page: 0, start: pos(0, 0), end: pos(1, 3) }]);
  assert.deepEqual(findInPage(t, "갑은을에게", 0), []);
});

test("공백 묶음: ['a', ' ', ' ', 'b'] 에서 'a b' 1건, end 는 b 다음", () => {
  assert.deepEqual(findInPage(items("a", " ", " ", "b"), "a b", 0), [{ page: 0, start: pos(0, 0), end: pos(3, 1) }]);
});

test("공백 묶음: 탭·NBSP·여러 칸도 한 칸으로", () => {
  assert.equal(findInPage(items("a  \t b"), "a b", 0).length, 1);
});

test("대소문자: PDF 를 pdf 로 1건", () => {
  assert.equal(findInPage(items("The PDF file"), prepareQuery("pdf"), 0).length, 1);
});

test("겹침: aaa 에서 aa 는 1건(겹치는 일치는 건너뛴다)", () => {
  assert.deepEqual(findInPage(items("aaa"), "aa", 0), [{ page: 0, start: pos(0, 0), end: pos(0, 2) }]);
});

test("여러 건은 본문 순서대로", () => {
  const found = findInPage(items("ab x", "ab", "yab"), "ab", 1);
  assert.deepEqual(
    found.map((m) => [m.start, m.end]),
    [
      [pos(0, 0), pos(0, 2)],
      [pos(1, 0), pos(1, 2)],
      [pos(2, 1), pos(2, 3)],
    ],
  );
});

test("빈 query → [], 빈 items → []", () => {
  assert.deepEqual(findInPage(items("abc"), "", 0), []);
  assert.deepEqual(findInPage([], "a", 0), []);
});

test("빈 문자열 항목은 번호만 차지한다(위치는 원래 항목 번호)", () => {
  assert.deepEqual(findInPage(items("", "x", "", "yz"), "xyz", 0), [{ page: 0, start: pos(1, 0), end: pos(3, 2) }]);
});

test("한글 NFD 본문(조합형 자모)을 NFC 검색어로 찾는다 — 위치는 원래 글자(자모) 단위", () => {
  const nfd = "가나 한글 끝".normalize("NFD"); // 한·글은 자모 3개, 가·나·끝은 자모 2~3개
  const found = findInPage(items(nfd), prepareQuery("한글"), 0);
  assert.equal(found.length, 1);
  const m = found[0] as Match;
  assert.equal(nfd.slice(m.start.offset, m.end.offset).normalize("NFC"), "한글");
});

test("한글 NFD 본문: 음절 일부(초성만)로는 맞지 않는다", () => {
  assert.deepEqual(findInPage(items("한".normalize("NFD")), prepareQuery("ㅎ"), 0), []);
});

test("터키어 İ: 소문자로 길이가 바뀌어도 위치가 원래 글자를 가리킨다", () => {
  const t = items("İSTANBUL");
  const m = findInPage(t, prepareQuery("stanbul"), 0)[0];
  assert.deepEqual(m, { page: 0, start: pos(0, 1), end: pos(0, 8) });
  // İ 자체(소문자 'i̇' 두 글자)로 찾으면 그 한 글자를 가리킨다
  assert.deepEqual(findInPage(t, prepareQuery("İ"), 0)[0], { page: 0, start: pos(0, 0), end: pos(0, 1) });
});

test("그리스어 끝 시그마: ΟΔΟΣ 를 οδος / ΟΔΟΣ 로 찾는다(σ·ς 를 같게 본다)", () => {
  assert.equal(findInPage(items("ΟΔΟΣ"), prepareQuery("οδος"), 0).length, 1);
  assert.equal(findInPage(items("οδοσ"), prepareQuery("ΟΔΟΣ"), 0).length, 1);
});

test("한계: 전각(ＡＢＣ)과 반각(ABC)은 같게 보지 않는다(NFKC 를 쓰지 않음)", () => {
  assert.deepEqual(findInPage(items("ＡＢＣ"), prepareQuery("abc"), 0), []);
});

test("한계: 줄 끝 하이픈은 잇지 않는다('계약-' + 줄 넘김 + '서')", () => {
  const t: TextItem[] = [{ str: "계약-", hasEOL: true }, { str: "서", hasEOL: false }];
  assert.deepEqual(findInPage(t, "계약서", 0), []);
});

test("서로게이트 쌍(이모지·확장 한자)도 깨지지 않는다", () => {
  const t = items("a😀b𠀋c");
  assert.deepEqual(findInPage(t, "😀b𠀋", 0), [{ page: 0, start: pos(0, 1), end: pos(0, 6) }]);
});

test("본문 끝·처음의 공백은 일치에 끼지 않는다", () => {
  assert.deepEqual(findInPage([{ str: "  ab  ", hasEOL: true }, { str: " ab", hasEOL: true }], "ab ab", 0), [
    { page: 0, start: pos(0, 2), end: pos(1, 3) },
  ]);
});

const at = (page: number): Match => ({ page, start: pos(0, 0), end: pos(0, 1) });
const list = [at(0), at(2), at(2), at(5)];

test("nextMatchIndex: current 가 있으면 다음·이전, 끝에서 처음으로 돈다", () => {
  assert.equal(nextMatchIndex(list, 1, { page: 0 }, 1), 2);
  assert.equal(nextMatchIndex(list, 3, { page: 0 }, 1), 0);
  assert.equal(nextMatchIndex(list, 0, { page: 0 }, -1), 3);
});

test("nextMatchIndex: current null 이면 from.page 쪽 이후 첫 일치, 없으면 처음으로", () => {
  assert.equal(nextMatchIndex(list, null, { page: 2 }, 1), 1);
  assert.equal(nextMatchIndex(list, null, { page: 3 }, 1), 3);
  assert.equal(nextMatchIndex(list, null, { page: 6 }, 1), 0);
});

test("nextMatchIndex: current null, dir −1 이면 from.page 쪽까지의 마지막 일치, 없으면 끝으로", () => {
  assert.equal(nextMatchIndex(list, null, { page: 2 }, -1), 2);
  assert.equal(nextMatchIndex(list, null, { page: 1 }, -1), 0);
  assert.equal(nextMatchIndex([at(3), at(4)], null, { page: 1 }, -1), 1);
});

test("nextMatchIndex: 일치가 없으면 null, 범위 밖 current 는 null 처럼", () => {
  assert.equal(nextMatchIndex([], null, { page: 0 }, 1), null);
  assert.equal(nextMatchIndex([], 0, { page: 0 }, 1), null);
  assert.equal(nextMatchIndex(list, 9, { page: 2 }, 1), 1);
});

test("가운뎃점: · 로 찾아도 ᆞ 로 찾아도 둘 다 찾는다. 강조는 그 글자만(ᆞ 가 앞 음절에 붙지 않음)", () => {
  const t = items("예·적금 예ᆞ적금");
  assert.equal(findInPage(t, prepareQuery("예·적"), 0).length, 2);
  assert.equal(findInPage(t, prepareQuery("예ᆞ적"), 0).length, 2);
  assert.deepEqual(findInPage(items("가ᆞ나"), "가", 0), [{ page: 0, start: pos(0, 0), end: pos(0, 1) }]);
});

test("한계: 항목 경계에서 잘린 NFD 음절(['하', 'ᆫ글'])은 찾지 않는다", () => {
  assert.deepEqual(findInPage(items("하", "ᆫ글"), "한글", 0), []);
});
