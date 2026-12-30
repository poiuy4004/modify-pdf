import { test } from "node:test";
import assert from "node:assert/strict";
import { createDocState, hasObjects, isPristine, objectsOn } from "./doc-state.ts";
import type { DocState, PageId } from "./doc-state.ts";
import {
  addObject,
  addObjects,
  checkObjectInvariants,
  pageOfObject,
  removeObjects,
  reorderObjects,
  updateObjects,
} from "./object-ops.ts";
import type { OrderMove } from "./object-ops.ts";
import type { PageObject, ShapeObject } from "./objects.ts";
import { fastest } from "./test-support/timing.ts";
import { deletePages, insertBlank, insertSource, movePages, rotatePages, subsetState } from "./page-ops.ts";

const S3 = createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 3 });
const S3_JSON = JSON.stringify(S3);

function rect(cx: number): ShapeObject {
  return { kind: "shape", shape: "rect", frame: { cx, cy: 50, w: 20, h: 10, angle: 0 }, opacity: 1, stroke: "#000000", strokeWidth: 1.5, fill: null };
}

/** a:0 에 a·b·c·d 네 개를 차례로 */
function withFour(): DocState {
  let s: DocState = S3;
  for (const [i, id] of ["a", "b", "c", "d"].entries()) s = addObject(s, "a:0", id, rect(i));
  return s;
}

// ── objectsOn·hasObjects·isPristine ─────────────────────

test("objectsOn: 개체가 없는 쪽·없는 쪽은 빈 배열(공유 상수)", () => {
  assert.deepEqual(objectsOn(S3, "a:0"), []);
  assert.equal(objectsOn(S3, "a:0"), objectsOn(S3, "zz"));
  assert.equal(hasObjects(S3), false);
});

test("isPristine: 처음 상태는 참, 개체 하나 넣으면 거짓, 넣고 지우면 참(layers 키가 지워졌으므로)", () => {
  assert.equal(isPristine(createDocState({ id: "a", name: "a.pdf", byteLength: 10, pageCount: 3 })), true);
  const added = addObject(S3, "a:1", "x", rect(0));
  assert.equal(isPristine(added), false);
  assert.equal(hasObjects(added), true);
  const removed = removeObjects(added, ["x"]);
  assert.equal(Object.hasOwn(removed.layers, "a:1"), false);
  assert.equal(isPristine(removed), true);
  assert.equal(hasObjects(removed), false);
  assert.equal(JSON.stringify(S3), S3_JSON);
});

test("isPristine: objects 만 남은(어긋난) 상태·layers 만 남은 상태도 거짓", () => {
  assert.equal(isPristine({ ...S3, objects: { x: rect(0) } }), false);
  assert.equal(isPristine({ ...S3, layers: { "a:0": [] } }), false);
});

// ── addObject·addObjects ────────────────────────────────

test("addObject 두 번 → layers[p] 가 [a, b], 맨 위에 쌓인다", () => {
  const s = addObject(addObject(S3, "a:0", "a", rect(1)), "a:0", "b", rect(2));
  assert.deepEqual(s.layers["a:0"], ["a", "b"]);
  assert.deepEqual(objectsOn(s, "a:0"), ["a", "b"]);
  assert.deepEqual(s.objects["b"], rect(2));
  assert.equal(s.pages, S3.pages);
  assert.equal(s.order, S3.order);
  assert.equal(checkObjectInvariants(s), null);
  assert.equal(JSON.stringify(S3), S3_JSON);
});

test("addObject: 없는 쪽·이미 있는 번호는 같은 상태", () => {
  const s = addObject(S3, "a:0", "a", rect(1));
  assert.equal(addObject(s, "zz", "b", rect(2)), s);
  assert.equal(addObject(s, "a:1", "a", rect(2)), s);
  // pages 에만 있고 order 에 없는 쪽(어긋난 상태)도 없는 쪽으로 본다
  const stray: DocState = { ...S3, pages: { ...S3.pages, zz: { kind: "blank", id: "zz", width: 1, height: 1, rotation: 0 } } };
  assert.equal(addObject(stray, "zz", "b", rect(2)), stray);
});

