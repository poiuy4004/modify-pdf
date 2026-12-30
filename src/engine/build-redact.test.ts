// 가리기를 저장에 쓰기(5단계 B1 과제 6a — 계획 D4·D10′·D16·D17, 개정 1 I2·I5·M1, 약속 16-①·④·17).
// 세션에 문서를 열고 적용된 영역을 단 상태로 build 요청을 보낸 뒤 결과를 pdf-lib·PDF.js 로 다시 읽는다. 시험 번호는 과제 6 본문의 번호.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName, PDFNumber } from "@cantoo/pdf-lib";
import type { Matrix } from "../core/coords.ts";
import { putImageEdit } from "../core/image-edits.ts";
import { putLineEdit } from "../core/line-edits.ts";
import { rotatePages } from "../core/page-ops.ts";
import { bytesOf, drawsIn, imageSession } from "./test-support/image-session.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { readPage, textOf } from "./test-support/line-docs.ts";
import { image, jpegOf } from "./test-support/object-docs.ts";
import { fontPayload } from "./test-support/fonts.ts";
import { drawPage, withObjects } from "./test-support/preview-docs.ts";
import { pdfjsStrings } from "./test-support/pdfjs-strings.ts";
import { near as nearColor } from "./test-support/pdfjs-raster.ts";
import { readPageContent } from "./page-content.ts";
import { textObj } from "./test-support/text-docs.ts";
import { AREA_A, TEXT, addRawXObject, errorOf, imageDoc, redactDoc, redactSession, reopen, withArea } from "./test-support/redact-docs.ts";

const BLACK = [0, 0, 0] as const;

/** 결과 쪽 i 의 글자(글·원점) */
async function glyphsOf(bytes: Uint8Array, i = 0, password?: string): Promise<{ text: string | null; x: number; y: number }[]> {
  const read = await readPage(await reopen(bytes, password), i);
  assert.ok(read !== null);
  return read.glyphs.map((g) => ({ text: g.text, x: g.x, y: g.y }));
}

async function contentText(bytes: Uint8Array, i = 0, password?: string): Promise<string> {
  const pdf = await reopen(bytes, password);
  return textOf(readPageContent(pdf.context, pdf.getPage(i).node)!.bytes);
}

/** 시험 2·10 의 단언: A 가 빠지고 X·B 원점 그대로, 옛 스트림이 남지 않고, PDF.js 글에 없고, 영역 가운데가 검정 */
async function assertARemoved(out: Uint8Array, password?: string): Promise<void> {
  assert.deepEqual(await glyphsOf(out, 0, password), [{ text: "X", x: 100, y: 600 }, { text: "B", x: 120, y: 600 }]);
  assert.equal(await appearsAnywhere(out, "(XAB)", password), false, "가린 글자가 든 옛 내용 스트림이 남았다");
  const text = (await pdfjsStrings(out, password)).pages[0]!.text;
  assert.equal(text.includes("A"), false, text);
  assert.ok(text.includes("X") && text.includes("B"), text);
  const px = (await drawPage(out, 1, password === undefined ? {} : { password })).at(115, 607);
  assert.ok(nearColor(px, BLACK), `영역 가운데 화소 ${px.join()}`);
}

test("1: 적용하지 않은 영역만 있으면 바이트가 영역 없는 상태와 같다(원본 그대로·다시 쓰기 모두)", async () => {
  const t = await redactSession(await redactDoc([TEXT]));
  const plain = bytesOf(await t.build(t.state));
  assert.deepEqual(bytesOf(await t.build(withArea(t.state, "a:0", AREA_A, false))), plain);
  const rotated = rotatePages(t.state, ["a:0"], 90);
  assert.deepEqual(bytesOf(await t.build(withArea(rotated, "a:0", AREA_A, false))), bytesOf(await t.build(rotated)));
});

test("2: 글자 하나 영역 적용 → 그 글자만 빠지고 다른 글자 원점 그대로, 검은 상자", async () => {
  const t = await redactSession(await redactDoc([TEXT]));
  await assertARemoved(bytesOf(await t.build(withArea(t.state, "a:0", AREA_A))));
});

test("6: 3단계 글상자가 영역에 걸치면 그 글자가 빠지고, 반만 걸친 3단계 그림은 통째로 지운다", async () => {
  const t = await redactSession(await redactDoc([TEXT]));
  let s = withObjects(t.state, { "a:0": [textObj("HIDE", { frame: { cx: 300, cy: 300, w: 200, h: 60, angle: 0 } }), image("img1", { cx: 400, cy: 500, w: 40, h: 40 })] });
  const assets = [{ img1: jpegOf("#ff0000") }, fontPayload("sans-400")] as const;
  const base = bytesOf(await t.build(s, ...assets));
  assert.equal((await drawsIn(base, 0)).length, 1, "영역 없이는 새 그림이 그려진다");
  assert.ok((await pdfjsStrings(base)).pages[0]!.text.includes("HIDE"));
  s = withArea(withArea(s, "a:0", [190, 260, 410, 340]), "a:0", [400, 470, 450, 530]);
  const out = bytesOf(await t.build(s, ...assets));
  const text = (await pdfjsStrings(out)).pages[0]!.text;
  assert.equal(/[HIDE]/.test(text.replace(/X|B/g, "")), false, text);
  assert.deepEqual(await drawsIn(out, 0), [], "반만 걸친 새 그림이 남았다");
});

