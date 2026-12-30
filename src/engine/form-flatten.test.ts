// 5단계 C 과제 11 — 9.1 C ⑥: 내려받을 때 칸 굳히기(D15·D16·I6·I7·I8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { planAndSaveCounts, saveFilled } from "./test-support/form-session.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { rasterPage, diffPixels } from "./test-support/pdfjs-raster.ts";
import { redactableFormDoc, summaryOf } from "./test-support/form-session-state.ts";
import { widgetCount, widgetsOnPages } from "./test-support/form-flatten-out.ts";

test("굳히기: 칸이 없어지고 같은 모양, 서명 칸은 남고 알림", async () => {
  const bytes = await formDoc({ signature: true });
  const values = { [FIELD.single]: { kind: "text", text: "홍길동" }, [FIELD.check]: { kind: "check", on: true } } as const;
  const filled = await saveFilled(bytes, values);
  const flat = await saveFilled(bytes, values, { flatten: true });
  assert.deepEqual(await flat.fieldKinds(), ["signature"]);
  assert.equal(flat.detail.forms?.signaturesKept, 1);
  const total = (await summaryOf(bytes)).fields.length; // 칸 단위 셈(D22): 서명 칸을 뺀 모든 칸 — 위젯 수가 아니다(라디오는 위젯이 여럿)
  assert.equal(flat.detail.forms?.flattened, total - 1);
  assert.ok((await widgetsOnPages(bytes)) > total, "위젯 수가 칸 수보다 많은 문서");
  assert.ok(flat.notices.includes("form-flattened"));
  for (const page of [1, 2]) assert.ok(diffPixels(await rasterPage(filled.bytes, page), await rasterPage(flat.bytes, page)) <= 4, `쪽 ${page}`);
});

test("굳히기: 서명이 없으면 /AcroForm 이 빠지고, 채운 것이 없어도 굳힌다(D16)", async () => {
  const flat = await saveFilled(await formDoc({}), {}, { flatten: true });
  assert.equal(flat.identity, false);
  assert.equal(await flat.hasAcroForm(), false);
  assert.equal(await widgetCount(flat.bytes), 0);
});

test("I7: 혼합 XFA·서명 문서를 채우지 않고 굳히기만 해도 /XFA 가 빠지고 알린다", async () => {
  const flat = await saveFilled(await formDoc({ xfa: true, signature: true }), {}, { flatten: true });
  assert.equal(await flat.hasXfa(), false);
  assert.ok(flat.notices.includes("form-xfa-removed"));
});

test("I6: 모양 없는 위젯은 flattenLost 로 세고, NeedAppearances 참이면 stale", async () => {
  const flat = await saveFilled(await formDoc({ needAppearances: true, bareWidget: true }), {}, { flatten: true });
  assert.equal(flat.detail.forms?.flattenLost, 1);
  assert.equal(flat.detail.forms?.stale, 1);
});

test("I8: 새 개체와 겹친 칸 — 가리기 없는 저장도 굳힌 칸이 개체 위(가리기 있는 갈래와 같은 차례)", async () => {
  const values = { [FIELD.helv]: { kind: "text", text: "WWWW" } } as const;
  const doc = await redactableFormDoc(await formDoc({})); // 가리기 있는 갈래가 쓰는 /Widths 사본 — 두 갈래의 쪽 글자 폭을 맞춘다
  const a = await saveFilled(doc, values, { flatten: true, rectOver: FIELD.helv }); // 가리기 없음
  const b = await saveFilled(doc, values, { flatten: true, rectOver: FIELD.helv, redactElsewhere: true }); // 가리기 있음(다른 쪽)
  assert.equal(diffPixels(await rasterPage(a.bytes, 1), await rasterPage(b.bytes, 1)), 0);
  // 겹침과 차례: 칸 사각형 안에 개체의 빨강(개체가 칸 밑에 깔림)과 굳힌 글의 어두운 화소(칸이 개체 위)가 함께 있다
  const rect = (await summaryOf(doc)).fields.find((f) => f.name === FIELD.helv)!.widgets[0]!.rect;
  const r = await rasterPage(a.bytes, 1);
  let red = 0, dark = 0;
  for (let x = Math.ceil(rect[0]); x < rect[2]; x++) for (let y = Math.ceil(rect[1]); y < rect[3]; y++) {
    const px = r.at(x, y);
    if (px[0] > 200 && px[1] < 60 && px[2] < 60) red++;
    else if (px[0] < 100 && px[1] < 100 && px[2] < 100) dark++;
  }
  assert.ok(red > 0, "개체가 칸 사각형과 겹친다");
  assert.ok(dark > 0, "굳힌 글이 개체 위에 그려진다");
  const plain = await saveFilled(doc, values, { flatten: true });
  assert.ok(diffPixels(await rasterPage(a.bytes, 1), await rasterPage(plain.bytes, 1)) > 0, "양성 대조: 개체가 실제로 그려졌다");
});

test("굳히기는 가리기 계획 셈을 바꾸지 않는다(GC16 ⑤)", async () => {
  const values = { [FIELD.single]: { kind: "text", text: "홍길동" } } as const;
  const plain = await planAndSaveCounts(await formDoc({ plantText: "홍길동" }), values, "홍길동");
  const flat = await planAndSaveCounts(await formDoc({ plantText: "홍길동" }), values, "홍길동", { flatten: true });
  assert.equal(flat.planField, plain.planField);
  assert.equal(flat.savedField, flat.planField);
});
