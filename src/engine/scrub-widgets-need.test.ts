// 5단계 B3 재검토 N-M3: 위젯 표(widgetIndex)를 만드는 조건이 계획(needsWidgets — 값 곳 V·DV·RV·Opt)과 저장(fieldsNeedWidgets)에서 같다.
// /TU·위젯 /Contents 만 걸린 칸은 모양을 건드리지 않으므로 표를 만들지 않는다 — 한도 문서에서 저장 보고에만 "지우지 못한 곳"이 생기지 않게
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "@cantoo/pdf-lib";
import type { DocScan } from "./remnant-sources.ts";
import { fieldsNeedWidgets, type FieldPlan, type FoundTargets } from "./scrub-found-targets.ts";
import { needsWidgets } from "./scrub-pages.ts";

const plan = (o: Partial<FieldPlan>): FieldPlan => ({ values: [], opts: [], tu: false, contents: false, emptied: false, ...o });

test("N-M3: 값·/Opt 가 걸린 칸이 있을 때만 — /TU·/Contents 만이면 계획도 저장도 표를 만들지 않는다", async () => {
  const doc = await PDFDocument.create();
  const d = () => doc.context.obj({});
  const targets = (plans: FieldPlan[]) => ({ fields: new Map(plans.map((p) => [d(), p])) }) as unknown as FoundTargets;
  const scan = (keys: string[]) => ({ scans: { field: { places: keys.map((key) => ({ source: "field", owner: d(), key })) } } }) as unknown as DocScan;
  for (const [plans, keys, want] of [
    [[plan({ tu: true }), plan({ contents: true })], ["TU", "Contents"], false],
    [[plan({ tu: true }), plan({ values: ["V"] })], ["TU", "V"], true],
    [[plan({ opts: [0] })], ["Opt"], true],
    [[plan({ values: ["RV"] })], ["RV"], true],
  ] as const) {
    assert.equal(fieldsNeedWidgets(targets([...plans])), want, keys.join(","));
    assert.equal(needsWidgets(scan([...keys])), want, `계획 ${keys.join(",")}`);
  }
});
