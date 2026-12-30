// 4단계 B 과제 8(N1, 계획 D25): 줄 고치기 흐름 묶음 — 워커가 다시 뜨면 흐름이 찍힌 글자 집합 기억을 잊는다(wire-app 이 잇던 줄을 시험할 수
// 있는 모듈로 뺐다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineEditsOn } from "../core/line-edits.ts";
import { lineVersion } from "./line-info-store.ts";
import { createLineParts } from "./line-parts.ts";
import { setupLineFlow as setupParts } from "./test-support/line-flow-setup.ts";

test("워커가 다시 뜨면 다음 준비가 찍힌 글자 집합을 다시 만든다", async () => {
  let respawn: () => void = () => {};
  let glyphCalls = 0;
  const { store, engine, page } = setupParts({
    onRespawn: (l: () => void) => ((respawn = l), () => {}),
    lineGlyphs: async () => (glyphCalls++, { next: 1, total: 1 }),
  });
  const { flow } = createLineParts({ store, engine });
  await flow.prepare(page, () => {});
  await flow.prepare(page, () => {});
  assert.equal(glyphCalls, 1); // 다 만든 원본은 다시 묻지 않는다
  respawn();
  await flow.prepare(page, () => {});
  assert.equal(glyphCalls, 2);
});

test("흐름과 같은 줄 정보 창고를 내고, dispose 는 다시 뜸 듣기를 떼고 흐름을 멈춘다", async () => {
  let offs = 0;
  const { store, engine, page, present } = setupParts({ onRespawn: () => () => void (offs += 1) });
  const parts = createLineParts({ store, engine });
  const entry = await parts.flow.load(page);
  assert.equal(parts.infos.get(page, lineVersion(present(), page)), entry, "흐름이 읽은 줄 정보가 내어 준 창고에 있다");
  parts.dispose();
  assert.equal(offs, 1);
  await assert.rejects(parts.flow.prepare(page, () => {}));
});

test("찾아 바꾸기 흐름은 같은 엔진에 묻고 이 흐름의 line-set 한 칸으로 넣는다(4단계 B 과제 9 — 이은 것을 시험)", async () => {
  const V = { tags: [], erased: 0, overflow: false };
  const print = "0".repeat(16);
  const { store, engine, calls, page, present } = setupParts({
    lineReplace: async (body) => ((body as { judge: boolean }).judge
      ? { places: [{ line: 0, start: 0, end: 1, box: [0, 0, 10, 10], outcome: { ok: true, verdict: V } }], changes: [{ line: 0, edit: { line: 0, print, text: "나", verdict: V } }], block: null, truncated: false }
      : { places: [{ line: 0, start: 0, end: 1, box: [0, 0, 10, 10] }], changes: null, block: null, truncated: false }),
  });
  const parts = createLineParts({ store, engine });
  const past = store.getState().doc!.history.past.length;
  const r = await parts.replace.replaceOne({ page, query: "가", replacement: "나", highlight: [0, 0, 10, 10], toLayer: (b) => b });
  assert.equal(r.kind, "replaced");
  assert.equal(calls.filter((c) => c[0] === "replace").length, 2);
  assert.deepEqual(lineEditsOn(present(), page), [{ line: 0, print, text: "나", verdict: V }]);
  assert.equal(store.getState().doc!.history.past.length, past + 1);
});
