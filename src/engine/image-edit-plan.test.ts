// 그림 편집 계획(5단계 A 과제 3 — 계획 D3·D13·D14, 개정 1 C2·C3·D13′): 원본 바이트 기준 패치, 지운·간 이름, 갈기 이름, 거절 까닭.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFBool, PDFDict, PDFName, PDFStream, type PDFDocument } from "@cantoo/pdf-lib";
import type { Matrix } from "../core/coords.ts";
import type { ImageDrawInfo } from "../core/image-draw-info.ts";
import type { ImageEdit } from "../core/image-edits.ts";
import { conjugate, effectiveMatrix, fitMatrix, mulM } from "../core/image-matrix.ts";
import { pageResources } from "./build-resource-graph.ts";
import { iterateContentOps } from "./content-tokens.ts";
import { exactMatrixOp, planImageEdits, type ImagePlan } from "./image-edit-plan.ts";
import { listImageDraws } from "./image-draws.ts";
import { applyPatches } from "./line-patch.ts";
import { readPageContent } from "./page-content.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";

const IMG = { kind: "image" } as const;
const latin1 = (b: Uint8Array): string => String.fromCharCode(...b);

/** 쪽 하나(그림 이름들)를 만들고 계획에 넘길 쪽 원천·목록을 준다 */
async function pageOf(content: string, names: readonly string[] = ["Im0"], tweak?: (doc: PDFDocument) => void) {
  const doc = await buildSynthetic({ pages: [{ content, uses: names }], xobjects: Object.fromEntries(names.map((n) => [n, IMG])) });
  tweak?.(doc);
  const ctx = doc.context, leaf = doc.getPage(0).node;
  const resources = pageResources(ctx, leaf);
  const bytes = readPageContent(ctx, leaf)!.bytes;
  const draws = listImageDraws(ctx, bytes, resources) as ImageDrawInfo[];
  const page = { ctx, content: bytes, resources };
  const plan = (edits: readonly ImageEdit[]) => planImageEdits(page, draws, edits);
  const relist = (after: Uint8Array) => listImageDraws(ctx, after, resources) as ImageDrawInfo[];
  return { draws, bytes, plan, relist };
}
const planned = (r: ReturnType<typeof planImageEdits>): ImagePlan => {
  assert.ok(!("refused" in r), JSON.stringify(r));
  return r as ImagePlan;
};
const opsOf = (b: Uint8Array) => [...iterateContentOps(b)];
const near = (a: readonly number[], b: readonly number[], eps = 1e-6) => a.every((v, i) => Math.abs(v - b[i]!) <= eps);
const ASSET = "asset-1";

test("exactMatrixOp: 전체 정밀도, 아주 작은 값은 0, 끝에 cm", () => {
  assert.equal(exactMatrixOp([1, 1e-13, -1e-13, 0.123456789012, 5, -0]), "1 0 0 0.123456789012 5 0 cm");
});

test("옮기기: 앞뒤 끼움 q X cm … Q, X = conjugate(D, CTM) — 공백 없는 cm/Im0 Do Q 도", async () => {
  for (const content of ["q 50 0 0 30 10 20 cm /Im0 Do Q", "q 50 0 0 30 10 20 cm/Im0 Do Q"]) {
    const { draws, bytes, plan } = await pageOf(content);
    const delta: Matrix = [1, 0, 0, 1, 5, 0];
    const p = planned(plan([{ draw: 0, print: draws[0]!.print, delta }]));
    assert.deepEqual(p.dropNames, []);
    assert.deepEqual(p.replacements, []);
    const ops = opsOf(applyPatches(bytes, p.patches));
    assert.deepEqual(ops.map((o) => o.op), ["q", "cm", "q", "cm", "Do", "Q", "Q"], content);
    const x = ops[3]!.operands.map((o) => (o as { value: number }).value);
    assert.ok(near(x, conjugate(delta, draws[0]!.ctm)), JSON.stringify(x));
  }
});

