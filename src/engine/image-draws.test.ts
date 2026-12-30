// 쪽의 그림 그리기 목록(5단계 A 과제 2 — 계획 D2·D6·D9, 개정 1 D2′·D6′·D9′) 시험. buildSynthetic 문서의 쪽 자원·내용 바이트로 listImageDraws 를 부른다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFRef, PDFStream, type PDFDocument } from "@cantoo/pdf-lib";
import type { ImageDrawInfo } from "../core/image-draw-info.ts";
import { IMAGE_DRAWS_LIMIT } from "../core/image-edit-limits.ts";
import { pageResources } from "./build-resource-graph.ts";
import { ContentSyntaxError } from "./content-tokens.ts";
import { ClipDepthError } from "./image-draw-clip.ts";
import { listImageDraws } from "./image-draws.ts";
import { Q_DEPTH_LIMIT } from "./line-limits.ts";
import { imagePrint } from "./line-print.ts";
import { readPageContent } from "./page-content.ts";
import { buildSynthetic, type SyntheticSpec } from "./test-support/synthetic-pdf.ts";

const IMG = { kind: "image" } as const;

/** 쪽 하나짜리 문서(그림 Im0·Im1)를 만들고, 손본 뒤 목록을 낸다 */
async function listOf(content: string, tweak?: (doc: PDFDocument) => void, spec: Partial<SyntheticSpec> = {}) {
  const doc = await buildSynthetic({ pages: [{ content, uses: ["Im0", "Im1"] }], xobjects: { Im0: IMG, Im1: IMG }, ...spec });
  tweak?.(doc);
  const leaf = doc.getPage(0).node;
  return listImageDraws(doc.context, readPageContent(doc.context, leaf)!.bytes, pageResources(doc.context, leaf));
}
async function drawsOf(content: string, tweak?: (doc: PDFDocument) => void, spec: Partial<SyntheticSpec> = {}): Promise<ImageDrawInfo[]> {
  const r = await listOf(content, tweak, spec);
  assert.notEqual(r, "too-many");
  return r as ImageDrawInfo[];
}
/** 쪽 자원의 XObject 사전 */
const xobjects = (doc: PDFDocument): PDFDict => (doc.getPage(0).node.lookup(PDFName.of("Resources"), PDFDict)).lookup(PDFName.of("XObject"), PDFDict);
/** 이름이 가리키는 그림 스트림의 사전을 손본다 */
const imageDict = (doc: PDFDocument, name: string): PDFDict => (doc.context.lookup(xobjects(doc).get(PDFName.of(name))) as PDFStream).dict;
/** 쪽 자원에 ExtGState 를 넣는다 */
function addGs(doc: PDFDocument, entries: Record<string, Record<string, unknown>>): void {
  const res = doc.getPage(0).node.lookup(PDFName.of("Resources"), PDFDict);
  res.set(PDFName.of("ExtGState"), doc.context.obj(entries as never));
}

test("그림 하나: 순번·이름·CTM·클립 없음·자유 변환·크기·필터·참조", async () => {
  const [d, ...rest] = await drawsOf("q 50 0 0 30 10 20 cm /Im0 Do Q");
  assert.equal(rest.length, 0);
  assert.equal(d!.draw, 0);
  assert.equal(d!.name, "Im0");
  assert.deepEqual(d!.ctm, [50, 0, 0, 30, 10, 20]);
  assert.deepEqual(d!.clip, { kind: "none" });
  assert.deepEqual(d!.abilities, { transform: "free", remove: true, replace: true });
  assert.equal(d!.width, 1);
  assert.equal(d!.height, 1);
  assert.equal(d!.filter, null);
  assert.equal(d!.mask, "none");
  assert.match(d!.ref!, /^\d+ \d+$/);
  assert.equal(d!.print, imagePrint("Im0", d!.ref!, [50, 0, 0, 30, 10, 20]));
});

test("폼 Do·인라인 그림은 세지 않고 폼 안으로 들어가지 않는다", async () => {
  const content = "/Fm0 Do q BI /W 1 /H 1 /BPC 8 /CS /G ID x EI Q q 10 0 0 10 0 0 cm /Im0 Do Q q 20 0 0 20 0 0 cm /Im1 Do Q";
  const draws = await drawsOf(content, undefined, {
    pages: [{ content, uses: ["Im0", "Im1", "Fm0"] }],
    xobjects: { Im0: IMG, Im1: IMG, Fm0: { kind: "form", content: "q 5 0 0 5 0 0 cm /Im0 Do Q", uses: ["Im0"] } },
  });
  assert.deepEqual(draws.map((d) => [d.draw, d.name]), [[0, "Im0"], [1, "Im1"]]);
});

