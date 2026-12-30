// 찾을 말 상한(D3 ⑤ — remnant-term-cap.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { capTerms } from "./remnant-term-cap.ts";

test("capTerms: 짧은 것은 글자 묶음 수로 잰다, 남는 자리를 줄 수 있다(검토 M1·M4)", () => {
  const all = [
    { folded: "\uD840\uDC00\uD840\uDC01", kind: "word" as const }, // 4 단위·2 묶음
    { folded: "abc", kind: "word" as const }, // 3 단위·3 묶음
    { folded: "zz", kind: "line" as const },
  ];
  const r = capTerms(all, 1);
  assert.deepEqual(r.terms.map((t) => t.folded), ["abc"]);
  assert.equal(r.dropped, 2);
  assert.deepEqual(capTerms(all, 2).terms.map((t) => t.folded), ["\uD840\uDC00\uD840\uDC01", "abc"]);
  assert.equal(capTerms(all, 0).terms.length, 0);
  assert.equal(capTerms(all).dropped, 0);
});