test("다시 읽은 그림 CTM 이 effectiveMatrix(CTM, edit) 와 1e-6 안 — 축 정렬·뒤집힘·90°", async () => {
  const cases: [string, Matrix][] = [
    ["q 50 0 0 30 10 20 cm /Im0 Do Q", [1.2, 0, 0, 0.8, 3, 4]],
    ["q -50 0 0 30 60 20 cm /Im0 Do Q", [1.2, 0, 0, 0.8, 3, 4]],
    ["q 0 30 -50 0 60 20 cm /Im0 Do Q", [0, 1, -1, 0, 100, 0]],
  ];
  for (const [content, delta] of cases) {
    const { draws, bytes, plan, relist } = await pageOf(content);
    const edit: ImageEdit = { draw: 0, print: draws[0]!.print, delta };
    const after = relist(applyPatches(bytes, planned(plan([edit])).patches));
    assert.ok(near(after[0]!.ctm, effectiveMatrix(draws[0]!.ctm, edit)), `${content} → ${JSON.stringify(after[0]!.ctm)}`);
  }
});

test("지우기: Do 가 사라지고 dropNames 에 이름(같은 이름의 그리기가 남으면 비어 있다)", async () => {
  const one = await pageOf("q 50 0 0 30 10 20 cm /Im0 Do Q");
  const p = planned(one.plan([{ draw: 0, print: one.draws[0]!.print, removed: true }]));
  const ops = opsOf(applyPatches(one.bytes, p.patches));
  assert.deepEqual(ops.map((o) => o.op), ["q", "cm", "Q"]);
  assert.deepEqual(p.dropNames, ["Im0"]);
  const two = await pageOf("q 50 0 0 30 10 20 cm /Im0 Do Q /Im0 Do");
  assert.deepEqual(planned(two.plan([{ draw: 0, print: two.draws[0]!.print, removed: true }])).dropNames, []);
});

test("갈기 + 옮기기: q X cm F cm /MPRp0 Do Q, replacements·dropNames, 다시 읽은 CTM", async () => {
  const { draws, bytes, plan, relist } = await pageOf("q 50 0 0 30 10 20 cm /Im0 Do Q");
  const edit: ImageEdit = { draw: 0, print: draws[0]!.print, delta: [1, 0, 0, 1, 5, 0], replacement: { asset: ASSET, width: 2, height: 1, fitRotation: 0 } };
  const p = planned(plan([edit]));
  assert.deepEqual(p.replacements, [{ draw: 0, name: "MPRp0", asset: ASSET }]);
  assert.deepEqual(p.dropNames, ["Im0"]);
  const after = applyPatches(bytes, p.patches);
  const ops = opsOf(after);
  assert.deepEqual(ops.map((o) => o.op), ["q", "cm", "q", "cm", "cm", "Do", "Q", "Q"]);
  assert.deepEqual(ops[5]!.operands, [{ kind: "name", value: "MPRp0" }]);
  // 새 이름은 목록에 없으므로 원래 이름으로 바꿔 다시 읽어 CTM 을 견준다
  const back = relist(new TextEncoder().encode(latin1(after).replace("/MPRp0", "/Im0")));
  assert.ok(near(back[0]!.ctm, effectiveMatrix(draws[0]!.ctm, edit)), JSON.stringify(back[0]!.ctm));
});

