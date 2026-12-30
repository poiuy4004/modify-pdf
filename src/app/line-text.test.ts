// 4단계 A 과제 11: 글 편집 문구 — 갈래·고칠 수 없는 까닭·거절·내려받기 요약.
import { test } from "node:test";
import assert from "node:assert/strict";
import { LINE_BLOCKS, type PageBlock } from "../core/line-info.ts";
import { MAX_LINE_CHARS } from "../core/limits.ts";
import {
  editedPageText, layerOpened, LINE_BLOCK_TEXT, LINE_TAG_TEXT, LINE_TEXT, morePagesText, PAGE_BLOCK_TEXT, refusalText, summaryLines, verdictLines,
} from "./line-text.ts";

test("verdictLines: 갈래 차례대로 스펙 3.2 의 문구", () => {
  assert.deepEqual(verdictLines({ tags: ["shifted", "erased"], erased: 3, overflow: true }), [
    "3자를 지웠습니다",
    "글자 자리가 원래 조판과 조금 다를 수 있습니다",
    "줄이 길어졌습니다 — 옆 내용과 겹치는지 확인하세요",
  ]);
  assert.deepEqual(verdictLines({ tags: [], erased: 0, overflow: false }), []);
  assert.deepEqual(verdictLines({ tags: ["erased"], erased: 1200, overflow: false }), ["1,200자를 지웠습니다"]);
});

test("까닭 문구는 모든 코드를 덮고 비어 있지 않다", () => {
  for (const b of LINE_BLOCKS) assert.ok(LINE_BLOCK_TEXT[b].length > 0, b);
  for (const b of ["no-text", "unreadable", "duplicate-page"] as const satisfies readonly PageBlock[]) assert.ok(PAGE_BLOCK_TEXT[b].length > 0, b);
  assert.equal(LINE_BLOCK_TEXT.invisible, "보이지 않는 글(스캔 문서의 글자 층)은 고칠 수 없습니다");
  assert.equal(PAGE_BLOCK_TEXT["duplicate-page"], "이 쪽은 문서 안에서 여러 번 쓰여 글을 고칠 수 없습니다");
  assert.equal(LINE_TAG_TEXT.erased, "지움");
  assert.equal(LINE_TAG_TEXT.shifted, "자리 달라짐");
});

test("refusalText: blocked 는 그 block, 없으면 쪽 까닭, 그것도 없으면 고치지 못했습니다", () => {
  assert.equal(refusalText({ ok: false, reason: "blocked", block: "vertical" }), "세로쓰기 글은 고칠 수 없습니다");
  assert.equal(refusalText({ ok: false, reason: "blocked" }, "duplicate-page"), PAGE_BLOCK_TEXT["duplicate-page"]);
  assert.equal(refusalText({ ok: false, reason: "blocked" }), LINE_TEXT.failedApply);
  assert.equal(refusalText({ ok: false, reason: "glyph-missing", char: "힣" }), "\"힣\" 글자가 이 문서에 없어 넣을 수 없습니다");
  assert.equal(refusalText({ ok: false, reason: "print-mismatch" }), "줄을 찾지 못했습니다");
  assert.equal(refusalText({ ok: false, reason: "too-long" }), "한 줄에 1,000자까지 넣을 수 있습니다");
  assert.equal(refusalText({ ok: false, reason: "bad-layout" }), "글자 자리를 정하지 못해 고칠 수 없습니다");
  for (const r of ["readback", "verify"] as const) assert.equal(refusalText({ ok: false, reason: r }), "고치지 못했습니다");
  // conflict 는 다시 해도 같다 — 까닭과 나갈 길을 알린다(최종 검토 Minor 8)
  assert.equal(refusalText({ ok: false, reason: "conflict" }), LINE_TEXT.conflict);
  assert.match(LINE_TEXT.conflict, /이미 고친 다른 줄/);
  assert.match(LINE_TEXT.conflict, /원래대로/);
  assert.match(LINE_TEXT.conflict, /다시 해도/);
  // 5단계 D(과제 12 검토 m8): 문단에 든 줄·받아진 문단을 밀어내는 편집도 conflict 다(줄 판정·바꾸기) — 문단도 부딪힌 상대로 말한다
  assert.match(LINE_TEXT.conflict, /문단으로 고친 내용/);
  assert.match(LINE_TEXT.conflict, /줄이나 문단을 먼저 원래대로/);
  // 원래대로 돌려도 다른 까닭으로 거절될 수 있으니 보장하지 않는다(최종 재검토 N4)
  assert.doesNotMatch(LINE_TEXT.conflict, /고칠 수 있습니다/);
  assert.equal(refusalText({ ok: false, reason: "stale" }), LINE_TEXT.stale);
  assert.notEqual(LINE_TEXT.stale, LINE_TEXT.failedApply);
});