test("클립이 그림을 다 감싸면 rect·inside-clip", async () => {
  const [d] = await drawsOf("q 0 0 100 100 re W n 50 0 0 30 10 20 cm /Im0 Do Q");
  assert.deepEqual(d!.clip, { kind: "rect", box: [0, 0, 100, 100] });
  assert.deepEqual(d!.abilities, { transform: "inside-clip", remove: true, replace: true });
});

test("클립이 그림을 일부 자르면 transform none·partial-clip", async () => {
  const [d] = await drawsOf("q 0 0 40 40 re W n 50 0 0 30 10 20 cm /Im0 Do Q");
  assert.deepEqual(d!.clip, { kind: "rect", box: [0, 0, 40, 40] });
  assert.deepEqual(d!.abilities, { transform: "none", remove: true, replace: true, why: "partial-clip" });
});

test("둥근 클립 → complex-clip, 기울임 → move-only, 기울임 + 감싼 사각 클립 → move-only", async () => {
  const [round] = await drawsOf("q 0 0 m 100 0 l 100 100 100 100 0 100 c h W n 50 0 0 30 10 20 cm /Im0 Do Q");
  assert.deepEqual(round!.clip, { kind: "complex" });
  assert.deepEqual(round!.abilities, { transform: "none", remove: true, replace: true, why: "complex-clip" });
  const [skew] = await drawsOf("q 30 10 0 30 0 0 cm /Im0 Do Q");
  assert.deepEqual(skew!.abilities, { transform: "move-only", remove: true, replace: true, why: "skew" });
  const [both] = await drawsOf("q 0 0 100 100 re W n 30 10 0 30 0 0 cm /Im0 Do Q");
  assert.equal(both!.clip.kind, "rect");
  assert.deepEqual(both!.abilities, { transform: "move-only", remove: true, replace: true, why: "skew" });
});

test("/ImageMask 그림은 갈 수 없다(변환은 자유), mask 갈래", async () => {
  const [d] = await drawsOf("q 50 0 0 30 10 20 cm /Im0 Do Q", (doc) => imageDict(doc, "Im0").set(PDFName.of("ImageMask"), doc.context.obj(true)));
  assert.deepEqual(d!.abilities, { transform: "free", remove: true, replace: false, why: "image-mask" });
  assert.equal(d!.mask, "image-mask");
  const [s, m] = await drawsOf("/Im0 Do /Im1 Do", (doc) => {
    imageDict(doc, "Im0").set(PDFName.of("SMask"), doc.context.register(doc.context.stream(Uint8Array.of(0), {})));
    imageDict(doc, "Im1").set(PDFName.of("Mask"), doc.context.obj([0, 1]));
  });
  assert.equal(s!.mask, "smask");
  assert.equal(m!.mask, "mask");
});

test("퇴화 행렬·읽지 못한 cm → transform none·replace false·degenerate", async () => {
  const [flat] = await drawsOf("q 50 0 100 0 0 0 cm /Im0 Do Q");
  assert.deepEqual(flat!.abilities, { transform: "none", remove: true, replace: false, why: "degenerate" });
  const [bad, after] = await drawsOf("q 1 2 cm /Im0 Do Q q 10 0 0 10 0 0 cm /Im1 Do Q");
  assert.deepEqual(bad!.abilities, { transform: "none", remove: true, replace: false, why: "degenerate" });
  assert.deepEqual(after!.abilities, { transform: "free", remove: true, replace: true }); // Q 가 모름을 되돌린다
});

// 최종 검토 M2: 유한한 수 둘을 곱해 넘친 CTM(Infinity·NaN)은 "모름"으로 본다 — 축 정렬로 보아 free·replace 를 내면 옮기거나 갈 때 엔진 내부 오류가 난다
test("계산이 넘친 CTM(유한한 cm 을 곱해 Infinity)은 모름 — transform none·replace false·degenerate, Q 뒤는 다시 안다", async () => {
  const big = `1${"0".repeat(200)}`;
  const [over, after] = await drawsOf(`q ${big} 0 0 1 0 0 cm ${big} 0 0 1 0 0 cm /Im0 Do Q q 10 0 0 10 0 0 cm /Im1 Do Q`);
  assert.deepEqual(over!.abilities, { transform: "none", remove: true, replace: false, why: "degenerate" });
  assert.ok(over!.ctm.every((v) => Number.isFinite(v)), JSON.stringify(over!.ctm));
  assert.deepEqual(after!.abilities, { transform: "free", remove: true, replace: true });
});

