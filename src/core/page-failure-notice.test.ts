import { test } from "node:test";
import assert from "node:assert/strict";
import { createFailureNotice, pageFailedText } from "./page-failure-notice.ts";

test("pageFailedText: 1부터 센 쪽 번호", () => {
  assert.equal(pageFailedText(0), "1쪽을 표시하지 못했습니다.");
  assert.equal(pageFailedText(41), "42쪽을 표시하지 못했습니다.");
});

test("createFailureNotice: 같은 쪽은 한 번만, 다른 쪽은 따로 알린다", () => {
  const said: string[] = [];
  const notice = createFailureNotice((t) => said.push(t));
  notice(2);
  notice(2);
  notice(5);
  notice(2);
  assert.deepEqual(said, ["3쪽을 표시하지 못했습니다.", "6쪽을 표시하지 못했습니다."]);
  const other = createFailureNotice((t) => said.push(t)); // 새 문서는 처음부터
  other(2);
  assert.equal(said.length, 3);
});
