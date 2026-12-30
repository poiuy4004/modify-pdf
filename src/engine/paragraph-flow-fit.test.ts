// 문단 흐름의 글자 보존과 폭 지키기(5단계 D 과제 16 고침 1 — 조정자 판정 F1·F2): 글꼴이 찍는 폭 0 분류 글자(무른 하이픈 U+00AD)를 줄 끝에서 버리지 않고,
// 매달기 규칙(줄 머리 금지 문자 둘)을 넘어 문단 폭 밖으로 나가는 줄이 생기면 too-long 으로 거절한다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { flowParagraph } from "./paragraph-flow.ts";
import { shapeOf } from "./paragraph-shape.ts";
import { lineDoc, modelOf, simpleFont, toUnicodeCMap, widthsOf } from "./test-support/line-docs.ts";

const SHY = "\u00AD";
// govinfo 표본처럼 코드 58 이 ToUnicode 로 U+00AD 이고 폭이 있는(찍히는) 글꼴
const W = widthsOf({ A: 600, B: 600, " ": 600, ":": 300, ".": 600 }, 32, 126);
const TO_UNICODE = toUnicodeCMap({ 32: " ", 46: ".", 58: SHY, 65: "A", 66: "B" }, 1);
const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (BBB AA:) Tj T* (BBB.) Tj ET"; // 본문 폭 42pt = A 일곱 자
const shaped = async () => {
  const m = await modelOf(await lineDoc([PARA], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true, toUnicode: TO_UNICODE }) })));
  const s = shapeOf(m, [0, 1, 2]);
  assert.ok(s.ok, JSON.stringify(s));
  return { m, shape: s.shape };
};
const joined = (r: ReturnType<typeof flowParagraph>) => (r.ok ? r.lines.map((l) => l.text) : r);

test("F1: 줄 나눔 자리의 무른 하이픈(찍히는 글자)은 그 줄 끝에 남는다 — 줄 글을 이으면 입력과 같다", async () => {
  const { m, shape } = await shaped();
  assert.deepEqual(joined(flowParagraph(m, shape, `AAA BBB BBB AA${SHY} BBB`)), ["AAA BBB", `BBB AA${SHY}`, "BBB"]);
});

test("F1: 글 끝·낱말 가운데의 무른 하이픈도 남고, 폭에 들어간다", async () => {
  const { m, shape } = await shaped();
  const end = flowParagraph(m, shape, `AAA BBB AA${SHY}`);
  assert.deepEqual(joined(end), ["AAA BBB", `AA${SHY}`]);
  assert.ok(end.ok && end.lines[1]!.width === 15, "무른 하이픈 폭 3pt 가 줄 폭에 든다");
  assert.deepEqual(joined(flowParagraph(m, shape, `AA${SHY}A BB`)), [`AA${SHY}A BB`]);
});

test("F2: 문단 폭보다 넓은 글자 하나는 줄에 넣을 수 없다 — too-long 으로 거절(폭 밖으로 넘치지 않는다)", async () => {
  const { m, shape } = await shaped();
  assert.equal(flowParagraph(m, { ...shape, right: shape.left + 7 }, "A A").ok, true); // 본문 폭 7pt — A(6pt) 하나씩 든다
  assert.deepEqual(flowParagraph(m, { ...shape, right: shape.left + 4 }, "A A"), { ok: false, reason: "too-long" }); // 4pt — A 하나도 들지 않는다
});

test("F2: 줄 머리 금지 문자만 이어진 글은 나눌 자리가 없어 폭을 넘는다 — too-long. 둘까지 매다는 것은 받는다", async () => {
  const { m, shape } = await shaped();
  assert.deepEqual(flowParagraph(m, shape, ". . . . . . . . . ."), { ok: false, reason: "too-long" });
  assert.deepEqual(joined(flowParagraph(m, shape, "AAA BBB.. BBB")), ["AAA BBB..", "BBB"]);
});
