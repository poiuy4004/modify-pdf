// 5단계 C 과제 10: 저장 파이프라인의 양식 채우기(GC16 ①·④·⑤·⑦, D25·C2·I5·M8).
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildDocument } from "./build.ts";
import { formState, saveFilled, widgetSnapshot } from "./test-support/form-session.ts";
import { apText } from "./test-support/form-ap-text.ts";
import { FIELD, formDoc } from "./test-support/form-docs.ts";
import { rasterPage, diffPixels } from "./test-support/pdfjs-raster.ts";

test("GC16 ①: 채운 값이 없으면 원본 바이트(identity)", async () => {
  const { sources, state } = await formState(await formDoc({}), {});
  const out = await buildDocument(sources, state, { now: new Date(0) });
  assert.equal(out.identity, true);
});

test("④: 바꾸지 않은 칸(모양이 심어진 helv)의 /AP·/DA·/V 는 그대로(M4)", async () => {
  const bytes = await formDoc({});
  const before = await widgetSnapshot(bytes, FIELD.helv);
  assert.match(before.ap, /AP-HELV/); // 심은 모양이 스냅숏에 든다 — 빈 /AP 비교가 아니다
  const out = await saveFilled(bytes, { [FIELD.single]: { kind: "text", text: "홍길동" } });
  assert.deepEqual(await widgetSnapshot(out.bytes, FIELD.helv), before);
});

test("⑤: 칸 밖 픽셀은 같다", async () => {
  const bytes = await formDoc({});
  const out = await saveFilled(bytes, { [FIELD.single]: { kind: "text", text: "홍길동" } });
  const a = await rasterPage(bytes, 1), b = await rasterPage(out.bytes, 1);
  const inside = out.rectsPx(1, 1); // 쪽 1 위젯 사각형(픽셀, 2px 여유)
  assert.equal(diffPixels(a, b, (x, y) => inside.some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1)), 0);
});

test("⑦: 혼합 XFA — 채우면 /XFA 를 빼고 form-xfa-removed, 채우지 않으면(쪽 회전만) 남긴다", async () => {
  const bytes = await formDoc({ xfa: true });
  const filled = await saveFilled(bytes, { [FIELD.helv]: { kind: "text", text: "a" } });
  assert.ok(filled.notices.includes("form-xfa-removed"));
  assert.equal(await filled.hasXfa(), false);
  const rotated = await saveFilled(bytes, {}, { rotate: true });
  assert.equal(await rotated.hasXfa(), true);
});

test("D25·GC17: 목록에 없는 값은 skipped 로 센다", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.combo]: { kind: "choice", values: ["XXX"] } }, { raw: true });
  assert.equal(out.detail.forms?.skipped, 1);
});

test("C2: /Parent 가 깨진 칸에 값이 들어와도(raw) 저장은 끝나고 그 칸만 skipped, 다른 칸은 채워진다", async () => {
  for (const spec of [{ cycle: true }, { orphan: true }]) {
    const out = await saveFilled(await formDoc(spec), { [FIELD.single]: { kind: "text", text: "a" }, [FIELD.helv]: { kind: "text", text: "b" } }, { raw: true });
    assert.equal(out.detail.forms?.skipped, 1, JSON.stringify(spec));
    assert.equal(out.detail.forms?.filled, 1);
  }
});

test("I5: 스크립트 줄은 채운 칸이 있을 때 문서의 스크립트 칸 수", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.helv]: { kind: "text", text: "b" } });
  assert.equal(out.detail.forms?.scripted, 1); // total 칸 하나
});

test("M8: 암호 걸린 양식 문서 — 열어 한글을 채우고 같은 암호로 저장, 다시 열어 모양 글이 같다", async () => {
  const out = await saveFilled(await formDoc({}), { [FIELD.single]: { kind: "text", text: "홍길동" } }, { password: true });
  assert.ok(out.notices.includes("entered-password-applied")); // 다시 잠갔다
  assert.equal(await apText(out.reloaded, FIELD.single), "홍길동");
});

test("고침 M1: 같은 이름의 끝 칸 둘(D28)·순수 XFA(/NeedsRendering) 칸에 값이 들어와도(raw) 채우지 않고 skipped 로 센다", async () => {
  const dup = await saveFilled(await formDoc({ duplicate: true }), { [FIELD.helv]: { kind: "text", text: "a" } }, { raw: true });
  assert.equal(dup.detail.forms?.skipped, 1);
  assert.equal(dup.detail.forms?.filled, 0);
  const pure = await saveFilled(await formDoc({ dynamicXfa: true }), { [FIELD.helv]: { kind: "text", text: "a" } }, { raw: true });
  assert.equal(pure.detail.forms?.skipped, 1);
  assert.equal(pure.detail.forms?.filled, 0);
  assert.equal(pure.notices.includes("form-xfa-removed"), false);
});
