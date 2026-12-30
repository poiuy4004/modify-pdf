// 5단계 B3 최종 고침(엔진 I2): 대조 일 예산을 다 쓰면 그 뒤 쪽 글은 unreadPages, 출처는 limited 로 센다(0 으로 세지 않는다 — GC17·GC18).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFDocument } from "@cantoo/pdf-lib";
import { buildTermIndex } from "../core/remnant-match.ts";
import { SourceTally } from "./remnant-place.ts";
import { searchRemnants } from "./remnant-search.ts";
import { remnantDoc } from "./test-support/remnant-docs.ts";
import { nodeCMaps } from "./test-support/line-docs.ts";

const room = () => ({ left: 100, taken: new Set<string>() });

test("예산을 다 쓰면 그 쪽과 뒤 쪽은 unreadPages — 넉넉하면 0", async () => {
  const doc = await remnantDoc([["KIM7731 one"], ["KIM7731 two"], ["KIM7731 three"]]);
  const input = {
    pdf: doc, kept: doc.getPages().map((p) => p.ref), order: ["a:0", "a:1", "a:2"], terms: ["kim7731"], termsDropped: 0, unmapped: 0,
    goneImages: new Set<never>(), roomOn: room, loadCMap: nodeCMaps,
  };
  const ok = await searchRemnants(input, async () => {});
  assert.deepEqual([ok.report.unreadPages, ok.report.text.length], [0, 3]);
  const tight = await searchRemnants({ ...input, matchWork: 7 }, async () => {}); // 첫 쪽의 첫 대조 한 번(7)만
  assert.deepEqual([tight.report.unreadPages, tight.report.text.length], [2, 1]);
});

test("SourceTally: 예산을 다 쓴 색인이면 limited(걸린 셈은 하한으로 남는다)", async () => {
  const index = buildTermIndex(["kim7731"], 7);
  const t = new SourceTally("info", index);
  const owner = PDFDict.withContext((await PDFDocument.create()).context);
  assert.equal(t.add({ source: "info", owner, key: "Author" }, "KIM7731 KIM7731"), 1);
  assert.equal(t.result().limited, true);
  assert.equal(t.add({ source: "info", owner, key: "Title" }, "KIM7731"), 0);
});

test("결과 쪽 수와 쪽 차례가 다르면 닫힌 실패(내부 오류 — 최종 고침 M5, redact-find-pages 와 같다)", async () => {
  const doc = await remnantDoc([["KIM7731"], ["x"]]);
  const input = {
    pdf: doc, kept: doc.getPages().map((p) => p.ref), order: ["a:0"], terms: ["kim7731"], termsDropped: 0, unmapped: 0,
    goneImages: new Set<never>(), roomOn: room, loadCMap: nodeCMaps,
  };
  await assert.rejects(searchRemnants(input, async () => {}), (e: Error) => (e as { code?: string }).code === "internal");
});
