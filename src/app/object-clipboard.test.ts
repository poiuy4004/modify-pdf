import { test } from "node:test";
import assert from "node:assert/strict";
import { createObjectClipboard } from "./object-clipboard.ts";
import { image, rect } from "./test-support/object-fixtures.ts";

test("set·items·assets: 담은 개체와 그 그림 자산, 담을 때마다 붙여넣기 횟수는 0", () => {
  const cb = createObjectClipboard();
  assert.deepEqual(cb.items(), []);
  assert.equal(cb.assets().size, 0);
  cb.set([{ obj: rect(), userUnit: 1 }, { obj: image("img-3"), userUnit: 2 }]);
  assert.equal(cb.items().length, 2);
  assert.deepEqual([...cb.assets()], ["img-3"]);
  cb.pasteCount = 4;
  cb.set([{ obj: rect(), userUnit: 1 }]);
  assert.equal(cb.pasteCount, 0);
  assert.equal(cb.assets().size, 0);
});

test("token: 세션마다 다른 UUID(클립보드 형식 application/x-modifypdf-objects 의 값)", () => {
  const a = createObjectClipboard();
  const b = createObjectClipboard();
  assert.match(a.token, /^[0-9a-f-]{36}$/);
  assert.notEqual(a.token, b.token);
});

test("items 는 담을 때의 배열을 바꿔도 따라가지 않는다", () => {
  const cb = createObjectClipboard();
  const list = [{ obj: rect(), userUnit: 1 }];
  cb.set(list);
  list.push({ obj: rect(5), userUnit: 1 });
  assert.equal(cb.items().length, 1);
});