test("revertFailed(4단계 B 과제 10): [원래대로] 연쇄가 던진 경우 — 어디까지 들어갔는지 모르므로 '돌리지 못했다'고 단정하지 않고 확인을 권한다", () => {
  assert.match(LINE_TEXT.revertFailed, /오류가 났습니다/);
  assert.match(LINE_TEXT.revertFailed, /확인해 주세요/);
  assert.doesNotMatch(LINE_TEXT.revertFailed, /돌리지 못했/);
  assert.notEqual(LINE_TEXT.revertFailed, LINE_TEXT.failedApply);
});

test("summaryLines: 총수와 0 이 아닌 갈래만", () => {
  assert.deepEqual(summaryLines({ total: 3, erased: 1, shifted: 0, bold: 0, imported: 0, "same-name": 0, fallback: 0 }), ["글 3곳을 고쳤습니다", "그 가운데 지움 1곳"]);
  // 갈래 차례는 스펙 5.3 의 예시("…자리 달라짐 3곳, 지움 1곳")를 따른다(수정 1 — 스펙이 계획보다 우선)
  assert.deepEqual(summaryLines({ total: 4, erased: 1, shifted: 2, bold: 0, imported: 0, "same-name": 0, fallback: 0 }), ["글 4곳을 고쳤습니다", "그 가운데 자리 달라짐 2곳, 지움 1곳"]);
  assert.deepEqual(summaryLines({ total: 2, erased: 0, shifted: 0, bold: 0, imported: 0, "same-name": 0, fallback: 0 }), ["글 2곳을 고쳤습니다"]);
});

test("summaryLines: 편집 하나가 두 갈래면 두 수에 모두 든다(갈래 수의 합이 총수를 넘을 수 있다 — 과제 14)", () => {
  // 갈래 차례는 스펙 5.3 예시(자리 달라짐, 지움) — 과제 11 수정 1
  assert.deepEqual(summaryLines({ total: 4, erased: 2, shifted: 3, bold: 0, imported: 0, "same-name": 0, fallback: 0 }), ["글 4곳을 고쳤습니다", "그 가운데 자리 달라짐 3곳, 지움 2곳"]);
});

test("편집 표시의 문구(과제 14)", () => {
  // 스펙 5.3 이 이름 지은 것만(나머지 문구는 쓰는 곳의 시험이 덮는다 — 검토 Minor 8)
  assert.equal(LINE_TEXT.summaryTitle, "글 편집");
  assert.equal(LINE_TEXT.marksToggle, "편집 표시 보기");
  assert.equal(morePagesText(12), "외 12쪽");
  assert.equal(editedPageText(3, 1), "3쪽 1곳");
  assert.equal(editedPageText(1234, 2), "1,234쪽 2곳");
});

test("layerOpened", () => {
  assert.equal(layerOpened(5), "글 고치기: 줄 5개. 위·아래 화살표로 줄을 고르고 Enter 로 고칩니다");
});

test("줄당 상한 문구는 상수(MAX_LINE_CHARS)와 같은 수다", () => {
  assert.ok(LINE_TEXT.clipped.includes(`${MAX_LINE_CHARS.toLocaleString("ko-KR")}자`));
});

test("겹친 공백 알림(과제 13 — 조정자 판정): 미리 판정이 접힌 글(text)을 낼 때 판정 자리에", () => {
  assert.equal(LINE_TEXT.spacesFolded, "겹친 공백은 하나로 남습니다");
});

