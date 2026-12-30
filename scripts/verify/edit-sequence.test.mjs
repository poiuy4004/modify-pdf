// 편집 열 만들기(verify-edits 의 재료) 시험: 씨앗이 같으면 같은 열, 다섯 편집 종류와 실행 취소·다시 실행이 모두 나옴, 끝까지 되돌리면 원본 그대로.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isPristine } from "../../src/core/doc-state.ts";
import { undo } from "../../src/core/history.ts";
import { mulberry32, runEditSequence } from "./edit-sequence.mjs";

const BASE = { id: "base", name: "base.pdf", byteLength: 1000, pageCount: 10 };
const INSERTABLES = [
  { id: "ins-a", name: "a.pdf", byteLength: 100, pageCount: 3 },
  { id: "ins-b", name: "b.pdf", byteLength: 100, pageCount: 2 },
];
const KINDS = ["move", "delete", "rotate", "insert", "blank", "undo", "redo"];

test("mulberry32: 같은 씨앗은 같은 값, 다른 씨앗은 다른 값, 값은 [0,1)", () => {
  const take = (seed) => {
    const r = mulberry32(seed);
    return Array.from({ length: 5 }, () => r());
  };
  assert.deepEqual(take(1), take(1));
  assert.notDeepEqual(take(1), take(2));
  for (const v of take(1).concat(take(99))) assert.ok(v >= 0 && v < 1, `범위 밖: ${v}`);
});

test("runEditSequence: 같은 씨앗 두 번 → 같은 log·order, 모든 종류가 나오고 끝까지 되돌리면 원본 그대로", () => {
  const run = () => runEditSequence({ seed: 7, base: BASE, insertables: INSERTABLES, steps: 30 });
  const a = run();
  const b = run();
  assert.deepEqual(a.log, b.log);
  assert.deepEqual(a.state.order, b.state.order);
  const ops = new Set(a.log.map((e) => e.op));
  for (const k of KINDS) assert.ok(ops.has(k), `${k} 가 열에 없음`);
  assert.ok(a.state.order.length >= 1);
  assert.equal(a.history.present, a.state);
  let h = a.history;
  while (h.past.length > 0) h = undo(h);
  assert.ok(isPristine(h.present));
});

test("runEditSequence: 빈 쪽 목록은 상태의 빈 쪽과 맞는다", () => {
  const { state, blanks } = runEditSequence({ seed: 3, base: BASE, insertables: INSERTABLES, steps: 30 });
  for (const id of state.order) {
    const page = state.pages[id];
    if (page.kind !== "blank") continue;
    const b = blanks.find((x) => x.id === id);
    assert.ok(b, `빈 쪽 ${id} 가 blanks 에 없음`);
    assert.equal(b.width, page.width);
    assert.equal(b.height, page.height);
  }
});

test("runEditSequence: 씨앗 1~50, 1쪽 바탕에서도 예외 없음", () => {
  for (let seed = 1; seed <= 50; seed++) {
    for (const base of [BASE, { ...BASE, pageCount: 1 }]) {
      const { state, log } = runEditSequence({ seed, base, insertables: INSERTABLES, steps: 30 });
      assert.ok(state.order.length >= 1, `씨앗 ${seed}: 쪽이 없음`);
      assert.ok(log.length >= 7, `씨앗 ${seed}: 열이 짧음`);
    }
  }
});

test("runEditSequence: 끼워 넣을 문서마다 한 번 이상 끼워 넣고, 마지막 상태에 그 쪽이 남는다(최종 검토 I3 — 양식·암호 문서의 끼워 넣기를 늘 본다)", () => {
  const many = [...INSERTABLES, { id: "ins-c", name: "c.pdf", byteLength: 100, pageCount: 6 }, { id: "ins-d", name: "d.pdf", byteLength: 100, pageCount: 1 }];
  for (let seed = 1; seed <= 30; seed++) {
    const { state, log } = runEditSequence({ seed, base: BASE, insertables: many, steps: 30 });
    const inserted = new Set(log.filter((e) => e.op === "insert").map((e) => e.args.source.split("~")[0]));
    const kept = new Set(Object.keys(state.sources).map((s) => s.split("~")[0]));
    for (const x of many) {
      assert.ok(inserted.has(x.id), `씨앗 ${seed}: ${x.id} 를 끼워 넣지 않음`);
      assert.ok(kept.has(x.id), `씨앗 ${seed}: ${x.id} 의 쪽이 마지막 상태에 없음`);
    }
  }
});
