// 5단계 B3 과제 17 고침 2 N1: 자식 출력의 말 찾기(GC29). 열거 값만 드는 열쇠는 건너뛰고, 까닭 문구는 검증기 틀과 정확히 같을 때만 건너뛴다.
// 말을 감시에서 빼지 않고, 숫자에 붙은 글자도 그대로 본다. 재검토 탐침(probe-guard.mjs)의 놓침과 고침 1 의 오탐을 함께 고정한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardTerms } from "./redact-b3-guard.mjs";
import { isTemplate, literalsOf } from "./redact-b3-guard-templates.mjs";

test("글자를 품은 3글자 이상 말이 문자열 값(이름 칸 제외)에 있으면 지우고 센다, 숫자만인 말은 보지 않는다", () => {
  const out = { name: "kim7731.pdf", criteria: { r1: { reason: "남음: KIM 7731 쪽" } }, list: ["ok", "x zqxw y"], b3: { n: 21 }, fail: "오류 21쪽" };
  const g = guardTerms(out, ["kim7731", "zqxw", "21"]);
  assert.equal(g.leaks, 2);
  assert.equal(g.result.name, "kim7731.pdf");
  assert.doesNotMatch(JSON.stringify(g.result.criteria), /KIM/i);
  assert.equal(g.result.fail, "오류 21쪽");
  assert.equal(guardTerms(out, []).leaks, 0);
});

test("재검토 탐침의 놓침: 흔한 낱말·이름·숫자 섞인 말·검증기 낱말 안의 말도 잡는다", () => {
  const cases = [["홍길동", "남음: 홍길동"], ["password", "열기 실패: password 틀림"], ["contents", "x contents y"], ["주소지", "주소지 칸"], ["form1040", "오류 form1040"], ["image7731", "오류 image7731"], ["ent", "center"]];
  for (const [term, text] of cases) assert.equal(guardTerms({ fail: text }, [term]).leaks, 1, `${term} 를 놓침`);
});

test("최종 고침(T17 m1): 두 글자 말은 틀이 아닌 문자열의 토막과 정확히 같을 때만 — 포함은 보지 않는다", () => {
  assert.equal(guardTerms({ fail: "주소 칸" }, ["주소"]).leaks, 1);
  assert.equal(guardTerms({ fail: "token 칸" }, ["to"]).leaks, 0, "to ⊂ token 은 오탐이 아니다");
  assert.equal(guardTerms({ fail: "x TO y" }, ["to"]).leaks, 1);
  assert.equal(guardTerms({ fail: "오류 21쪽" }, ["21"]).leaks, 0, "두 자리 숫자 말은 보지 않는다(쪽 번호·셈)");
});

test("최종 고침(M-13): 숫자만인 말은 여섯 자리 이상이면 본다(전화·등록 번호 꼴)", () => {
  assert.equal(guardTerms({ fail: "남음 0105551234" }, ["0105551234"]).leaks, 1);
  assert.equal(guardTerms({ fail: "쪽 12345" }, ["12345"]).leaks, 0, "다섯 자리까지는 쪽 번호·셈과 겹칠 수 있어 보지 않는다");
});

test("최종 고침(T17 m2): 열거 열쇠도 값이 닫힌 꼴(소문자 낱말·대문자 표지·문서 파일 이름)일 때만 건너뛴다", () => {
  assert.equal(guardTerms({ why: "홍길동 칸" }, ["홍길동"]).leaks, 1);
  assert.equal(guardTerms({ kind: "홍길동" }, ["홍길동"]).leaks, 1);
  assert.equal(guardTerms({ x: { reasons: ["홍길동 남음"] } }, ["홍길동"]).leaks, 1);
  assert.equal(guardTerms({ kind: "glyph-clip-mode", status: "PASS", name: "kim7731.pdf" }, ["glyph", "pass", "kim7731"]).leaks, 0);
});

test("고침 1 의 오탐이 다시 나지 않는다: 열거 열쇠(kind·reasons 등)와 검증기 까닭 틀에 든 말", () => {
  assert.equal(guardTerms({ kind: "image", reasons: ["glyph-width"], group: "sample", status: "PASS" }, ["age", "width", "sample", "pass"]).leaks, 0);
  assert.equal(guardTerms({ picks: [{ areas: [{ kind: "center" }] }] }, ["ent"]).leaks, 0);
  assert.equal(guardTerms({ reason: "열린 form-line 영역 없음" }, ["form", "line", "영역"]).leaks, 0);
  assert.equal(guardTerms({ reason: "영역 안 낱말 3개에 겹치는 엔진 말이 없음(말 만들기 확인 필요)" }, ["말이없음"]).leaks, 0, "구멍이 수인 틀");
});

test("틀과 정확히 같지 않으면 본다: 틀 뒤에 붙은 글·구멍에 든 글자 말", () => {
  assert.equal(guardTerms({ reason: "열린 form-line 영역 없음 zqxw" }, ["zqxw"]).leaks, 1);
  assert.equal(guardTerms({ reason: "영역 안 낱말 zqxw개에 겹치는 엔진 말이 없음(말 만들기 확인 필요)" }, ["zqxw"]).leaks, 1);
});

test("리터럴 모으기: 주석은 건너뛰고 틀 구멍을 나눈다", () => {
  const src = '// "주석 글 kim"\nconst a = "열린 영역 없음"; /* "x y" */ const b = `낱말 ${n}개 남음`;';
  assert.deepEqual(literalsOf(src), [["열린 영역 없음"], ["낱말 ", "개 남음"]]);
  assert.equal(isTemplate("열린 form-line 영역 없음"), true);
  assert.equal(isTemplate("center"), false, "공백 없는 낱말은 틀이 아니다");
});

test("틀 안의 틀: 구멍 글이 다른 틀과 같으면 건너뛰고, 문서 글이면 본다(redact-image-checks 의 `${why}`)", () => {
  const nested = "기록 — 사람 확인: 쪽 그림 줄 15811 이 표본 뽑기 상한을 넘어 poppler 표본을 뽑지 않음 — 손실 원본의 poppler 칸 밖 평균을 볼 수 없음(PDF.js 칸 밖 0)";
  assert.equal(isTemplate(nested), true);
  assert.equal(guardTerms({ reason: nested }, ["poppler", "표본을"]).leaks, 0);
  assert.equal(guardTerms({ reason: nested.replace("15811", "zqxw 문서") }, ["zqxw"]).leaks, 1);
});