test("갈기만(delta 없음)은 F 만 — 항등 X cm 을 쓰지 않는다. 여럿이면 MPRp<k> 를 차례로, 자원에 있는 이름은 건너뛴다", async () => {
  const { draws, bytes, plan } = await pageOf("q 50 0 0 30 10 20 cm /Im0 Do Q q 20 0 0 20 100 100 cm /MPRp0 Do Q", ["Im0", "MPRp0"]);
  const rep = { asset: ASSET, width: 1, height: 1, fitRotation: 0 as const };
  const p = planned(plan([{ draw: 0, print: draws[0]!.print, replacement: rep }, { draw: 1, print: draws[1]!.print, replacement: rep }]));
  assert.deepEqual(p.replacements.map((r) => r.name), ["MPRp1", "MPRp2"]);
  assert.deepEqual(p.dropNames, ["Im0", "MPRp0"]);
  const ops = opsOf(applyPatches(bytes, p.patches));
  // 둘째 그림은 정사각형 자리라 F 가 항등 — 이름만 바뀐다
  assert.deepEqual(ops.map((o) => o.op), ["q", "cm", "q", "cm", "Do", "Q", "Q", "q", "cm", "Do", "Q"]);
});

test("이름 바꿈 자리는 마지막 피연산자의 원문 바이트(#xx 가 든 이름)", async () => {
  const { draws, bytes, plan } = await pageOf("q 50 0 0 50 10 20 cm /Im#20x Do Q", ["Im x"]);
  assert.equal(draws[0]!.name, "Im x");
  const p = planned(plan([{ draw: 0, print: draws[0]!.print, replacement: { asset: ASSET, width: 1, height: 1, fitRotation: 0 } }]));
  assert.equal(latin1(applyPatches(bytes, p.patches)), "q 50 0 0 50 10 20 cm /MPRp0 Do Q\n");
  assert.deepEqual(p.dropNames, ["Im x"]);
});

test("거절: 지문·없는 그리기 → print, 능력 밖 변환 → transform, 클립 밖 → outside-clip, /ImageMask 갈기 → replace", async () => {
  const plain = await pageOf("q 50 0 0 30 10 20 cm /Im0 Do Q");
  const print = plain.draws[0]!.print;
  assert.deepEqual(plain.plan([{ draw: 0, print: "0000000000000000", delta: [1, 0, 0, 1, 1, 0] }]), { refused: "print", draw: 0 });
  assert.deepEqual(plain.plan([{ draw: 3, print, removed: true }]), { refused: "print", draw: 3 });
  const complex = await pageOf("q 0 0 m 100 0 l 0 100 l h W n 50 0 0 30 10 20 cm /Im0 Do Q");
  assert.deepEqual(complex.plan([{ draw: 0, print: complex.draws[0]!.print, delta: [1, 0, 0, 1, 1, 0] }]), { refused: "transform", draw: 0 });
  assert.equal("refused" in complex.plan([{ draw: 0, print: complex.draws[0]!.print, removed: true }]), false); // 지우기는 늘 된다
  const clipped = await pageOf("q 0 0 100 100 re W n 50 0 0 30 10 20 cm /Im0 Do Q");
  const cp = clipped.draws[0]!.print;
  assert.deepEqual(clipped.plan([{ draw: 0, print: cp, delta: [1, 0, 0, 1, 60, 0] }]), { refused: "outside-clip", draw: 0 });
  assert.equal("refused" in clipped.plan([{ draw: 0, print: cp, delta: [1, 0, 0, 1, 5, 0] }]), false);
  const skew = await pageOf("q 50 10 0 30 10 20 cm /Im0 Do Q");
  const sp = skew.draws[0]!.print;
  assert.deepEqual(skew.plan([{ draw: 0, print: sp, delta: [1.1, 0, 0, 1.1, 0, 0] }]), { refused: "transform", draw: 0 });
  assert.equal("refused" in skew.plan([{ draw: 0, print: sp, delta: [1, 0, 0, 1, 5, 5] }]), false);
  const mask = await pageOf("q 50 0 0 30 10 20 cm /Im0 Do Q", ["Im0"], (doc) => {
    const xo = doc.getPage(0).node.Resources()!.lookup(PDFName.of("XObject"), PDFDict);
    xo.lookup(PDFName.of("Im0"), PDFStream).dict.set(PDFName.of("ImageMask"), PDFBool.True);
  });
  assert.deepEqual(mask.plan([{ draw: 0, print: mask.draws[0]!.print, replacement: { asset: ASSET, width: 1, height: 1, fitRotation: 0 } }]), { refused: "replace", draw: 0 });
});

