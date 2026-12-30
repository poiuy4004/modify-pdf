// 5단계 B3 최종 고침(엔진 I3): 위젯 표는 제자리에 더하고(한 부모 아래 위젯이 많아도 제곱이 아님) 한도 FORM_MAX_NODES 를 넘으면 limited,
// 계획 보고에서는 양식 출처가 limited 가 된다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFString, type PDFDict } from "@cantoo/pdf-lib";
import { EMPTY_REMNANTS } from "../core/remnant-report.ts";
import { N } from "./pdf-name.ts";
import { withScrubLimits } from "./remnant-plan.ts";
import { NO_DEST_TARGETS } from "./scrub-dest-targets.ts";
import { widgetIndex, widgetsOf } from "./scrub-fields.ts";

async function manyWidgets(n: number) {
  const doc = await PDFDocument.create();
  const page = doc.addPage();
  const c = doc.context;
  const parent = c.obj({ FT: "Tx", T: PDFString.of("f") } as never) as unknown as PDFDict;
  const parentRef = c.register(parent);
  const kids = Array.from({ length: n }, () => c.register(c.obj({ Type: "Annot", Subtype: "Widget", Rect: [0, 0, 1, 1], Parent: parentRef } as never)));
  page.node.set(N("Annots"), c.obj(kids));
  return { doc, parent, kept: [page.ref] };
}

test("한 부모 아래 위젯 4만5천 개: 표가 빨리 만들어지고 부모에서 모두 닿는다", async () => {
  const { doc, parent, kept } = await manyWidgets(45_000);
  const started = performance.now();
  const index = widgetIndex(doc.context, kept);
  const ms = performance.now() - started;
  assert.equal(index.limited, false);
  assert.equal(widgetsOf(doc.context, parent, index).length, 45_000);
  assert.ok(ms < 1500, `${ms}ms`); // 옛 복사 더하기는 4만5천 개 덧붙이기만 수 초(자기+부모 = 9만 걸음 — 한도 10만 안)
});

test("사슬 걸음이 한도를 넘으면 limited, 계획 보고의 양식 출처도 limited(곳 수는 그대로)", async () => {
  const { doc, kept } = await manyWidgets(3);
  assert.equal(widgetIndex(doc.context, kept, 5).limited, true); // 위젯 셋 × (자기 + 부모) = 6 걸음
  assert.equal(widgetIndex(doc.context, kept, 6).limited, false);
  const sources = { ...EMPTY_REMNANTS.sources, field: { hits: 2, limited: false, unreadable: 0 } };
  const found = { dests: NO_DEST_TARGETS, outlineLimited: false };
  assert.equal(withScrubLimits(sources, found), sources);
  assert.deepEqual(withScrubLimits(sources, found, true).field, { hits: 2, limited: true, unreadable: 0 });
});