test("addObjects: 여럿을 차례로 맨 위에, 빈 목록·겹치는 번호는 같은 상태", () => {
  const s = addObject(S3, "a:2", "a", rect(1));
  const next = addObjects(s, "a:2", [
    { id: "b", obj: rect(2) },
    { id: "c", obj: rect(3) },
  ]);
  assert.deepEqual(next.layers["a:2"], ["a", "b", "c"]);
  assert.equal(checkObjectInvariants(next), null);
  assert.equal(addObjects(s, "a:2", []), s);
  assert.equal(addObjects(s, "a:2", [{ id: "a", obj: rect(2) }]), s);
  assert.equal(addObjects(s, "a:2", [{ id: "x", obj: rect(2) }, { id: "x", obj: rect(3) }]), s);
  assert.equal(addObjects(s, "zz", [{ id: "x", obj: rect(2) }]), s);
});

// ── updateObjects ───────────────────────────────────────

test("updateObjects: 바꾸고, 없는 번호는 무시, 바뀐 게 없으면 같은 상태", () => {
  const s = withFour();
  const changed = updateObjects(s, { b: rect(99), zz: rect(1) });
  assert.deepEqual(changed.objects["b"], rect(99));
  assert.equal(changed.objects["zz"], undefined);
  assert.equal(changed.layers, s.layers);
  assert.equal(checkObjectInvariants(changed), null);
  assert.equal(updateObjects(s, {}), s);
  assert.equal(updateObjects(s, { zz: rect(1) }), s);
  const same = s.objects["c"]!;
  assert.equal(updateObjects(s, { c: same }), s);
});

// ── removeObjects ───────────────────────────────────────

test("removeObjects([a, b]) → layers 에 p 키 없음", () => {
  const s = addObject(addObject(S3, "a:0", "a", rect(1)), "a:0", "b", rect(2));
  const next = removeObjects(s, ["a", "b"]);
  assert.equal(Object.hasOwn(next.layers, "a:0"), false);
  assert.deepEqual(next.objects, {});
  assert.equal(checkObjectInvariants(next), null);
});

test("removeObjects: 일부만 지우면 나머지 순서 그대로, 없는 번호·빈 목록은 같은 상태", () => {
  const s = withFour();
  const next = removeObjects(s, ["c", "a", "zz"]);
  assert.deepEqual(next.layers["a:0"], ["b", "d"]);
  assert.deepEqual(Object.keys(next.objects).sort(), ["b", "d"]);
  assert.equal(removeObjects(s, []), s);
  assert.equal(removeObjects(s, ["zz"]), s);
});

test("removeObjects: 여러 쪽에 걸친 개체를 한 번에", () => {
  const s = addObject(addObject(S3, "a:0", "x", rect(1)), "a:2", "y", rect(2));
  const next = removeObjects(s, ["x", "y"]);
  assert.deepEqual(next.layers, {});
  assert.deepEqual(next.objects, {});
});

// ── 구조 공유(내용 판이 개체 객체의 동일성에 기댄다 — 계획 설계 결정 15) ──

/** a:0 에 a·b·c·d, a:1 에 e, a:2 에 f */
function withSix(): DocState {
  return addObject(addObject(withFour(), "a:1", "e", rect(5)), "a:2", "f", rect(6));
}