test("한 쪽의 편집 여럿: 패치는 원본 기준이고 겹치지 않는다(applyPatches 가 받는다)", async () => {
  const { draws, bytes, plan } = await pageOf("q 50 0 0 30 10 20 cm /Im0 Do Q q 20 0 0 20 100 100 cm /Im0 Do Q /Im0 Do");
  const p = planned(plan([
    { draw: 0, print: draws[0]!.print, delta: [1, 0, 0, 1, 5, 0] },
    { draw: 1, print: draws[1]!.print, removed: true },
    { draw: 2, print: draws[2]!.print, replacement: { asset: ASSET, width: 1, height: 1, fitRotation: 0 } },
  ]));
  assert.ok(p.patches.every((x) => x.end <= bytes.length));
  const ops = opsOf(applyPatches(bytes, p.patches));
  assert.deepEqual(ops.filter((o) => o.op === "Do").map((o) => (o.operands[0] as { value: string }).value), ["Im0", "MPRp0"]);
  assert.deepEqual(p.dropNames, []); // 첫 그리기가 Im0 을 그대로 쓴다
});

test("글 안(BT…ET) 그림: 갈기는 replace 로 거절, 지우기는 된다(과제 3 조정자 판정 — 글 객체 안에 q/cm/Q 를 끼우지 않는다)", async () => {
  const { draws, bytes, plan } = await pageOf("BT /Im0 Do ET");
  assert.deepEqual(plan([{ draw: 0, print: draws[0]!.print, replacement: { asset: ASSET, width: 2, height: 1, fitRotation: 0 } }]), { refused: "replace", draw: 0 });
  const p = planned(plan([{ draw: 0, print: draws[0]!.print, removed: true }]));
  assert.deepEqual(opsOf(applyPatches(bytes, p.patches)).map((o) => o.op), ["BT", "ET"]);
});

// 최종 검토 I1 재현: 사각 클립 안 그림을 갈고 옮긴 편집 — 맞춤은 편집의 fitRotation(갈 때의 보이는 회전)으로 고정되어, 계획이 지금 회전을 받지 않는다.
// 예전에는 회전 0 에서 받은 편집이 쪽을 90° 돌린 뒤 outside-clip 으로 거절되었다(맞춤 50×100 → 200×100)
test("갈기 맞춤은 fitRotation 에 고정: 받은 편집의 패치·결과 행렬이 쪽 회전과 상관없이 같다(I1)", async () => {
  const { draws, bytes, plan, relist } = await pageOf("q 0 0 400 400 re W n q 200 0 0 100 100 100 cm /Im0 Do Q Q");
  const at = (fitRotation: 0 | 90): ImageEdit => ({ draw: 0, print: draws[0]!.print, delta: [1, 0, 0, 1, 170, 0], replacement: { asset: ASSET, width: 100, height: 200, fitRotation } });
  const p = planned(plan([at(0)]));
  const back = relist(new TextEncoder().encode(latin1(applyPatches(bytes, p.patches)).replace("/MPRp0", "/Im0")));
  const want = mulM(mulM(fitMatrix(draws[0]!.ctm, 100, 200, 0), draws[0]!.ctm), [1, 0, 0, 1, 170, 0]);
  assert.ok(near(back[0]!.ctm, want), JSON.stringify(back[0]!.ctm));
  assert.ok(near(want, [50, 0, 0, 100, 345, 100]), JSON.stringify(want)); // 회전 0 의 맞춤 50×100 을 x 로 170 옮김(클립 0..400 안)
  // 갈 때 회전이 90° 였다면 맞춤이 200×100 상자 전체라 같은 옮김이 클립 밖 — 판정 때 거절된다(받은 편집이 나중에 거절되는 일은 없다)
  assert.deepEqual(plan([at(90)]), { refused: "outside-clip", draw: 0 });
});
