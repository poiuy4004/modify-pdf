// 5단계 C 과제 10 — D23·D29·D31: B1(가리기)·B3(찾은 것 지우기)와 채우기의 맞물림.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { saveFilled, planAndSaveCounts, fontToUnicodeText, streamsContaining, utf16Needle, duplicatedFirstLeaf } from "./test-support/form-session.ts";
import { redactableFormDoc } from "./test-support/form-session-state.ts";
import { FIELD, formDoc, manyFieldsDoc } from "./test-support/form-docs.ts";

/** plantText 가 쪽 내용에 심은 글꼴(가리기는 쪽 글꼴의 ToUnicode 를 고치지 않는다 — B1 의 알려진 흔적, 이 시험의 대상 밖) */
const PLANTED_FONT = "TestCID";

test("가리기 영역이 채운 위젯을 덮으면 위젯과 /V 가 빠지고 값이 파일 어디에도 없다, 채운 셈에도 들지 않는다(개정 2 N4)", async () => {
  const values = { [FIELD.helv]: { kind: "text", text: "KIM-7731" } } as const;
  const out = await saveFilled(await formDoc({}), values, { redactWidget: FIELD.helv });
  // 과제 17 고침 I2: /V 는 UTF-16BE, 모양 글은 글리프 코드(16진)라 latin1 바늘은 공허하다 — 같은 바늘이 가리지 않은 저장에서는 찾아져야 한다(양성 대조)
  const bare = await saveFilled(await formDoc({}), values);
  assert.equal(await appearsAnywhere(bare.bytes, utf16Needle("KIM-7731")), true);
  assert.ok(await streamsContaining(bare.bytes, "KIM-7731") > 0);
  assert.equal(await appearsAnywhere(out.bytes, utf16Needle("KIM-7731")), false);
  assert.equal(await streamsContaining(out.bytes, "KIM-7731"), 0);
  assert.equal((out.detail.forms?.filled ?? 0) + (out.detail.forms?.substitute ?? 0), 0);
  assert.equal(out.detail.forms?.scrubbed ?? 0, 0); // B1 갈래는 scrubbed 가 아니다
});

test("개정 2 N1: 지우기 효력만 있고 적용 영역이 결과 상태에 없는 저장 — 지워진 값의 글자가 어느 ToUnicode 에도 없다", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.korean]: { kind: "text", text: "홍길동" } }, { scrubAreaGone: "홍길동" });
  assert.equal(out.detail.forms?.scrubbed, 1);
  const cmap = await fontToUnicodeText(out.bytes);
  for (const ch of "홍길동") assert.equal(cmap.includes(ch), false, ch);
});

test("개정 2 N1: 글꼴을 넣은 뒤 던진 칸 — 그 글꼴이 결과에 없다", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.single]: { kind: "text", text: "홍길동" }, [FIELD.multi]: { kind: "text", text: "서울" } }, { failField: FIELD.single });
  assert.equal(out.detail.forms?.skipped, 1);
  const cmap = await fontToUnicodeText(out.bytes);
  for (const ch of "홍길동") assert.equal(cmap.includes(ch), false, ch);
  assert.ok(cmap.includes("서"));
});

test("넘김 1: 쓰기 단계에서 던진 칸이 이미 등록한 /AP 스트림(값 글자)은 결과에 남지 않는다 — 같은 표준 글꼴을 다른 칸이 써서 글꼴 빼기가 없어도", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.helv]: { kind: "text", text: "QZX-1" }, [FIELD.auto]: { kind: "text", text: "ok" } }, { failField: FIELD.helv });
  assert.equal(out.detail.forms?.skipped, 1);
  assert.equal(out.detail.forms?.filled, 1);
  assert.equal(await streamsContaining(out.bytes, "QZX-1"), 0); // 글·16진 두 꼴 모두
  assert.ok(await streamsContaining(out.bytes, "ok") > 0); // 양성 대조: 채운 칸의 모양 글은 같은 찾기로 보인다
});

test("개정 2 N2: 목록 칸에서 /Opt 항목만 지워져 /V 가 남아도 — 지운 라벨의 글자가 글꼴에 없고, scrubbed 로 세지 않는다", async () => {
  const r = await planAndSaveCounts(await formDoc({ plantText: "기타" }), { [FIELD.listKo]: { kind: "choice", values: ["A"] } }, "기타");
  const cmap = await fontToUnicodeText(r.bytes, [PLANTED_FONT]);
  for (const ch of "기타") assert.equal(cmap.includes(ch), false, ch);
  assert.equal(r.forms?.scrubbed ?? 0, 0); // /V (A) 가 남았다 — 셈은 /V 가 없을 때만
  assert.equal(r.forms?.substitute, 1); // 양성 대조: 칸은 대체 글꼴로 채워졌고 채운 셈에 남는다
});