/** next 에 남은 개체 가운데 changed 가 아닌 것은 s 와 같은 객체, 건드리지 않은 쪽의 목록 배열도 같은 배열 */
function assertShared(s: DocState, next: DocState, changed: readonly string[], touchedPages: readonly string[]): void {
  for (const id of Object.keys(next.objects)) {
    if (!changed.includes(id)) assert.equal(next.objects[id], s.objects[id], `개체 ${id} 는 같은 객체여야 한다`);
  }
  for (const page of Object.keys(next.layers)) {
    if (!touchedPages.includes(page)) assert.equal(next.layers[page], s.layers[page], `쪽 ${page} 의 목록은 같은 배열이어야 한다`);
  }
}

test("구조 공유: 일부 지우기·바꾸기·순서 바꾸기·넣기 뒤 건드리지 않은 개체·쪽 목록은 같은 참조", () => {
  const s = withSix();
  const removed = removeObjects(s, ["b", "e"]);
  assert.deepEqual(Object.keys(removed.objects).sort(), ["a", "c", "d", "f"]);
  assertShared(s, removed, [], ["a:0", "a:1"]);
  assert.equal(removed.layers["a:2"], s.layers["a:2"]);

  const updated = updateObjects(s, { c: rect(77) });
  assert.notEqual(updated.objects["c"], s.objects["c"]);
  assertShared(s, updated, ["c"], []);
  assert.equal(updated.layers, s.layers);

  const reordered = reorderObjects(s, "a:0", ["a"], "front");
  assert.equal(reordered.objects, s.objects);
  assertShared(s, reordered, [], ["a:0"]);

  const added = addObject(s, "a:1", "g", rect(8));
  assertShared(s, added, ["g"], ["a:1"]);
});

// ── 특수 번호(프로토타입 키) ─────────────────────────────

const PROTO_KEYS = ["__proto__", "constructor", "prototype", "toString", "hasOwnProperty"] as const;

test("특수 개체 번호(__proto__ 등)도 넣고·바꾸고·순서 바꾸고·지울 수 있고 불변식을 지킨다", () => {
  for (const id of PROTO_KEYS) {
    const s = addObject(withFour(), "a:0", id, rect(9));
    assert.notEqual(s, withFour(), id);
    assert.equal(Object.hasOwn(s.objects, id), true, id);
    assert.equal(Object.getPrototypeOf(s.objects), Object.prototype, id);
    assert.equal(Object.getPrototypeOf(s.layers), Object.prototype, id);
    assert.deepEqual(s.layers["a:0"], ["a", "b", "c", "d", id]);
    assert.equal(checkObjectInvariants(s), null, id);
    assert.equal(pageOfObject(s, id), "a:0");
    // 이미 있는 번호로 다시 넣으면 같은 상태
    assert.equal(addObject(s, "a:1", id, rect(1)), s, id);
    const changed = updateObjects(s, { [id]: rect(10) } as Record<string, ShapeObject>);
    assert.deepEqual(changed.objects[id], rect(10));
    assert.equal(Object.getPrototypeOf(changed.objects), Object.prototype, id);
    assert.equal(checkObjectInvariants(changed), null, id);
    assert.deepEqual(reorderObjects(s, "a:0", [id], "back").layers["a:0"], [id, "a", "b", "c", "d"]);
    const removed = removeObjects(s, [id]);
    assert.equal(Object.hasOwn(removed.objects, id), false, id);
    assert.deepEqual(removed.layers["a:0"], ["a", "b", "c", "d"]);
    assert.equal(checkObjectInvariants(removed), null, id);
  }
});

test("없는 특수 번호는 없는 번호로 본다(상속 키를 자기 키로 보지 않는다)", () => {
  const s = withFour();
  for (const id of PROTO_KEYS) {
    assert.equal(removeObjects(s, [id]), s, id);
    assert.equal(updateObjects(s, { [id]: rect(1) } as Record<string, ShapeObject>), s, id);
    assert.equal(reorderObjects(s, "a:0", [id], "front"), s, id);
    assert.equal(pageOfObject(s, id), null, id);
    // 없는 쪽(특수 이름)에 넣기·순서 바꾸기는 같은 상태
    assert.equal(addObject(s, id, "x", rect(1)), s, id);
    assert.equal(reorderObjects(s, id, ["a"], "front"), s, id);
    assert.deepEqual(objectsOn(s, id), []);
  }
});

