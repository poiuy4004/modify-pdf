import { test } from "node:test";
import assert from "node:assert/strict";
import { createObjectIds } from "./object-ids.ts";

test("개체 번호 obj-1, obj-2…, 자산 번호 img-1… 따로 센다(다시 쓰지 않는다)", () => {
  const ids = createObjectIds();
  assert.deepEqual([ids.object(), ids.object(), ids.asset(), ids.object(), ids.asset()], ["obj-1", "obj-2", "img-1", "obj-3", "img-2"]);
  const other = createObjectIds();
  assert.equal(other.object(), "obj-1", "카운터는 만든 것마다");
});