test("I2: 넘치는 Q 가 많은 원본 + 3단계 그림이 반만 걸침 → 막지 않고 지운다(ownStart = 꼬리 스트림 시작)", async () => {
  const t = await redactSession(await redactDoc([`${"Q ".repeat(40)}${TEXT}`]));
  const objects = withObjects(t.state, { "a:0": [image("img1", { cx: 400, cy: 500, w: 40, h: 40 })] });
  assert.equal((await drawsIn(bytesOf(await t.build(objects, { img1: jpegOf("#ff0000") })), 0)).length, 1);
  const out = bytesOf(await t.build(withArea(objects, "a:0", [400, 470, 450, 530]), { img1: jpegOf("#ff0000") }));
  assert.deepEqual(await drawsIn(out, 0), []);
});

test("7: 4단계 줄 편집이 고친 줄이 영역에 걸치면 고친 글자가 빠진다", async () => {
  const t = await redactSession(await redactDoc([TEXT]));
  const edited = putLineEdit(t.state, "a:0", await t.edit(0, 0, "BAX")); // 찍힌 글자만 쓴 편집(새 글자 없음)
  assert.deepEqual((await glyphsOf(bytesOf(await t.build(edited)))).map((g) => g.text), ["B", "A", "X"]);
  const out = bytesOf(await t.build(withArea(edited, "a:0", [95, 590, 140, 625])));
  assert.deepEqual(await glyphsOf(out), []);
  assert.equal((await pdfjsStrings(out)).pages[0]!.text.trim(), "");
});

test("8: A 의 그림 편집으로 옮긴 그림이 영역을 다 덮게 되면 지운다", async () => {
  const t = await imageSession(await imageDoc([["0 g", "q 50 0 0 30 10 20 cm /Im0 Do Q"]]));
  const move: Matrix = [1, 0, 0, 1, 100, 100]; // [10,20,60,50] → [110,120,160,150]
  const edited = putImageEdit(t.state, "a:0", await t.editOf(0, 0, { delta: move }));
  assert.equal((await drawsIn(bytesOf(await t.build(edited)), 0)).length, 1);
  const out = bytesOf(await t.build(withArea(edited, "a:0", [100, 110, 170, 160])));
  assert.deepEqual(await drawsIn(out, 0), []);
});

// 5단계 B2 과제 8b(D34): 폼 모드를 켜 폼 그리기에 걸친 영역은 이제 막히지 않는다(폼 사본). 막힘(D17)의 빌드 시험이 사라지지 않게
// 여전히 막히는 /Subtype 없는 XObject 겹침(D16)으로 픽스처를 바꿨다 — 기대(redact-blocked·쪽·영역 id·까닭 form)는 그대로
test("9: 적용된 영역이 /Subtype 없는 XObject 그리기에 걸쳐 막히면 redact-blocked 로 거절(쪽·영역 id·까닭)", async () => {
  const bytes = await redactDoc([`${TEXT} q 1 0 0 1 300 300 cm /Fm0 Do Q`], (doc) => addRawXObject(doc, 0, "0 0 50 50 re f", [0, 0, 50, 50]));
  const t = await redactSession(bytes);
  const e = errorOf(await t.build(withArea(withArea(t.state, "a:0", AREA_A), "a:0", [310, 310, 320, 320])));
  assert.equal(e.code, "redact-blocked");
  assert.deepEqual(e.redact, { pages: [{ page: "a:0", areas: [{ id: 2, reason: "form" }] }] });
});

test("10: 암호 문서 → 같은 암호로 열리고 2 의 단언이 성립", async () => {
  const plain = await reopen(await redactDoc([TEXT]));
  plain.encrypt({ userPassword: "pw-1234", ownerPassword: "owner-9" });
  const t = await redactSession(await plain.save({ rewrite: true, useObjectStreams: false }), "pw-1234");
  const out = bytesOf(await t.build(withArea(t.state, "a:0", AREA_A)));
  await assert.rejects(reopen(out));
  await assertARemoved(out, "pw-1234");
});

test("M1: UserUnit 2·상자 원점 (50,50) 쪽 — 영역은 상자 원점만 더하고 UserUnit 을 곱하지 않는다", async () => {
  const bytes = await redactDoc([TEXT], (doc, ctx) => {
    const leaf = doc.getPage(0).node;
    leaf.set(PDFName.of("UserUnit"), PDFNumber.of(2));
    leaf.set(PDFName.of("CropBox"), ctx.obj([50, 50, 612, 792]));
  });
  const t = await redactSession(bytes);
  const out = bytesOf(await t.build(withArea(t.state, "a:0", [61, 540, 69, 575])));
  assert.deepEqual((await glyphsOf(out)).map((g) => g.text), ["X", "B"]);
  assert.ok((await contentText(out)).includes("q 0 g 111 590 8 35 re f Q"), await contentText(out));
});
