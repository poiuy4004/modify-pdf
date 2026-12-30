// 5단계 B3 과제 3: 영역 여럿을 한 번에 더하기(D7·D21 — 찾아서·남은 곳에서). 쪽당 상한은 기존 영역과 합쳐 세고, 넘는 것은 capped 로 센다
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState, type DocState } from "./doc-state.ts";
import { addRedactionsBulk } from "./redact-add-bulk.ts";
import { REDACT_AREAS_PER_PAGE } from "./redact-limits.ts";
import { addRedaction, redactionsOn } from "./redactions.ts";

const S = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 2 });

function filled(n: number): DocState {
  let s = S;
  for (let i = 0; i < n; i++) s = addRedaction(s, "a:0", [i, 0, i + 2, 2])!.state;
  return s;
}

test("addRedactionsBulk: 기존 199개 쪽에 3개 → added 1·capped 2", () => {
  const s = filled(REDACT_AREAS_PER_PAGE - 1);
  const out = addRedactionsBulk(s, "a:0", [[0, 10, 5, 15], [0, 20, 5, 25], [0, 30, 5, 35]], "found");
  assert.deepEqual([out.added, out.capped], [1, 2]);
  const list = redactionsOn(out.state, "a:0");
  assert.equal(list.length, REDACT_AREAS_PER_PAGE);
  assert.deepEqual(list.at(-1), { id: REDACT_AREAS_PER_PAGE, rect: [0, 10, 5, 15], applied: false, origin: "found" });
});

test("addRedactionsBulk: 0.5pt 사각형은 버린다(셈에 들지 않음), 거꾸로 준 것은 정렬, id 는 이어서", () => {
  const s = addRedaction(S, "a:1", [0, 0, 5, 5])!.state;
  const out = addRedactionsBulk(s, "a:1", [[0, 0, 0.5, 0.5], [20, 20, 10, 10], [30, 30, 40, 40]], "remnant");
  assert.deepEqual([out.added, out.capped], [2, 0]);
  assert.deepEqual(redactionsOn(out.state, "a:1").map((r) => [r.id, r.rect, r.origin]), [
    [1, [0, 0, 5, 5], "drawn"], [2, [10, 10, 20, 20], "remnant"], [3, [30, 30, 40, 40], "remnant"],
  ]);
  assert.deepEqual(redactionsOn(out.state, "a:0"), []);
});

test("addRedactionsBulk: 더할 것이 없거나 없는 쪽이면 같은 상태", () => {
  assert.equal(addRedactionsBulk(S, "a:0", [], "found").state, S);
  assert.equal(addRedactionsBulk(S, "a:0", [[0, 0, 0.5, 0.5]], "found").state, S);
  const none = addRedactionsBulk(S, "없는 쪽", [[0, 0, 5, 5]], "found");
  assert.deepEqual([none.state, none.added, none.capped], [S, 0, 0]);
  const full = filled(REDACT_AREAS_PER_PAGE);
  const out = addRedactionsBulk(full, "a:0", [[0, 10, 5, 15]], "found");
  assert.deepEqual([out.state, out.added, out.capped], [full, 0, 1]);
});