test("줄용 버림 문구(과제 13 수정 1): 텍스트 상자 문구 꼴 — 무엇을 하지 않았는지와 할 일", () => {
  assert.equal(LINE_TEXT.droppedDownload, "고치던 줄·문단을 끝내지 못해 내려받지 않았습니다 — 끝내거나 Esc 로 버린 뒤 다시 내려받으세요");
  assert.equal(LINE_TEXT.droppedOpen, "고치던 줄·문단을 끝내지 못해 파일을 열지 않았습니다 — 끝내거나 Esc 로 버린 뒤 다시 여세요");
});

test("굵게의 갈래 문구와 요약(B)", () => {
  assert.deepEqual(verdictLines({ tags: ["bold"], erased: 0, overflow: false }), ["굵게는 획을 더해 표현했습니다"]);
  assert.deepEqual(summaryLines({ total: 3, erased: 0, shifted: 1, bold: 2, imported: 0, "same-name": 0, fallback: 0 }), ["글 3곳을 고쳤습니다", "그 가운데 자리 달라짐 1곳, 흉내 굵게 2곳"]);
});

test("바꾸기의 탭·줄바꿈 거절 문구는 그 글자를 말한다(과제 7 수정 1 — 엔진이 탭·CR·LF 줄에서만 낸다)", () => {
  const t = refusalText({ ok: false, reason: "tab-break" });
  assert.match(t, /탭/);
  assert.match(t, /줄바꿈/);
});

test("tab-break 문구는 그 까닭이 나는 모든 경우에 참이다(과제 7 재검토 r2)", () => {
  // 경우: ① 탭이 바꿀 곳 밖에 있는 줄 — 그 탭이 공백이 된다 ② 탭이 바꿀 곳 안에만 있는 줄(찾기가 탭을 공백으로 접어 "a b" 가 "A\tB" 에
  // 맞는다) — 그 탭은 바꿀 말로 갈아 끼워져 사라진다 ③ LF·CR 줄 ④ 탭 줄의 서식 바꾸기(과제 8 — 흐름이 엔진에 묻기 전에 낸다): 편집 글은
  // 걸러진 글이라 그 글자를 둘 수 없다. 그래서 "공백으로 바뀌므로"처럼 한 가지 결과로 단정하지 않고, 늘 참인 사실(고친 줄에는 그 글자를 둘
  // 수 없다)과 두 결과를 함께 말한다
  const t = refusalText({ ok: false, reason: "tab-break" });
  assert.match(t, /고친 줄에는 그 글자를 둘 수 없/);
  assert.match(t, /공백으로 바뀌거나 사라질 수 있/);
  assert.doesNotMatch(t, /바뀌므로/);
});

test("서식 거절 문구 넷", () => {
  for (const reason of ["format-color", "format-mode", "format-ops", "format-check"] as const) {
    assert.notEqual(refusalText({ ok: false, reason }), "");
  }
});

