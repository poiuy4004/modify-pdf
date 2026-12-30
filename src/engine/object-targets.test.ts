import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { DocState } from "../core/doc-state.ts";
import { EngineError } from "./errors.ts";
import { objectTargets } from "./object-targets.ts";
import { rect } from "./test-support/object-docs.ts";

/** 두 쪽(a·b)에 개체가 하나씩 있는 상태 */
function stateOf(): DocState {
  return {
    base: "s",
    sources: {},
    pages: {},
    order: ["a", "b"],
    objects: { o1: rect({ cx: 50, cy: 50 }), o2: rect({ cx: 60, cy: 60 }) },
    layers: { a: ["o1"], b: ["o2"] },
  } as unknown as DocState;
}

test("결과의 두 쪽이 같은 쪽 객체(잎)를 가리키면 내부 오류 — 같은 잎을 두 번 감싸 개체가 두 쪽에 함께 찍히지 않게(덧붙임 A4, 최종 검토 A.m3)", async () => {
  const doc = await PDFDocument.create();
  const leaf = doc.addPage([200, 200]);
  const ref = leaf.ref;
  assert.throws(
    () => objectTargets(doc.context, [ref, ref], ["a", "b"], stateOf()),
    (e: unknown) => e instanceof EngineError && e.code === "internal" && /같은 쪽 객체/.test(e.message),
  );
});

test("쪽 잎이 따로면 쪽마다 대상 하나(대조 — 위 시험이 잎 겹침만 잡는지)", async () => {
  const doc = await PDFDocument.create();
  const refs = [doc.addPage([200, 200]).ref, doc.addPage([200, 200]).ref];
  const targets = objectTargets(doc.context, refs, ["a", "b"], stateOf());
  assert.deepEqual(targets.map((t) => t.objects.map((o) => o.id)), [["o1"], ["o2"]]);
});