test("특수 쪽 번호(__proto__ 등)의 빈 쪽에도 개체를 넣고, 다른 쪽 지우기·추리기 뒤에도 남는다", () => {
  for (const page of PROTO_KEYS) {
    const withPage = insertBlank(S3, "a:0", { width: 100, height: 100 }, page);
    const s = addObject(addObject(withPage, page, "x", rect(1)), "a:2", "y", rect(2));
    assert.equal(Object.hasOwn(s.layers, page), true, page);
    assert.deepEqual(objectsOn(s, page), ["x"]);
    assert.equal(checkObjectInvariants(s), null, page);
    const deleted = deletePages(s, ["a:2"]);
    assert.deepEqual(deleted.layers, { [page]: ["x"] });
    assert.equal(Object.getPrototypeOf(deleted.layers), Object.prototype, page);
    assert.equal(Object.hasOwn(deleted.pages, page), true, page);
    assert.equal(checkObjectInvariants(deleted), null, page);
    const sub = subsetState(s, [page]);
    assert.deepEqual(Object.keys(sub.layers), [page]);
    assert.deepEqual(Object.keys(sub.objects), ["x"]);
    assert.equal(Object.hasOwn(sub.pages, page), true, page);
    assert.equal(checkObjectInvariants(sub), null, page);
    const gone = removeObjects(s, ["x"]);
    assert.equal(Object.hasOwn(gone.layers, page), false, page);
    assert.equal(checkObjectInvariants(gone), null, page);
  }
});

// ── reorderObjects ──────────────────────────────────────

test("reorderObjects: [a,b,c,d] 에서 [b,c] forward → [a,d,b,c]", () => {
  const s = withFour();
  const next = reorderObjects(s, "a:0", ["b", "c"], "forward");
  assert.deepEqual(next.layers["a:0"], ["a", "d", "b", "c"]);
  assert.equal(next.objects, s.objects);
});

test("reorderObjects: [b,d] back → [b,d,a,c]", () => {
  assert.deepEqual(reorderObjects(withFour(), "a:0", ["d", "b"], "back").layers["a:0"], ["b", "d", "a", "c"]);
});

test("reorderObjects: [d] forward → 같은 상태(===)", () => {
  const s = withFour();
  assert.equal(reorderObjects(s, "a:0", ["d"], "forward"), s);
});

test("reorderObjects: backward·front 와 그대로인 경우", () => {
  const s = withFour();
  assert.deepEqual(reorderObjects(s, "a:0", ["b", "c"], "backward").layers["a:0"], ["b", "c", "a", "d"]);
  assert.deepEqual(reorderObjects(s, "a:0", ["a", "c"], "backward").layers["a:0"], ["a", "c", "b", "d"]);
  assert.deepEqual(reorderObjects(s, "a:0", ["a", "c"], "front").layers["a:0"], ["b", "d", "a", "c"]);
  assert.deepEqual(reorderObjects(s, "a:0", ["a", "c"], "forward").layers["a:0"], ["b", "a", "d", "c"]);
  assert.equal(reorderObjects(s, "a:0", ["a"], "backward"), s);
  assert.equal(reorderObjects(s, "a:0", ["a", "b"], "back"), s);
  assert.equal(reorderObjects(s, "a:0", ["c", "d"], "front"), s);
  assert.equal(reorderObjects(s, "a:0", ["c", "d"], "forward"), s);
  assert.equal(reorderObjects(s, "a:0", [], "front"), s);
  assert.equal(reorderObjects(s, "a:0", ["zz"], "front"), s);
  assert.equal(reorderObjects(s, "a:1", ["a"], "front"), s); // 다른 쪽의 번호
  assert.equal(reorderObjects(s, "zz", ["a"], "front"), s);
});

