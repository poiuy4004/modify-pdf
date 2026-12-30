// 5단계 B3 과제 14 고침 1: 걸린 곳 사각형의 자리 — 계획(redact-plan)과 찾기(redact-find)가 같은 한 곳(pageHits → placeHitRect)을 쓴다.
// C1 작은 글자는 넓혀 정규형(계획 전체가 실패하지 않는다), I1 쪽 상자(CropBox∩MediaBox)로 자르고 밖은 unplaced, I2 찾기 창 공백 문턱 = PDF.js 0.102em
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { boxInside, pageRectToUser } from "../core/redact-geometry.ts";
import { isNormalRect } from "../core/redactions.ts";
import { isRemnantReport } from "../core/remnant-report.ts";
import { planResultOk } from "./engine-connection.ts";
import { findResultOk } from "./redact-find-shapes.ts";
import { pageJudges } from "./test-support/remnant-docs.ts";
import { AREA_KIM_7731, planOf, remnantSession, withCandidate } from "./test-support/remnant-session.ts";
import { find, latinDoc, resultOf } from "./test-support/redact-find-session.ts";

const KIM = "BT /F1 20 Tf 100 700 Td (KIM 7731) Tj ET";
const CROP: Box = [50, 150, 160, 300];

/** 1쪽은 영역 후보로 덮을 KIM 7731, 2쪽은 page2 내용 */
async function rig(page2: string, crop?: Box) {
  const doc = await latinDoc([KIM, page2]);
  if (crop !== undefined) doc.getPage(1).node.set(PDFName.of("CropBox"), doc.context.obj([...crop]));
  const t = await remnantSession(doc);
  const c = withCandidate(t.state, "a:0", AREA_KIM_7731);
  const plan = async () => planOf(await t.plan(c.state, c.candidates).reply);
  return { doc, t, plan, find: async (q: string) => resultOf(await find(t, t.state, q).reply) };
}

test("C1: Tf 0.7 글자 — 계획 요청이 실패하지 않고 경계 꼴을 지나며, 그 곳은 넓힌 정규형 사각형", async () => {
  const r = await rig("BT /F1 0.7 Tf 100 300 Td (KIM 7731) Tj ET");
  const plan = await r.plan();
  assert.ok(planResultOk(plan) && isRemnantReport(plan.remnants), JSON.stringify(plan.remnants.text));
  const hit = plan.remnants.text.find((h) => h.page === "a:1")!;
  assert.deepEqual([hit.hits, hit.rects.length, hit.unplaced], [1, 1, 0]);
  assert.ok(hit.rects.every(isNormalRect));
  const f = await r.find("kim 7731");
  assert.ok(findResultOk(f), JSON.stringify(f));
  assert.deepEqual([f.matches, f.unplaced, f.pages.length], [2, 0, 2]);
});

test("I1: CropBox 밖 글은 unplaced, 걸친 글은 쪽 상자로 잘린 사각형이 판정 상자의 보이는 부분을 품는다 — 계획·찾기 같다", async () => {
  const r = await rig("BT /F1 20 Tf 100 700 Td (KIM 7731) Tj 0 -500 Td (KIM 7731) Tj ET", CROP);
  // 계획: 남은 곳 찾기는 잇닿은 두 곳을 한 곳으로 합친다(mergeSpans) — 그 곳은 쪽 밖 줄이 있어 unplaced, 보이는 줄의 사각형은 싣는다
  const hit = (await r.plan()).remnants.text.find((h) => h.page === "a:1")!;
  assert.deepEqual([hit.hits, hit.rects.length, hit.unplaced, hit.capped], [1, 1, 1, 0]);
  const f = await r.find("kim 7731");
  assert.deepEqual([f.matches, f.unplaced], [3, 2]); // 상자 밖 줄 하나 + 걸친 줄 하나(I3 — "31" 이 상자 밖)
  const rects = f.pages.find((p) => p.page === "a:1")!.rects;
  assert.deepEqual(rects, hit.rects);
  assert.ok(rects.every((q) => q[0] >= 0 && q[1] >= 0 && q[2] <= 110 && q[3] <= 150), JSON.stringify(rects));
  const visible = (await pageJudges(r.doc, 1, [8, 9, 10, 11, 12, 13, 14, 15]))
    .map((b): Box => [Math.max(b[0], CROP[0]), Math.max(b[1], CROP[1]), Math.min(b[2], CROP[2]), Math.min(b[3], CROP[3])])
    .filter((b) => b[2] > b[0] && b[3] > b[1]);
  assert.ok(visible.length > 0);
  for (const b of visible) assert.ok(boxInside(b, pageRectToUser(rects[0]!, CROP), 1e-9), `품지 못한 ${b}`);
});

test("I3: 한 줄이 쪽 상자에 걸쳐 판정 상자의 가운데가 밖인 글자(\"31\")가 있으면 그 곳은 unplaced, 보이는 부분은 잘려 실린다 — 계획·찾기 같다", async () => {
  const r = await rig("BT /F1 20 Tf 100 200 Td (KIM 7731) Tj ET", CROP);
  const hit = (await r.plan()).remnants.text.find((h) => h.page === "a:1")!;
  assert.deepEqual([hit.hits, hit.rects, hit.unplaced], [1, [[50, 45, 110, 70]], 1]);
  const f = await r.find("kim 7731");
  assert.deepEqual([f.matches, f.unplaced, f.pages.find((p) => p.page === "a:1")!.rects], [2, 1, hit.rects]);
});

test("I3: 가장자리 근처지만 판정 상자의 가운데가 안쪽인 글자는 헛셈하지 않는다(CropBox x 179 — 끝 글자 x 170~180)", async () => {
  const r = await rig("BT /F1 20 Tf 100 200 Td (KIM 7731) Tj ET", [50, 150, 179, 300]);
  const hit = (await r.plan()).remnants.text.find((h) => h.page === "a:1")!;
  assert.deepEqual([hit.hits, hit.rects.length, hit.unplaced], [1, 1, 0]);
  assert.deepEqual([(await r.find("kim 7731")).unplaced], [0]);
});

test("I2: [(KIM) -150 (7731)] TJ(0.15em 틈) — 찾기 창(PDF.js 0.102em)처럼 \"kim 7731\" 은 찾고 \"kim7731\" 은 찾지 않는다. 남은 곳 찾기는 그대로", async () => {
  const r = await rig("BT /F1 20 Tf 100 700 Td [(KIM) -150 (7731)] TJ ET");
  assert.deepEqual((await r.find("kim 7731")).pages.map((p) => p.page), ["a:0", "a:1"]);
  assert.deepEqual((await r.find("kim7731")).matches, 0);
  assert.deepEqual((await r.plan()).remnants.text.map((h) => [h.page, h.hits]), [["a:1", 1]]);
});
