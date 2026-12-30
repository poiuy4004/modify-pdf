// 같은 그림의 다른 그리기 자리(5단계 B3 과제 6 — 계획 D11): 결과 쪽의 쪽 수준 그리기는 자리(그리기 행렬의 단위 정사각형 상)를, 폼 안·"too-many" 쪽은 셈만.
// 퇴화 행렬·폼 셈·고리는 remnant-image-draws-forms.test.ts(120줄 — 미뤄 둔 T6 m3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { IMAGE_DRAWS_LIMIT } from "../core/image-edit-limits.ts";
import { imageDrawHits } from "./remnant-image-draws.ts";
import { imageDoc } from "./test-support/redact-docs.ts";
import { imageInFormDoc, reportRun } from "./test-support/remnant-docs.ts";
import { near, streamOf, synthetic } from "./test-support/remnant-image-helpers.ts";

const DRAW = "q 100 0 0 50 20 30 cm /Im0 Do Q";
/** 1쪽 그리기 상자 [20, 30, 120, 80] 을 다 덮는 영역 */
const COVER: Box = [10, 20, 130, 90];

test("① 두 쪽이 나눠 쓰는 그림: 1쪽 그리기를 다 덮어 적용하면 2쪽에 자리 하나(그 그리기 상자), 1쪽 0", async () => {
  const { pdf, leaves, goneImages } = await reportRun(await imageDoc([DRAW, DRAW]), [["a:0", COVER]]);
  const targets = new Set(goneImages.map((g) => g.stream));
  assert.ok(targets.size > 0, "지운 그림이 있어야 한다");
  const p1 = imageDrawHits(pdf, leaves[0]!, "a:0", targets, 200);
  const p2 = imageDrawHits(pdf, leaves[1]!, "a:1", targets, 200);
  assert.deepEqual({ rects: p1.hits.rects.length, hits: p1.hits.hits, unlocated: p1.unlocated }, { rects: 0, hits: 0, unlocated: 0 });
  assert.deepEqual({ page: p2.hits.page, hits: p2.hits.hits, capped: p2.hits.capped, unlocated: p2.unlocated }, { page: "a:1", hits: 1, capped: 0, unlocated: 0 });
  assert.equal(p2.hits.rects.length, 1);
  near(p2.hits.rects[0]!, [20, 30, 120, 80]);
});

test("② 같은 그림을 2쪽 폼 안에서 그리면 자리 0·셈 1", async () => {
  const { pdf, leaves, goneImages } = await reportRun(await imageInFormDoc(), [["a:0", COVER]]);
  const targets = new Set(goneImages.map((g) => g.stream));
  const p2 = imageDrawHits(pdf, leaves[1]!, "a:1", targets, 200);
  assert.deepEqual({ rects: p2.hits.rects.length, hits: p2.hits.hits, unlocated: p2.unlocated }, { rects: 0, hits: 0, unlocated: 1 });
});

test("③ 대상이 아닌 그림은 무시한다", async () => {
  const { doc, leaf } = await synthetic({
    pages: [{ content: `${DRAW} q 10 0 0 10 150 150 cm /Im1 Do Q`, uses: ["Im0", "Im1"] }],
    xobjects: { Im0: { kind: "image" }, Im1: { kind: "image", sample: 9 } },
  });
  const r = imageDrawHits(doc, leaf(0), "a:0", new Set([streamOf(doc, 0, "Im1")]), 200);
  assert.equal(r.hits.rects.length, 1);
  near(r.hits.rects[0]!, [150, 150, 160, 160]);
  const none = imageDrawHits(doc, leaf(0), "a:0", new Set(), 200);
  assert.deepEqual({ rects: none.hits.rects.length, hits: none.hits.hits, unlocated: none.unlocated }, { rects: 0, hits: 0, unlocated: 0 });
});

test("④ \"too-many\" 쪽: 자리를 정하지 않고 대상 그리기를 센다", async () => {
  const many = Array.from({ length: IMAGE_DRAWS_LIMIT + 1 }, () => "q 1 0 0 1 0 0 cm /Im1 Do Q").join("\n"); // 대상은 두 번 그린다 — 이름 수(1)가 아니라 그리기 수(2)
  const { doc, leaf } = await synthetic({
    pages: [{ content: `${many}\n${DRAW}\n${DRAW}`, uses: ["Im0", "Im1"] }],
    xobjects: { Im0: { kind: "image" }, Im1: { kind: "image", sample: 9 } },
  });
  const r = imageDrawHits(doc, leaf(0), "a:0", new Set([streamOf(doc, 0, "Im0")]), 200);
  assert.deepEqual({ rects: r.hits.rects.length, hits: r.hits.hits, unlocated: r.unlocated }, { rects: 0, hits: 0, unlocated: 2 });
});

test("⑤ 상자 원점이 0 이 아닌 쪽은 쪽 공간(사용자 − 원점), 자리 상한(room)을 넘는 그리기는 capped(자리가 다른 두 그리기)", async () => {
  const { doc, leaf } = await synthetic({ pages: [{ content: `${DRAW} q 100 0 0 50 20 100 cm /Im0 Do Q`, uses: ["Im0"] }], xobjects: { Im0: { kind: "image" } } });
  doc.getPage(0).node.set(PDFName.of("MediaBox"), doc.context.obj([10, 10, 210, 210]));
  const r = imageDrawHits(doc, leaf(0), "a:0", new Set([streamOf(doc, 0, "Im0")]), 1);
  assert.deepEqual({ rects: r.hits.rects.length, hits: r.hits.hits, capped: r.hits.capped }, { rects: 1, hits: 2, capped: 1 });
  near(r.hits.rects[0]!, [10, 20, 110, 70]);
});