// ── pageOfObject ────────────────────────────────────────

test("pageOfObject: 개체가 있는 쪽, 없으면 null", () => {
  const s = addObject(withFour(), "a:2", "e", rect(5));
  assert.equal(pageOfObject(s, "c"), "a:0");
  assert.equal(pageOfObject(s, "e"), "a:2");
  assert.equal(pageOfObject(s, "zz"), null);
});

// ── checkObjectInvariants ───────────────────────────────

test("checkObjectInvariants: 어긴 상태마다 설명을 돌려준다", () => {
  const s = withFour();
  assert.equal(checkObjectInvariants(s), null);
  assert.equal(checkObjectInvariants(S3), null);
  const cases: DocState[] = [
    { ...s, layers: { ...s.layers, "a:1": ["zz"] } }, // objects 에 없는 번호
    { ...s, layers: { ...s.layers, "a:1": ["a"] } }, // 두 쪽에 걸친 개체
    { ...s, layers: { "a:0": ["a", "a", "b", "c", "d"] } }, // 한 쪽 안의 중복
    { ...s, objects: { ...s.objects, e: rect(9) } }, // 어느 쪽에도 없는 개체
    { ...s, layers: { ...s.layers, zz: [] } }, // 순서에 없는 쪽 + 빈 목록
    { ...s, layers: { ...s.layers, "a:1": [] } }, // 빈 목록
    { ...s, layers: { zz: s.layers["a:0"]! } }, // 순서에 없는 쪽
  ];
  for (const [i, bad] of cases.entries()) {
    const why = checkObjectInvariants(bad);
    assert.equal(typeof why, "string", `case ${i}`);
    assert.ok((why ?? "").length > 0);
  }
});

// ── 무작위 연산 열에서 불변식(계획 설계 결정 1) ─────────