test("서식 거절 문구는 엔진이 그 까닭을 내는 모든 경우에 맞는다(과제 4 — 경우마다 그 경우를 가리키는 말이 문구에 있다)", () => {
  /** [경우, 까닭, 문구가 담아야 하는 말]. 엔진 쪽에서 그 경우가 그 까닭을 내는 시험은 line-format-plan·span 시험(보고서 표) */
  const cases: readonly (readonly [string, "format-color" | "format-mode" | "format-ops" | "format-overflow", string])[] = [
    ["색: 모드 1·5(획만)", "format-mode", "테두리"],
    ["색: 모드 3(보이지 않음)", "format-mode", "보이지 않게"],
    ["색: 모드 7(잘라내기만)", "format-mode", "잘라내기"],
    ["색: 형제 q/Q 블록 줄에서 모드 2·6(채움+획) 글자와 0·4 글자가 섞임(과제 12a)", "format-mode", "테두리"],
    ["색: Type 3 d0 글리프", "format-mode", "그림 명령으로 그리는 글꼴"],
    ["굵게: 모드 2·6(채움+획)", "format-mode", "테두리"],
    ["굵게: 모드 4(채움+잘라내기)", "format-mode", "잘라내기"],
    ["굵게: CA≠ca", "format-mode", "테두리 투명도"],
    ["굵게: Type 3", "format-mode", "그림 명령으로 그리는 글꼴"],
    ["굵게: 획 굵기가 0 으로 반올림", "format-mode", "아주 작게"],
    ["굵게: 형제 q/Q 블록의 CTM 이 서로 닮음 변환(균등 배율·회전·반사)이 아님 — 비균등·기울임(과제 12a 수정 1)", "format-mode", "다르게 늘이거나 기울여"],
    ["줄 안 gs·Do·경로·Tr 등(cm·균형·형제 q/Q 는 색·굵게가 받는다 — 과제 12a)", "format-ops", "섞인 다른 명령"],
    ["색·굵게: 줄 안 q/Q 가 다른 걸침 꼴(범위 앞 q 를 닫고 끝남·범위 안 q 가 닫히지 않음·두 단 아래·바깥 깊이에서 찍힌 글자 — 과제 12a)", "format-ops", "섞인 다른 명령"],
    ["크기: 줄 안 q·Q·cm(형제 블록 줄은 범위 안 BT/ET 로도 — 과제 12a)", "format-ops", "섞인 다른 명령"],
    ["굵게: 줄 안 획 명령", "format-ops", "섞인 다른 명령"],
    ["크기: 줄 안 Tm·T*·BT·ET·Tz(과제 5 — Td·TD 만인 줄은 과제 5 확장이 받는다)", "format-ops", "섞인 다른 명령"],
    ["크기: 줄 안 Td·TD 의 tx 를 읽지 못함(피연산자 모자람 — 과제 5 확장)", "format-ops", "문서에 적힌 짜임"],
    ["크기: 세로 글꼴 글자(펜이 가로로 가지 않아 보정 식이 맞지 않음 — 과제 5 확장)", "format-ops", "폭을 셈할 수 없는 글자"],
    ["크기: 범위 안 '·\" 찍기(줄을 옮긴다 — 과제 5)", "format-ops", "줄바꿈과 함께"],
    ["크기: 줄 안 Tf 를 읽지 못함(피연산자 모자람 — 과제 5)", "format-ops", "문서에 적힌 짜임"],
    ["크기: 펜 보정을 셈할 수 없음(폭을 모르는 글자·끝 글자 크기나 장평 0 — 과제 5)", "format-ops", "폭을 셈할 수 없는 글자"],
    ["다른 줄 글자가 범위 안에", "format-ops", "섞인 다른 명령"],
    ["' 로 찍힌 글자에서 가르기", "format-ops", "줄바꿈과 함께"],
    ["모드 2·6 색·굵게: 획 상태를 모름", "format-ops", "알 수 없거나"],
    ["색(모드 2·6)·굵게: 원래 획 색을 되적을 수 없음(CS 만)", "format-color", "테두리 색"],
    ["크기: 되적을 글꼴 이름이 없음(폼 안·gs 글꼴 — 범위 훑기가 먼저 막는 그물, 과제 5)", "format-ops", "되돌릴 수 없는 그리기 상태"],
    ["범위 경계에 걸친 명령·문법 오류·폼 안 글자", "format-ops", "문서에 적힌 짜임"],
    ["색: 무늬 채움", "format-color", "무늬"],
    ["색: cs 만인 채움(되적을 수 없음)", "format-color", "특수 색"],
    ["굵게: 무늬·cs 만 채움(같은 색 획을 만들 수 없음)", "format-color", "글자 색"],
    ["크기: 길어진 줄이 같은 기준선에서 내용 차례로 뒤 줄과 한 줄로 이어짐(⑥ 다시 묶기 — 과제 5 수정 1)", "format-overflow", "크기를 줄여"],
    ["크기 + 줄 안 Td: 같은 이어짐(과제 5 확장·수정 1)", "format-overflow", "옆 내용과"],
  ];
  assert.equal(cases.length, 32); // 과제 5 본체 24(보고서의 "25"는 잘못 센 수 — 검토 Minor 3) + 확장(1a) 2 + 수정 1 2 + 과제 12a 3 + 12a 수정 1 1. 보고서의 문구 경우 표와 같은 수
  for (const [name, reason, phrase] of cases) assert.ok(refusalText({ ok: false, reason }).includes(phrase), `${name} → ${reason} 문구에 "${phrase}"`);
  // 색 전용 말("색을 바꿀 수 없") 대신 서식 일반으로 — 굵게에서 나와도 참
  assert.ok(!refusalText({ ok: false, reason: "format-color" }).includes("바꿀 수 없"));
  assert.ok(!refusalText({ ok: false, reason: "format-mode" }).includes("테두리만"));
});