test("D29: 가린 한글 값의 글자가 결과 파일의 어느 글꼴 ToUnicode(풀어서 봄)에도 없다 — 다른 한글 칸이 남아 있어도", async () => {
  const out = await saveFilled(await formDoc({}), {
    [FIELD.single]: { kind: "text", text: "홍길동" },  // 가린다
    [FIELD.multi]: { kind: "text", text: "서울" },      // 남는다 — 이 칸의 부분 글꼴에 '홍'이 섞이면 안 된다
  }, { redactWidget: FIELD.single });
  const cmap = await fontToUnicodeText(out.bytes); // 모든 /ToUnicode 스트림을 풀어 이은 글(유니코드 값 → 글자)
  for (const ch of "홍길동") assert.equal(cmap.includes(ch), false, ch);
  assert.ok(cmap.includes("서"));
});

test("B3: 다른 곳에서 가린 말이 채운 값에 있으면 남은 곳 찾기가 필드 출처로 세고, 찾아 지우기가 지운다 — 계획 셈 = 저장 셈(D15), 요약 셈(D31)", async () => {
  const r = await planAndSaveCounts(await formDoc({ plantText: "홍길동" }), { [FIELD.single]: { kind: "text", text: "홍길동" } }, "홍길동");
  assert.ok(r.planField > 0);
  assert.equal(r.planField, r.savedField);
  assert.equal(await appearsAnywhere(r.bytes, utf16Needle("홍길동")), false); // 과제 17 고침 I2: /V 의 UTF-16BE 글(양성 대조는 아래 시험)
  assert.equal(r.forms?.scrubbed, 1);
  assert.equal(r.forms?.substitute, 0); // 지워진 칸은 채운 셈에서 뺀다
  assert.equal(r.forms?.scripted, 0); // 고침 M3: 스크립트 칸(total)이 있는 문서여도 남은 채운 칸이 없으면 스크립트 줄은 0(D22)
  for (const ch of "홍길동") assert.equal((await fontToUnicodeText(r.bytes, [PLANTED_FONT])).includes(ch), false, ch); // DA 되돌림 → 글꼴 빼기
});

// 고침 M4 둘째: 과제 10 의 엔진에는 /AcroForm 을 카탈로그에서 빼는 길이 없다(가리기는 /Fields 에서만 뺀다 — 이 시험이 hasAcroForm 참으로 확인).
// (과제 11 이후: /AcroForm 을 빼는 길은 굳히기뿐이고 그때는 굳힌 위젯이 있어 쓸기가 돈다 — 떨어짐을 따로 보는 가지는 지웠다.) 이 시험은 칸을 모두 가린 저장을 고정한다
test("고침 M4: 문서의 칸을 모두 가린 저장 — 채우기 글꼴의 ToUnicode 와 값 글이 결과에 없다", async () => {
  const out = await saveFilled(await manyFieldsDoc(1, 1), { f0: { kind: "text", text: "홍길동" } }, { redactWidget: "f0" });
  assert.equal(await out.hasAcroForm(), true); // 지금은 빈 /AcroForm 이 남는다(위 설명)
  const cmap = await fontToUnicodeText(out.bytes);
  for (const ch of "홍길동") assert.equal(cmap.includes(ch), false, ch);
  assert.equal(await appearsAnywhere(out.bytes, utf16Needle("홍길동")), false); // /V 의 UTF-16BE 글
});

test("과제 17 고침 I2: 양성 대조 — 가리지 않고 채운 한글 값은 UTF-16BE 바늘로 바이트에서 찾아진다", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.single]: { kind: "text", text: "홍길동" } });
  assert.equal(await appearsAnywhere(out.bytes, utf16Needle("홍길동")), true);
});

test("과제 17 고침 I1(D8): 같은 잎이 두 자리에 있고 첫 자리의 위젯을 가려도 — 채우기가 가리기 앞이라 두 번째 자리에 채운 값이 남는다", async () => {
  const doc = await duplicatedFirstLeaf(await redactableFormDoc(await formDoc({})));
  const out = await saveFilled(doc, { [FIELD.helv]: { kind: "text", text: "KIM-7731" } }, { redactWidget: FIELD.helv });
  assert.equal(out.detail.forms?.filled, 1);
  assert.equal(await appearsAnywhere(out.bytes, utf16Needle("KIM-7731")), true);
  assert.ok(await streamsContaining(out.bytes, "KIM-7731") > 0);
});