/** 씨앗이 같으면 같은 수열(mulberry32) */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("무작위 연산 열 400번 × 씨앗 20개: 매 단계 불변식 지킴, 입력 상태는 바뀌지 않는다", () => {
  const MOVES: readonly OrderMove[] = ["forward", "backward", "front", "back"];
  for (let seed = 1; seed <= 20; seed++) {
    const rand = prng(seed);
    const pick = <T>(xs: readonly T[]): T | undefined => xs[Math.floor(rand() * xs.length)];
    const somePages = (s: DocState): PageId[] => s.order.filter(() => rand() < 0.4);
    const allIds = (s: DocState): string[] => Object.keys(s.objects);
    let s: DocState = createDocState({ id: "a", name: "a.pdf", byteLength: 1, pageCount: 4 });
    let nextObj = 0;
    let nextPage = 0;
    let inserted = 0;
    for (let step = 0; step < 400; step++) {
      const before = s;
      const snapshot = JSON.stringify(before);
      let updatedIds: readonly string[] = [];
      const r = rand();
      if (r < 0.25) {
        const page = pick(s.order) ?? "zz";
        s = addObject(s, rand() < 0.1 ? "zz" : page, rand() < 0.1 ? (pick(allIds(s)) ?? "o-x") : `o-${nextObj++}`, rect(step));
      } else if (r < 0.32) {
        const page = pick(s.order) ?? "zz";
        const n = Math.floor(rand() * 3);
        const items = Array.from({ length: n }, () => ({ id: `o-${nextObj++}`, obj: rect(step) as PageObject }));
        s = addObjects(s, page, items);
      } else if (r < 0.45) {
        s = removeObjects(s, allIds(s).filter(() => rand() < 0.3));
      } else if (r < 0.55) {
        const changes: Record<string, PageObject> = {};
        for (const id of allIds(s)) if (rand() < 0.3) changes[id] = rect(step);
        if (rand() < 0.2) changes["no-such"] = rect(step);
        updatedIds = Object.keys(changes);
        s = updateObjects(s, changes);
      } else if (r < 0.68) {
        const page = pick(Object.keys(s.layers)) ?? pick(s.order) ?? "zz";
        const ids = (s.layers[page] ?? []).filter(() => rand() < 0.5);
        s = reorderObjects(s, page, ids, pick(MOVES) ?? "front");
      } else if (r < 0.75) {
        s = deletePages(s, somePages(s));
      } else if (r < 0.8) {
        s = movePages(s, somePages(s), rand() < 0.3 ? null : (pick(s.order) ?? null));
      } else if (r < 0.85) {
        s = rotatePages(s, somePages(s), rand() < 0.5 ? 90 : -90);
      } else if (r < 0.9) {
        const after = pick(s.order);
        if (after !== undefined) s = insertBlank(s, after, { width: 100, height: 200 }, `blank-${nextPage++}`);
      } else if (r < 0.93) {
        s = insertSource(s, { id: `src-${inserted++}`, name: "x.pdf", byteLength: 1, pageCount: 2 }, Math.floor(rand() * 10));
      } else {
        const keep = somePages(s);
        if (keep.length > 0) s = subsetState(s, keep);
      }
      const why = checkObjectInvariants(s);
      assert.equal(why, null, `seed ${seed} step ${step}: ${why}`);
      assert.equal(JSON.stringify(before), snapshot, `seed ${seed} step ${step}: 입력이 바뀜`);
      for (const id of allIds(s)) assert.notEqual(pageOfObject(s, id), null);
      // 구조 공유: 앞뒤에 다 있는 개체는 바꾼 것이 아니면 같은 객체, 내용이 같은 쪽 목록은 같은 배열
      for (const id of allIds(s)) {
        if (Object.hasOwn(before.objects, id) && !updatedIds.includes(id)) {
          assert.equal(s.objects[id], before.objects[id], `seed ${seed} step ${step}: 개체 ${id} 가 새 객체`);
        }
      }
      for (const [page, list] of Object.entries(s.layers)) {
        const old = Object.hasOwn(before.layers, page) ? before.layers[page] : undefined;
        if (old !== undefined && old.length === list.length && old.every((id, i) => id === list[i])) {
          assert.equal(list, old, `seed ${seed} step ${step}: 쪽 ${page} 목록이 새 배열`);
        }
      }
    }
  }
});

test("3,000쪽·개체 3,000개 상태에서 개체 연산 하나가 100ms 안(시험 한도: 다섯 번 중 가장 빠른 값 300ms)", () => {
  let big: DocState = createDocState({ id: "a", name: "big.pdf", byteLength: 1, pageCount: 3000 });
  big = big.order.reduce((s, page, i) => addObject(s, page, `o-${i}`, rect(i)), big);
  const ops: Array<[string, () => DocState]> = [
    ["add", () => addObject(big, "a:1500", "new", rect(1))],
    ["update", () => updateObjects(big, { "o-10": rect(2) })],
    ["remove", () => removeObjects(big, ["o-10", "o-20"])],
    ["reorder", () => reorderObjects(addObject(big, "a:0", "new", rect(1)), "a:0", ["new"], "back")],
    ["delete", () => deletePages(big, big.order.slice(0, 1500))],
    ["subset", () => subsetState(big, big.order.slice(0, 1500))],
  ];
  // 스펙 6.3 의 100ms 는 부하 없는 기계의 목표다. 시험은 다섯 번 중 가장 빠른 값을 회귀 감시 한도 300ms 와 견준다(과제 6 검토 M3 —
  // 부하에 흔들리지 않게. 제곱 시간이면 모든 회차가 수 초라 여전히 잡는다)
  for (const [name, run] of ops) {
    const { ms, out } = fastest(run);
    assert.notEqual(out, big, name);
    assert.ok(ms < 300, `${name}: ${ms.toFixed(1)}ms`);
  }
});
