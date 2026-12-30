import { test } from "node:test";
import assert from "node:assert/strict";
import { setOwn } from "./own-record.ts";

test("setOwn: \"__proto__\" 도 자기 키가 되고 프로토타입은 그대로", () => {
  const r: Record<string, number> = {};
  setOwn(r, "__proto__", 1);
  assert.equal(Object.hasOwn(r, "__proto__"), true);
  assert.equal(Object.getPrototypeOf(r), Object.prototype);
  assert.deepEqual(Object.keys(r), ["__proto__"]);
  assert.deepEqual(Object.entries({ ...r }), [["__proto__", 1]]); // 펼친 사본에도 자기 키로 남는다
  setOwn(r, "__proto__", 2);
  assert.equal(r["__proto__"], 2);
  delete r["__proto__"];
  assert.equal(Object.hasOwn(r, "__proto__"), false);
});

test("setOwn: 보통 키는 대입과 같다(열거·쓰기 가능)", () => {
  const r: Record<string, string> = { a: "x" };
  setOwn(r, "b", "y");
  setOwn(r, "a", "z");
  assert.deepEqual(r, { a: "z", b: "y" });
  r["b"] = "w";
  assert.equal(r["b"], "w");
});
