// 경로 사각형 판별의 경계 사례(5단계 D 과제 16 고침 2 — 검토 m1·m2): 실제 훑기(scanPage)의 paint 항목 rect 로 본다.
import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "@cantoo/pdf-lib";
import { scanPage, type ScanItem } from "./redact-scan.ts";

/** 내용 하나를 훑어 첫 칠하기 항목의 rect */
async function rectOf(content: string): Promise<boolean> {
  const ctx = (await PDFDocument.create()).context;
  const items = scanPage(ctx, Uint8Array.from(content, (c) => c.charCodeAt(0)), undefined);
  assert.notEqual(items, "unreadable");
  const p = (items as readonly ScanItem[]).find((it) => it.kind === "paint");
  assert.ok(p !== undefined && p.kind === "paint", content);
  return p.rect;
}

test("m2: 음수 폭·높이의 re, 90° 돌린 CTM 의 re, 닫는 점을 다시 적은 네 점 경로는 축 정렬 사각형", async () => {
  assert.equal(await rectOf("380 750 -300 -150 re f"), true);
  assert.equal(await rectOf("q 0 1 -1 0 500 100 cm 0 0 300 150 re f Q"), true);
  assert.equal(await rectOf("80 600 m 380 600 l 380 750 l 80 750 l 80 600 l h f"), true);
});

test("m2: 넓이 0 인 re·30° 돌린 CTM 의 re 는 사각형이 아니다", async () => {
  assert.equal(await rectOf("80 600 300 0 re f"), false);
  assert.equal(await rectOf("q 0.866 0.5 -0.5 0.866 300 400 cm 0 0 300 150 re f Q"), false);
});

test("m1: h 로 닫힌 하위 경로 뒤의 l 은 새 하위 경로 — 닫힌 삼각형 + 가시는 사각형이 아니다(re 뒤의 l 도 같다)", async () => {
  assert.equal(await rectOf("80 600 m 380 600 l 380 750 l h 80 750 l 80 600 l f"), false);
  assert.equal(await rectOf("80 600 300 150 re 80 600 l f"), false);
  assert.equal(await rectOf("80 600 m 380 600 l 380 750 l 80 750 l h f"), true, "닫기만 하면 그대로 사각형");
});