test("넘침은 내용 차례 앞·뒤 어느 쪽이든 같은 말: 받아진 넘침(overflow)과 거절(format-overflow) 모두 \"줄이 길어\"로 시작(과제 5 수정 1)", () => {
  const accepted = verdictLines({ tags: ["shifted"], erased: 0, overflow: true });
  assert.ok(accepted.some((t) => t.startsWith("줄이 길어")));
  const refused = refusalText({ ok: false, reason: "format-overflow" });
  assert.ok(refused.startsWith("줄이 길어") && refused.includes("크기를 줄여"));
  assert.ok(!refusalText({ ok: false, reason: "format-check" }).includes("길어"));
});

test("format-empty 문구는 그 까닭이 나는 경우에 참이다(과제 8 수정 1 — 화면 흐름이 글을 모두 지운 줄의 서식 바꾸기에서만 낸다)", () => {
  // 경우 표: ① 글을 모두 지운 줄(편집 글 "")에 색·크기·굵게 어느 것을 주어도 — 빈 글에는 서식을 둘 수 없다(D1). 다른 경우에는 내지 않는다
  const t = refusalText({ ok: false, reason: "format-empty" });
  assert.match(t, /글을 모두 지운 줄/);
  assert.match(t, /서식을 줄 수 없/);
});

test("replace-limit 문구(최종 검토 I1): 그 까닭이 나는 경우(쪽 하나의 받아들이기 계산 상한)에 참 — 곳 하나만 바꾸는 [바꾸기]는 계산 둘이라 상한 안", () => {
  assert.equal(refusalText({ ok: false, reason: "replace-limit" }), "한 쪽에서 함께 확인할 곳이 많아 이 곳은 바꾸지 않았습니다 — 이 곳만 [바꾸기]로 바꿔 보세요");
});

test("새 글자의 글꼴 갈래 문구(C — D12)", () => {
  const v = (tag: "imported" | "same-name" | "fallback") => ({ tags: [tag], erased: 0, overflow: false, added: 3, fontName: "본고딕 보통" } as const);
  assert.deepEqual(verdictLines(v("imported")), ["3자를 ‘본고딕 보통’ 글꼴 파일에서 넣었습니다"]);
  assert.deepEqual(verdictLines(v("same-name")), ["3자를 같은 이름의 글꼴 파일(‘본고딕 보통’)로 넣었습니다"]);
  assert.deepEqual(verdictLines(v("fallback")), ["3자를 다른 글꼴(‘본고딕 보통’)로 넣었습니다"]);
  assert.deepEqual([LINE_TAG_TEXT.imported, LINE_TAG_TEXT["same-name"], LINE_TAG_TEXT.fallback], ["가져온 글자", "같은 이름 글꼴", "대체 글꼴"]);
  // 갈래의 정해진 차례(LINE_TAGS)로 늘어놓는다
  assert.deepEqual(verdictLines({ tags: ["fallback", "shifted"], erased: 0, overflow: false, added: 1, fontName: "A" }),
    ["글자 자리가 원래 조판과 조금 다를 수 있습니다", "1자를 다른 글꼴(‘A’)로 넣었습니다"]);
});

test("요약의 갈래 차례는 스펙 5.3 예시를 따른다(C — D12)", () => {
  assert.deepEqual(
    summaryLines({ total: 9, fallback: 1, imported: 2, "same-name": 3, shifted: 4, erased: 5, bold: 6 }),
    ["글 9곳을 고쳤습니다", "그 가운데 대체 글꼴 1곳, 가져온 글자 2곳, 같은 이름 글꼴 3곳, 자리 달라짐 4곳, 지움 5곳, 흉내 굵게 6곳"],
  );
});

test("새 거절 까닭 둘의 문구(C — D25)", () => {
  assert.equal(refusalText({ ok: false, reason: "font-lacks", char: "뷁" }), "‘뷁’ 글자가 고른 글꼴에도 없어 넣을 수 없습니다");
  assert.equal(refusalText({ ok: false, reason: "font-lacks" }), "고른 글꼴에 없는 글자가 있어 넣을 수 없습니다");
  assert.equal(refusalText({ ok: false, reason: "glyph-type3" }), "이 줄의 글꼴에는 새 글자를 넣을 수 없습니다(Type 3 글꼴)");
});
