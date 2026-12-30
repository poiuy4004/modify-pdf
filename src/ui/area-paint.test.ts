import { test } from "node:test";
import assert from "node:assert/strict";
import type { PageId } from "../core/doc-state.ts";
import type { ObjectId, PageObject } from "../core/objects.ts";
import { paintArea } from "./area-paint.ts";

const MARK: PageObject = { kind: "mark", style: "highlight", quads: [[0, 0, 10, 0, 0, 10, 10, 10]], color: [1, 1, 0] } as unknown as PageObject;

function fakeObjects(result: ObjectId | null) {
  const calls: string[] = [];
  return {
    calls,
    add: (page: PageId, _obj: PageObject) => (calls.push(`add:${page}`), result),
    select: (page: PageId | null, ids: readonly ObjectId[]) => void calls.push(`select:${page}:${ids.length}`),
    blockReason: () => null,
  };
}

test("영역으로 칠하기: 넣은 뒤 새 표시를 고르지 않는다(선택을 비워 도구 칸·[칠하기]가 그대로 — 잇달아 칠하기, 최종 검토 B.I1)", () => {
  const objects = fakeObjects("o1");
  const said: string[] = [];
  assert.equal(paintArea({ objects, report: (t) => said.push(t) }, "p", MARK), true);
  assert.deepEqual(objects.calls, ["add:p", "select:null:0"]);
  assert.deepEqual(said, []);
});

test("영역으로 칠하기: 넣지 못하면 까닭을 알리고 선택은 건드리지 않는다", () => {
  const objects = fakeObjects(null);
  const said: string[] = [];
  assert.equal(paintArea({ objects, report: (t) => said.push(t) }, "p", MARK), false);
  assert.deepEqual(objects.calls, ["add:p"]);
  assert.equal(said.length, 1);
});