test("소프트 마스크 ExtGState 뒤 그림은 transform none·soft-mask, /SMask /None 이면 풀린다", async () => {
  const draws = await drawsOf("q /G1 gs 50 0 0 30 10 20 cm /Im0 Do /G2 gs /Im1 Do Q /Im0 Do", (doc) =>
    addGs(doc, { G1: { SMask: { S: "Alpha", G: doc.context.register(doc.context.stream(Uint8Array.of(0), {})) } }, G2: { SMask: "None" } }));
  assert.deepEqual(draws[0]!.abilities, { transform: "none", remove: true, replace: true, why: "soft-mask" });
  assert.deepEqual(draws[1]!.abilities, { transform: "free", remove: true, replace: true });
  assert.deepEqual(draws[2]!.abilities, { transform: "free", remove: true, replace: true });
});

test("BT 안의 Do 는 transform none·replace false·in-text(지우기만 된다 — 과제 3 조정자 판정)", async () => {
  const [d] = await drawsOf("q 50 0 0 30 10 20 cm BT /Im0 Do ET Q");
  assert.deepEqual(d!.abilities, { transform: "none", remove: true, replace: false, why: "in-text" });
});

test("이름은 마지막 피연산자: #xx 이름과 붙여 쓴 cm/Im0, 이름이 아니면 목록에 넣지 않는다", async () => {
  const [esc] = await drawsOf("/Im#5f0 Do", undefined, { pages: [{ content: "/Im#5f0 Do", uses: ["Im_0"] }], xobjects: { Im_0: IMG } });
  assert.equal(esc!.name, "Im_0");
  const glued = await drawsOf("q 50 0 0 30 10 20 cm/Im0 Do Q");
  assert.deepEqual(glued.map((d) => [d.name, d.ctm]), [["Im0", [50, 0, 0, 30, 10, 20]]]);
  const skipped = await drawsOf("1 Do /Im0 1 Do /Nope Do /Im1 Do");
  assert.deepEqual(skipped.map((d) => [d.draw, d.name]), [[0, "Im1"]]);
});

test("직접 그림 객체는 ref null, /Filter 배열은 첫 이름", async () => {
  const [d] = await drawsOf("/Im0 Do", (doc) => {
    const s = doc.context.lookup(xobjects(doc).get(PDFName.of("Im0"))) as PDFStream;
    s.dict.set(PDFName.of("Filter"), doc.context.obj(["FlateDecode", "DCTDecode"]));
    xobjects(doc).set(PDFName.of("Im0"), s);
  });
  assert.equal(d!.ref, null);
  assert.equal(d!.filter, "FlateDecode");
  assert.equal(d!.print, imagePrint("Im0", "direct", [1, 0, 0, 1, 0, 0]));
});

test("간접 그림의 ref 는 'N G'", async () => {
  let tag = "";
  const [d] = await drawsOf("/Im0 Do", (doc) => {
    const r = xobjects(doc).get(PDFName.of("Im0")) as PDFRef;
    tag = `${r.objectNumber} ${r.generationNumber}`;
  });
  assert.equal(d!.ref, tag);
});

test("지문: 같은 입력이면 같고 CTM 이 0.01pt 넘게 다르면 다르다", () => {
  const m = [50, 0, 0, 30, 10, 20] as const;
  assert.equal(imagePrint("Im0", "5 0", m), imagePrint("Im0", "5 0", [50, 0, 0, 30, 10.001, 20]));
  assert.notEqual(imagePrint("Im0", "5 0", m), imagePrint("Im0", "5 0", [50, 0, 0, 30, 10.02, 20]));
  assert.notEqual(imagePrint("Im0", "5 0", m), imagePrint("Im1", "5 0", m));
  assert.notEqual(imagePrint("Im0", "5 0", m), imagePrint("Im0", "6 0", m));
  assert.match(imagePrint("Im0", "5 0", m), /^[0-9a-f]{16}$/);
});

test("그리기가 IMAGE_DRAWS_LIMIT 를 넘으면 too-many", async () => {
  assert.equal(await listOf("/Im0 Do ".repeat(IMAGE_DRAWS_LIMIT + 1)), "too-many");
  const at = await listOf("/Im0 Do ".repeat(IMAGE_DRAWS_LIMIT));
  assert.equal((at as ImageDrawInfo[]).length, IMAGE_DRAWS_LIMIT);
});

test("깨진 내용·깊은 q 는 모은 것을 내지 않고 던진다", async () => {
  await assert.rejects(listOf("/Im0 Do (unclosed"), ContentSyntaxError);
  await assert.rejects(listOf(`/Im0 Do ${"q ".repeat(Q_DEPTH_LIMIT + 1)}`), ClipDepthError);
});
