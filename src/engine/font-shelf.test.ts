import { test } from "node:test";
import assert from "node:assert/strict";
import { isEngineError } from "./errors.ts";
import { FontShelf } from "./font-shelf.ts";
import { fontPayload } from "./test-support/fonts.ts";

test("같은 열쇠에 길이는 같고 내용이 다른 바이트가 오면 캐시를 쓰지 않고 다시 푼다(sameBytes 의 내용 비교 — 최종 검토 A2.M5)", async () => {
  const good = fontPayload("sans-400")["sans-400"]!;
  const first = await FontShelf.create({ "sans-400": good });
  assert.equal(first.has("sans-400"), true);
  const broken = good.slice();
  broken.fill(0, 0, 64); // 머리(sfnt 판·표 목록)를 지운다 — 길이는 그대로
  await assert.rejects(FontShelf.create({ "sans-400": broken }), (e: unknown) => isEngineError(e) && e.code === "font-unavailable");
  // 같은 내용의 다른 배열은 캐시를 쓴다(대조)
  const again = await FontShelf.create({ "sans-400": good.slice() });
  assert.equal(again.font("sans-400"), first.font("sans-400"));
});

test("앞 요청이 NBSP·합자를 찍은 워커에서도 공백 문서의 저장 바이트가 처음과 같다(GSUB 만 내는 글리프 — 최종 검토 A2.M4)", async () => {
  const { blankPage, textObj, writeText } = await import("./test-support/text-docs.ts");
  const fonts = fontPayload("sans-400");
  const page = await blankPage();
  const first = await writeText(page, [textObj("가 나 office")], fonts);
  await writeText(page, [textObj("가 나 ﬃ —— 가　나")], fonts);
  const again = await writeText(page, [textObj("가 나 office")], fonts);
  assert.deepEqual(again.bytes, first.bytes);
});
