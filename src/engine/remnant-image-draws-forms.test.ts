// 같은 그림의 다른 그리기 자리(5단계 B3 과제 6 — 계획 D11)의 가장자리: 퇴화 행렬·폼 셈·고리·읽지 못하는 쪽 내용.
// remnant-image-draws.test.ts 가 120줄을 넘지 않게 나눴다(최종 고침 — 미뤄 둔 T6 m3).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import { imageDrawHits } from "./remnant-image-draws.ts";
import { near, streamOf, synthetic } from "./test-support/remnant-image-helpers.ts";

test("⑥ 퇴화 행렬·모르는 CTM 의 그리기는 자리 대신 셈, 아주 얇은 그림은 최소 크기로 넓힌다", async () => {
  const { doc, leaf } = await synthetic({
    pages: [{ content: "q 0 0 0 0 5 5 cm /Im0 Do Q q 1 0 0 1 /N 0 cm /Im0 Do Q q 100 0 0 0.2 20 30 cm /Im0 Do Q", uses: ["Im0"] }],
    xobjects: { Im0: { kind: "image" } },
  });
  const r = imageDrawHits(doc, leaf(0), "a:0", new Set([streamOf(doc, 0, "Im0")]), 200);
  assert.equal(r.unlocated, 2);
  assert.equal(r.hits.rects.length, 1);
  near(r.hits.rects[0]!, [20, 29.6, 120, 30.6]);
});

test("⑦ 폼 셈: 두 번 그린 폼은 2, 자원 없는 폼은 부른 자리의 자원으로, 폼 안 폼도 센다, 대상 없는 폼은 0", async () => {
  const { doc, leaf } = await synthetic({
    pages: [
      { content: "/Fm0 Do /Fm0 Do", uses: ["Fm0"] },
      { content: "/Fm1 Do", uses: ["Fm1", "Im0"] },
      { content: "/Fm2 Do", uses: ["Fm2"] },
      { content: "/Fm3 Do", uses: ["Fm3"] },
    ],
    xobjects: {
      Im0: { kind: "image" }, Im1: { kind: "image", sample: 9 },
      Fm0: { kind: "form", content: "/Im0 Do", uses: ["Im0"] },
      Fm1: { kind: "form", content: "/Im0 Do", noResources: true },
      Fm2: { kind: "form", content: "/Fm0 Do", uses: ["Fm0"] },
      Fm3: { kind: "form", content: "/Im1 Do", uses: ["Im1"] },
    },
  });
  const targets = new Set([streamOf(doc, 1, "Im0")]);
  assert.deepEqual([0, 1, 2, 3].map((i) => imageDrawHits(doc, leaf(i), `a:${i}`, targets, 200).unlocated), [2, 1, 1, 0]);
});

test("⑧ 스스로를 부르는 폼(고리)에서 멈추고, 읽지 못하는 쪽 내용은 쪽 /XObject 의 대상 이름 수로 센다", async () => {
  const { doc, leaf } = await synthetic({
    pages: [{ content: "/Fm0 Do", uses: ["Fm0"] }, { content: "q 1 0 0 1 0 0 cm /Im0 Do Q Q Q (", uses: ["Im0"] }],
    xobjects: { Im0: { kind: "image" }, Fm0: { kind: "form", content: "/Im0 Do /Fm0 Do", uses: ["Im0", "Fm0"] } },
  });
  const targets = new Set([streamOf(doc, 1, "Im0")]);
  assert.equal(imageDrawHits(doc, leaf(0), "a:0", targets, 200).unlocated, 1);
  const broken = imageDrawHits(doc, leaf(1), "a:1", targets, 200);
  assert.deepEqual({ rects: broken.hits.rects.length, unlocated: broken.unlocated }, { rects: 0, unlocated: 1 });
});

test("⑨ 자원 없는 위젯 모양의 이름이 AcroForm /DR 에서만 대상에 닿으면 +1(미뤄 둔 T6 m1 — 넘게 세는 쪽)", async () => {
  const { doc, leaf } = await synthetic({ pages: [{ content: "q Q", uses: ["Im0"] }], xobjects: { Im0: { kind: "image" } } });
  const c = doc.context;
  const target = streamOf(doc, 0, "Im0");
  const ap = c.register(c.stream(new TextEncoder().encode("q 10 0 0 10 0 0 cm /ImX Do Q"), { Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10] }));
  const widget = c.register(c.obj({ Type: "Annot", Subtype: "Widget", Rect: [0, 0, 10, 10], AP: { N: ap } } as never));
  leaf(0).set(PDFName.of("Annots"), c.obj([widget]));
  const targets = new Set([target]);
  assert.equal(imageDrawHits(doc, leaf(0), "a:0", targets, 200).unlocated, 0, "/DR 이 없으면 0");
  doc.catalog.set(PDFName.of("AcroForm"), c.obj({ Fields: [widget], DR: { XObject: { ImX: c.getObjectRef(target)! } } } as never));
  assert.equal(imageDrawHits(doc, leaf(0), "a:0", targets, 200).unlocated, 1);
});
