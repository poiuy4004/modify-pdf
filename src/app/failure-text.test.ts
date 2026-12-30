import { test } from "node:test";
import assert from "node:assert/strict";
import { failureText, rejectionText } from "./failure-text.ts";

test("거절 안내는 파일 이름·이유와 지금 문서가 그대로라는 것을 알린다", () => {
  assert.equal(rejectionText({ reason: "not-pdf", name: "a.txt" }), "a.txt 파일을 열지 못했습니다. PDF 파일이 아닙니다. 지금 문서는 그대로입니다.");
  assert.equal(rejectionText({ reason: "folder", name: "" }), `${failureText("folder")} 지금 문서는 그대로입니다.`);
});
