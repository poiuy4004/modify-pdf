import { test } from "node:test";
import assert from "node:assert/strict";
import { droppedObjectsNotice } from "./dropped-objects.ts";

test("droppedObjectsNotice: 1 이상이면 정보 수준 안내, 없거나 0 이면 없음", () => {
  assert.deepEqual(droppedObjectsNotice(3), { id: "dropped-objects", level: "info", text: "이 문서에서 읽지 못한 부분 3개(링크·주석 등)는 저장할 때 빠집니다" });
  assert.equal(droppedObjectsNotice(1)?.text, "이 문서에서 읽지 못한 부분 1개(링크·주석 등)는 저장할 때 빠집니다");
  assert.equal(droppedObjectsNotice(1234)?.text, "이 문서에서 읽지 못한 부분 1,234개(링크·주석 등)는 저장할 때 빠집니다");
  assert.equal(droppedObjectsNotice(0), null);
  assert.equal(droppedObjectsNotice(undefined), null);
});
