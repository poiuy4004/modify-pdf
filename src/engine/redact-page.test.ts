// 한 쪽의 가리기 계획(5단계 B1 과제 5 — 계획 D9~D13·D26, 개정 1 I5·C1·D29·M6·M7·M11) 시험.
// 합성 쪽(200×200, 상자 원점 0 — 사용자 공간 = 쪽 공간)에 글·그림·폼·도형·주석·대체 글을 두고, 계획을 세운 뒤 패치를 적용해 다시 읽어 확인한다.
// 글꼴 F1 은 폭 500(10pt 에서 5pt). `BT /F1 10 Tf 100 140 Td (XAB) Tj ET` 의 X·A·B 는 x 100~105·105~110·110~115, 세로 약 137.5~150.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFName, type PDFArray, type PDFContext, type PDFDict, type PDFRef } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { emptyCounts, emptyPageFacts, emptyWhole, redactAreaReport, type RedactCounts } from "../core/redact-report.ts";
import { pageResources } from "./build-resource-graph.ts";
import { createFontReader } from "./line-font.ts";
import { readGlyphs } from "./line-glyphs.ts";
import { applyPatches } from "./line-patch.ts";
import { resourceView } from "./line-resources.ts";
import { readPageContent } from "./page-content.ts";
import { collect, planPageRedaction, type RedactArea, type RedactPageInput, type RedactPagePlan } from "./redact-page.ts";
import { sourceKey, type DecodeBook } from "./redact-image-plan.ts";
import type { ImageOutcome } from "./redact-image-store.ts";
import { redactNeeds } from "./redact-survey.ts";
import type { AreaWork, PageFacts } from "./redact-page-judge.ts";
import { scanPage, type ScanItem } from "./redact-scan.ts";
import { nodeCMaps, simpleFont } from "./test-support/line-docs.ts";
import type { PdfLiteral } from "./test-support/synthetic-pdf.ts";
import { buildSynthetic } from "./test-support/synthetic-pdf.ts";
import { NO_REMOVED } from "./redact-removed-runs.ts";

interface AnnotSpec { readonly rect?: readonly number[]; readonly flags?: number; readonly direct?: boolean }
interface PageSpec {
  readonly annots?: readonly AnnotSpec[];
  readonly properties?: Record<string, PdfLiteral>;
  readonly patterns?: Record<string, PdfLiteral>;
  /** 3단계 덧붙임이 시작하는 글 조각(없으면 content.length) */
  readonly ownFrom?: string;
  readonly rotation?: number;
  /** 폼 Fm0 의 내용(기본 "0 0 5 5 re f") */
  readonly formContent?: string;
  /** 자원 없는 폼 Fm1(내용) — 있으면 쪽 자원 /XObject 에 Fm1 로 넣는다 */
  readonly bareForm?: string;
  /** 쪽 자원을 더 손본다 */
  readonly tweak?: (ctx: PDFContext, resources: PDFDict) => void;
  /** 풀기 책(5단계 B2 과제 6a — 주지 않으면 빈 책). im = 쪽 자원의 Im0 ref */
  readonly book?: (input: RedactPageInput, im: PDFRef) => DecodeBook;
}

const TEXT = "BT /F1 10 Tf 100 140 Td (XAB) Tj ET";
const IMAGE = "q 24 0 0 30 108 100 cm /Im0 Do Q"; // [108, 100, 132, 130]
const textOf = (u: Uint8Array): string => new TextDecoder("latin1").decode(u);

/** 쪽을 만들고 계획을 세운다. 적용한 내용을 다시 읽는 도우미도 함께 준다 */
async function plan(content: string, areas: readonly RedactArea[], spec: PageSpec = {}) {
  const doc = await buildSynthetic({
    pages: [{ content, uses: ["Im0", "Fm0", ...(spec.bareForm === undefined ? [] : ["Fm1"])] }],
    xobjects: {
      Im0: { kind: "image" },
      Fm0: { kind: "form", content: spec.formContent ?? "0 0 5 5 re f" },
      ...(spec.bareForm === undefined ? {} : { Fm1: { kind: "form" as const, content: spec.bareForm, noResources: true } }),
    },
  });
  const ctx = doc.context;
  const leaf = doc.getPage(0).node;
  const resources = pageResources(ctx, leaf)!;
  resources.set(PDFName.of("Font"), ctx.obj({ F1: simpleFont(ctx) }));
  if (spec.properties !== undefined) resources.set(PDFName.of("Properties"), ctx.obj(spec.properties));
  if (spec.patterns !== undefined) resources.set(PDFName.of("Pattern"), ctx.obj(spec.patterns));
  spec.tweak?.(ctx, resources);
  const refs: PDFRef[] = [];
  if (spec.annots !== undefined) {
    const list = spec.annots.map((a) => {
      const dict = ctx.obj({ Type: "Annot", Subtype: "Link", ...(a.rect ? { Rect: [...a.rect] } : {}), ...(a.flags ? { F: a.flags } : {}) });
      if (a.direct) return dict;
      const ref = ctx.register(dict);
      refs.push(ref);
      return ref;
    });
    leaf.set(PDFName.of("Annots"), ctx.obj(list));
  }
  const bytes = readPageContent(ctx, leaf)!.bytes;
  const res = await resourceView(ctx, resources, createFontReader(ctx, nodeCMaps));
  const annots = leaf.lookup(PDFName.of("Annots")) as PDFArray | undefined;
  const ownStart = spec.ownFrom === undefined ? bytes.length : textOf(bytes).indexOf(spec.ownFrom);
  const input: RedactPageInput = { ctx, content: bytes, resources, res, annots, areas, ownStart, rotation: spec.rotation, target: 0 };
  const im = (resources.lookup(PDFName.of("XObject")) as PDFDict).get(PDFName.of("Im0")) as PDFRef;
  const result: RedactPagePlan = planPageRedaction(input, spec.book?.(input, im) ?? new Map());
  const after = applyPatches(bytes, result.patches);
  return {
    result,
    refs,
    after: textOf(after),
    /** 적용한 뒤 남은 글자 코드와 원점 */
    glyphs: () => readGlyphs(after, res)!.glyphs.map((g) => ({ c: String.fromCharCode(g.unit.code), x: g.x, y: g.y })),
    scan: (text = textOf(after)) => scanPage(ctx, Uint8Array.from(text, (c) => c.charCodeAt(0)), resources) as readonly ScanItem[],
  };
}
const counts = (part: Partial<RedactCounts>): RedactCounts => ({ ...emptyCounts(), ...part });
const OK: ImageOutcome = { ok: true, lossy: false, depthChanged: false, bytesBefore: 10, sampleBytes: 64 };
const HALF_IMAGE: RedactArea = { id: 1, rect: [112, 110, 150, 145] }; // 그림 [108, 100, 132, 130] 에 반만, 글자 B 에 걸친다
const xKey = (im: PDFRef): string => sourceKey({ kind: "xobject", ref: im });
/** redactNeeds 가 낸 출처를 모두 성공으로 둔 책 */
const allNeeds = (input: RedactPageInput): DecodeBook => new Map(redactNeeds(input).map((n) => [sourceKey(n.source), OK]));
const area = (id: number, rect: Box): RedactArea => ({ id, rect });
const areaOf = (r: RedactPagePlan, id: number) => r.report.areas.find((a) => a.id === id)!;
const kinds = (items: readonly ScanItem[], kind: ScanItem["kind"]) => items.filter((i) => i.kind === kind);

test("(1) 글자 둘·다 덮은 그림·안에 든 사각형·걸친 선·겹친 링크 → 지우고 셈한다", async () => {
  const content = `${TEXT} ${IMAGE} 110 60 10 10 re f 50 80 m 190 80 l S`;
  const p = await plan(content, [area(1, [106, 55, 140, 160])], { annots: [{ rect: [120, 120, 150, 150] }, { rect: [5, 5, 15, 15] }] });
  assert.equal(p.result.report.pageBlocked, null);
  assert.deepEqual(p.result.report.areas, [redactAreaReport(1, null, counts({ glyphs: 2, images: 1, shapes: 1, shapesCrossing: 1, annots: 1 }))]);
  assert.deepEqual(p.result.annots, [p.refs[0]]);
  assert.deepEqual(p.result.goneImageNames, ["Im0"]);
  assert.deepEqual(p.result.removedImageNames, ["Im0"]);
  assert.deepEqual(p.result.boxes, [[106, 55, 140, 160]]);
  assert.deepEqual(p.result.propertyRenames, []);
  assert.deepEqual(p.glyphs(), [{ c: "X", x: 100, y: 140 }]);
  const items = p.scan();
  assert.equal(kinds(items, "image").length, 0);
  assert.deepEqual(kinds(items, "paint").map((i) => (i as { op: string }).op), ["S"]); // 사각형 칠하기는 n
  assert.match(p.after, /110 60 10 10 re n 50 80 m/);
});

// 5단계 B2 과제 10(D34 스위치 지움): 옛 B1 의 image-partial 막음 대신 — 그림에 반만 걸친 영역도 막지 않고 그 영역의 글자·주석을 빼며 검은 상자를 그린다
test("(2) 원래 그림에 반만 걸친 영역 → 막지 않는다: 그림은 다시 쓰고 그 영역의 글자·주석도 빼며 검은 상자를 그린다", async () => {
  const content = `${TEXT} ${IMAGE}`;
  const p = await plan(content, [area(1, [112, 110, 150, 145])], { annots: [{ rect: [120, 120, 150, 150] }], book: (_, im) => new Map([[xKey(im), OK]]) });
  assert.deepEqual(p.result.report.areas, [redactAreaReport(1, null, counts({ glyphs: 1, imagesPartial: 1, annots: 1 }))]);
  assert.deepEqual(p.result.annots, [p.refs[0]]);
  assert.deepEqual(p.result.boxes, [[112, 110, 150, 145]]);
  assert.equal(p.result.rewrites.length, 1);
  assert.deepEqual(p.result.goneImageNames, ["Im0"]); // 다시 쓰는 그리기도 원래 이름을 떠난다
  assert.deepEqual(p.glyphs().map((g) => g.c), ["X", "A"]);
});

test("(3) 같은 그림이 3단계 덧붙임(ownStart 뒤)이면 걸쳐도 지우고 newImages 로 센다", async () => {
  const content = `${TEXT}\n${IMAGE}`;
  const p = await plan(content, [area(1, [112, 110, 150, 145])], { ownFrom: IMAGE });
  assert.deepEqual(areaOf(p.result, 1), redactAreaReport(1, null, counts({ glyphs: 1, newImages: 1 })));
  assert.equal(kinds(p.scan(), "image").length, 0);
  assert.deepEqual(p.result.goneImageNames, ["Im0"]);
  assert.deepEqual(p.glyphs().map((g) => g.c), ["X", "A"]);
});

// 5단계 B2 과제 10(D34 스위치 지움): 옛 B1 의 form(읽을 수 있는 폼 겹침)·inline-image 막음 대신 — 읽을 수 있는 폼은 사본 판정, 인라인 일부는 다시 쓴다.
// 읽지 못하는 XObject 의 form 막음은 (B2-15) 가 지킨다
test("(4) 읽을 수 있는 폼 Do 상자와 겹침·인라인 그림과 겹침 → 막지 않는다(인라인은 다시 씀), 아무것도 없는 영역도 그대로", async () => {
  const content = "q 0.1 0 0 0.1 20 20 cm /Fm0 Do Q q 10 0 0 10 60 20 cm BI /W 1 /H 1 /BPC 8 /CS /G ID x EI Q";
  // 폼 안 칠하기 [30, 30, 35, 35](폼 좌표 100~150 을 0.1 배) 가 영역 1 안에 든다
  const p = await plan(content, [area(1, [30, 30, 50, 50]), area(2, [65, 25, 80, 40]), area(3, [150, 10, 160, 15])], { book: allNeeds, formContent: "100 100 50 50 re f" });
  assert.deepEqual([1, 2, 3].map((id) => areaOf(p.result, id).reasons), [[], [], []]);
  // 고침 1(M6): 영역 1 은 폼 사본 계획 하나(그 호출 안 패치 하나)로 지우고, 쪽 내용 패치는 없다(폼 Do 이름 바꾸기·인라인 다시 쓰기는 쓰기 걸음 몫)
  assert.deepEqual(areaOf(p.result, 1).counts, counts({ shapes: 1 }));
  assert.deepEqual(p.result.forms.map((f) => [f.call, f.patches.length]), [[1, 1]]);
  assert.deepEqual(p.result.patches, []);
  assert.deepEqual(areaOf(p.result, 2).counts, counts({ imagesPartial: 1 }));
  assert.deepEqual(p.result.rewrites.map((r) => r.source.kind), ["inline"]);
  assert.deepEqual(p.result.boxes, [[30, 30, 50, 50], [65, 25, 80, 40], [150, 10, 160, 15]]);
});

// 5단계 B2 과제 10: 영역 A 를 막는 까닭을 옛 image-partial 에서 무늬 칠하기(pattern)로 바꿨다 — 지키는 성질(막힌 영역은 아무것도 지우지 않는다)은 같다
test("(5) 막힌 영역 A 와 안 막힌 영역 B 가 같은 글자에 걸침 → B 때문에 빠지고 A 는 막힘으로 보고", async () => {
  const p = await plan(`${TEXT} ${IMAGE} /Pattern cs /P1 scn 140 125 4 4 re f`, [area(1, [112, 110, 150, 145]), area(2, [111, 141, 114, 143])], { patterns: { P1: { PatternType: 1 } } });
  assert.equal(areaOf(p.result, 1).blocked, "pattern");
  assert.deepEqual(areaOf(p.result, 1).counts, emptyCounts());
  assert.deepEqual(areaOf(p.result, 2), redactAreaReport(2, null, counts({ glyphs: 1 })));
  assert.deepEqual(p.glyphs().map((g) => g.c), ["X", "A"]);
  assert.deepEqual(p.result.boxes, [[111, 141, 114, 143]]);
  assert.equal(kinds(p.scan(), "image").length, 1); // 그림은 남는다
});

test("(6) 대체 글: 인라인 /ActualText 를 빼고, 이름 속성은 새 이름 하나, /OC 이름 속성 안이면 그 영역을 막는다", async () => {
  const content = [
    "/Span <</ActualText (secret)>> BDC BT /F1 10 Tf 20 20 Td (S) Tj ET EMC",
    "/Span /P0 BDC BT /F1 10 Tf 60 20 Td (T) Tj ET EMC",
    "/OC /oc1 BDC BT /F1 10 Tf 100 20 Td (U) Tj ET EMC",
  ].join(" ");
  const properties = { P0: { Alt: "alt" }, oc1: { Type: "OCG", Name: "n", Alt: "q" } };
  const p = await plan(content, [area(1, [19, 19, 26, 26]), area(2, [59, 19, 66, 26]), area(3, [99, 19, 106, 26])], { properties });
  assert.deepEqual(areaOf(p.result, 1).counts, counts({ glyphs: 1, altTexts: 1 }));
  assert.deepEqual(areaOf(p.result, 2).counts, counts({ glyphs: 1, altTexts: 1 }));
  assert.equal(areaOf(p.result, 3).blocked, "content-unreadable");
  assert.deepEqual(p.result.propertyRenames, [{ from: "P0", to: "RedactAlt1", dropKeys: ["ActualText", "Alt", "E"] }]);
  assert.match(p.after, /^\/Span <<>> BDC BT/);
  assert.match(p.after, /\/Span \/RedactAlt1 BDC BT/);
  assert.match(p.after, /\/OC \/oc1 BDC/);
  assert.deepEqual(p.glyphs().map((g) => g.c), ["U"]);
});

test("(7) W f 경로가 영역 안 → W n(클립은 남고 칠만 빠진다)", async () => {
  const p = await plan("q 110 60 10 10 re W f Q", [area(1, [100, 50, 130, 80])]);
  assert.deepEqual(areaOf(p.result, 1).counts, counts({ shapes: 1 }));
  assert.equal(p.after.trimEnd(), "q 110 60 10 10 re W n Q"); // 이은 내용은 스트림 끝에 줄바꿈을 붙인다
  // 뒤에 그린 것은 여전히 그 클립 안이다
  const [sh] = kinds(p.scan(p.after.replace(" Q", " /Sh0 sh Q")), "shading") as Extract<ScanItem, { kind: "shading" }>[];
  assert.deepEqual(sh!.clip, [110, 60, 120, 70]);
});

test("(8) 모르는 글꼴로 찍기 → 모든 영역 glyph-unknown(쪽 전체), 패치·주석·상자 없음", async () => {
  const p = await plan(`BT /F9 10 Tf 10 10 Td (A) Tj ET ${TEXT} ${IMAGE}`, [area(1, [106, 55, 140, 160]), area(2, [0, 0, 5, 5])], { annots: [{ rect: [120, 120, 150, 150] }] });
  assert.equal(p.result.report.pageBlocked, "glyph-unknown");
  assert.deepEqual(p.result.report.areas.map((a) => a.blocked), ["glyph-unknown", "glyph-unknown"]);
  assert.deepEqual(p.result.patches, []);
  assert.deepEqual(p.result.annots, []);
  assert.deepEqual(p.result.boxes, []);
  assert.deepEqual(p.result.goneImageNames, []);
});

test("(9) 같은 이름 그림을 두 번 그리고 하나만 지움 → goneImageNames 에 없고 imagesKept 로 센다", async () => {
  const p = await plan(`${IMAGE} q 10 0 0 10 10 10 cm /Im0 Do Q`, [area(1, [100, 95, 140, 135])]);
  assert.deepEqual(areaOf(p.result, 1).counts, counts({ images: 1, imagesKept: 1 }));
  assert.deepEqual(p.result.goneImageNames, []);
  assert.deepEqual(p.result.removedImageNames, ["Im0"]); // 남아도 지운 이름(M8)
  assert.equal(kinds(p.scan(), "image").length, 1);
});

test("(10) 주석: /Rect 를 못 읽으면 겹친 것으로 빼고, NoRotate 는 회전 뒤 보이는 상자도 본다(M7), 직접 사전이면 막는다", async () => {
  const broken = await plan("", [area(1, [150, 150, 160, 160])], { annots: [{}, { rect: [1, 1, 2, 2] }] });
  assert.deepEqual(broken.result.annots, [broken.refs[0]]);
  assert.deepEqual(areaOf(broken.result, 1).counts, counts({ annots: 1 }));
  const spec = (rotation?: number): PageSpec => ({ annots: [{ rect: [10, 150, 30, 170], flags: 16 }], ...(rotation === undefined ? {} : { rotation }) });
  const above = area(1, [15, 175, 25, 185]); // 왼쪽 위 꼭짓점 (10, 170) 둘레로 돌린 자리
  assert.equal((await plan("", [above], spec(90))).result.annots.length, 1);
  assert.equal((await plan("", [above], spec(270))).result.annots.length, 1);
  assert.equal((await plan("", [above], spec(0))).result.annots.length, 0);
  assert.equal((await plan("", [above], spec())).result.annots.length, 1); // 회전을 모르면 모든 회전
  const direct = await plan("", [area(1, [0, 0, 50, 50])], { annots: [{ rect: [10, 10, 20, 20], direct: true }] });
  assert.equal(areaOf(direct.result, 1).blocked, "content-unreadable");
});

test("(11) 영역과 겹친 칠하기가 타일링 무늬면 pattern 으로 막고, 셰이딩 무늬면 지운다(D29)", async () => {
  const patterns = { P1: { PatternType: 1 }, P2: { PatternType: 2 } };
  const tiling = await plan("/Pattern cs /P1 scn 110 60 10 10 re f", [area(1, [100, 50, 130, 80])], { patterns });
  assert.equal(areaOf(tiling.result, 1).blocked, "pattern");
  assert.deepEqual(tiling.result.patches, []);
  const shading = await plan("/Pattern cs /P2 scn 110 60 10 10 re f", [area(1, [100, 50, 130, 80])], { patterns });
  assert.deepEqual(areaOf(shading.result, 1).counts, counts({ shapes: 1 }));
});

test("(12) sh: 사각 클립이 영역 안이면 지우고, 클립이 없으면 남기고 걸침으로 센다", async () => {
  const inside = await plan("q 110 60 10 10 re W n /Sh0 sh Q", [area(1, [100, 50, 130, 80])]);
  assert.deepEqual(areaOf(inside.result, 1).counts, counts({ shadings: 1 }));
  assert.equal(kinds(inside.scan(), "shading").length, 0);
  const open = await plan("/Sh0 sh", [area(1, [100, 50, 130, 80])]);
  assert.deepEqual(areaOf(open.result, 1).counts, counts({ shapesCrossing: 1 }));
  assert.deepEqual(open.result.patches, []);
});

test("(13) 쪽 내용을 훑지 못하면 content-unreadable(쪽 전체)", async () => {
  const p = await plan(`/Span BDC ${TEXT} EMC`, [area(1, [106, 55, 140, 160])]);
  assert.equal(p.result.report.pageBlocked, "content-unreadable");
  assert.equal(areaOf(p.result, 1).blocked, "content-unreadable");
  assert.deepEqual(p.result.patches, []);
});

test("(14) 영역이 없으면 빈 계획", async () => {
  const p = await plan(`${TEXT} ${IMAGE}`, []);
  assert.deepEqual(p.result, { report: { areas: [], pageBlocked: null, ...emptyPageFacts() }, patches: [], annots: [], goneImageNames: [], removedImageNames: [], propertyRenames: [], boxes: [], touchedMcids: [], rewrites: [], whole: emptyWhole(), forms: [], formCalls: [], removed: NO_REMOVED });
});

test("(I13) touchedMcids: 뺀 글자·지운 그림을 감싼 묶음의 MCID(겹친 묶음 모두, 이름 속성 포함)만 — 손대지 않은 묶음은 빠진다", async () => {
  const content = [
    "/P <</MCID 3>> BDC /Span <</MCID 4 /Lang (ko)>> BDC BT /F1 10 Tf 20 20 Td (S) Tj ET EMC EMC",
    "/Figure /MC0 BDC q 24 0 0 30 108 100 cm /Im0 Do Q EMC",
    "/P <</MCID 7>> BDC BT /F1 10 Tf 60 20 Td (T) Tj ET EMC",
  ].join(" ");
  const p = await plan(content, [area(1, [19, 19, 26, 26]), area(2, [106, 98, 134, 132])], { properties: { MC0: { MCID: 5 } } });
  assert.deepEqual(p.result.touchedMcids, [3, 4, 5]);
});

test("(I13) touchedMcids: 손댄 묶음의 /MCID 가 정수가 아니면 쪽을 막는다(조용히 대체 글을 남기지 않는다)", async () => {
  const p = await plan("/P <</MCID /x>> BDC BT /F1 10 Tf 20 20 Td (S) Tj ET EMC", [area(1, [19, 19, 26, 26])]);
  assert.equal(p.result.report.pageBlocked, "content-unreadable");
  assert.deepEqual(p.result.touchedMcids, []);
});

/** 자원 없는 Type 3 글꼴: 글리프 a 의 절차가 procA. FontBBox 가 있어 쪽을 막지 않는다 */
const type3 = (procA: string, procB?: string) => (ctx: PDFContext, resources: PDFDict): void => {
  const stream = (t: string) => ctx.register(ctx.stream(Uint8Array.from(t, (c) => c.charCodeAt(0))));
  const procs: Record<string, PdfLiteral> = { a: stream(procA), ...(procB === undefined ? {} : { b: stream(procB) }) };
  const font = ctx.register(ctx.obj({
    Type: "Font", Subtype: "Type3", FontBBox: [0, 0, 1000, 1000], FontMatrix: [0.001, 0, 0, 0.001, 0, 0], CharProcs: procs,
    Encoding: { Type: "Encoding", Differences: [97, "a", "b"] }, FirstChar: 97, LastChar: 98, Widths: [1000, 1000],
  }));
  (resources.lookup(PDFName.of("Font")) as PDFDict).set(PDFName.of("T3"), font);
};
const inImage = area(1, [100, 95, 140, 135]);

test("(15) 자기 /Resources 없는 폼이 같은 그림 이름을 영역 밖에서 쓰면 그 이름은 빼지 않는다(영역 밖 화소 — 약속 ④)", async () => {
  const p = await plan(`${IMAGE} q 0.01 0 0 0.01 0 0 cm /Fm1 Do Q`, [inImage], { bareForm: "/Im0 Do" });
  assert.deepEqual(areaOf(p.result, 1), redactAreaReport(1, null, counts({ images: 1, imagesKept: 1 })));
  assert.deepEqual(p.result.goneImageNames, []);
  assert.deepEqual(p.result.removedImageNames, ["Im0"]);
});

test("(16) 자원 없는 Type 3 글리프가 같은 그림 이름을 쓰면 빼지 않는다, 글리프 절차를 읽지 못하면 아무 이름도 빼지 않는다", async () => {
  const glyph = await plan(`${IMAGE} BT /T3 10 Tf 10 10 Td (a) Tj ET`, [inImage], { tweak: type3("/Im0 Do") });
  assert.equal(glyph.result.report.pageBlocked, null);
  assert.deepEqual(areaOf(glyph.result, 1).counts, counts({ images: 1, imagesKept: 1 }));
  assert.deepEqual(glyph.result.goneImageNames, []);
  const broken = await plan(`${IMAGE} BT /T3 10 Tf 10 10 Td (a) Tj ET`, [inImage], { tweak: type3("0 0 m", "(닫히지 않음") });
  assert.equal(broken.result.report.pageBlocked, null);
  assert.deepEqual(areaOf(broken.result, 1).counts, counts({ images: 1, imagesKept: 1 }));
  assert.deepEqual(broken.result.goneImageNames, []);
  assert.deepEqual(broken.result.removedImageNames, ["Im0"]);
});

test("(17) 영역의 대체 글 사전을 다시 쓸 수 없으면 그 영역만 막는다", async () => {
  const content = "/Span <<(k) (v)>> BDC BT /F1 10 Tf 20 20 Td (S) Tj ET EMC BT /F1 10 Tf 60 20 Td (T) Tj ET";
  const p = await plan(content, [area(1, [19, 19, 26, 26]), area(2, [59, 19, 66, 26])]);
  assert.equal(p.result.report.pageBlocked, null);
  assert.equal(areaOf(p.result, 1).blocked, "content-unreadable");
  assert.deepEqual(areaOf(p.result, 2), redactAreaReport(2, null, counts({ glyphs: 1 })));
  assert.deepEqual(p.glyphs().map((g) => g.c), ["S"]);
  assert.deepEqual(p.result.boxes, [[59, 19, 66, 26]]);
});

test("(18) 글자 읽기가 실패하면(폼 내용 문법 오류) 쪽 전체 content-unreadable", async () => {
  const p = await plan(`${TEXT} q 0.01 0 0 0.01 0 0 cm /Fm0 Do Q`, [area(1, [106, 55, 140, 160])], { formContent: "(닫히지 않음" });
  assert.equal(p.result.report.pageBlocked, "content-unreadable");
  assert.deepEqual(p.result.patches, []);
});

test("(19) NoRotate 180°: 왼쪽 위 꼭짓점 둘레로 뒤집힌 상자, 두 영역이 같은 주석에 겹쳐도 한 번만 뺀다", async () => {
  const spec = (rotation: number): PageSpec => ({ annots: [{ rect: [10, 150, 30, 170], flags: 16 }], rotation });
  const flipped = area(1, [-5, 175, 5, 185]);
  assert.equal((await plan("", [flipped], spec(180))).result.annots.length, 1);
  assert.equal((await plan("", [flipped], spec(0))).result.annots.length, 0);
  const both = await plan("", [area(1, [121, 121, 130, 130]), area(2, [140, 140, 149, 149])], { annots: [{ rect: [120, 120, 150, 150] }] });
  assert.deepEqual(both.result.annots, [both.refs[0]]);
  assert.deepEqual(both.result.report.areas.map((a) => a.counts.annots), [1, 1]);
});

/** collect 를 손으로 부르는 쪽 사실(쪽으로는 일으킬 수 없는 막는 길) */
function handFacts(items: readonly ScanItem[]): PageFacts {
  return { read: { glyphs: [], shows: [], moves: [], skipped: 0 }, items, annots: [], ownStart: 100, propsMarked: () => false };
}
const work = (part: Partial<AreaWork>): AreaWork => ({ glyphs: [], images: [], partial: [], paints: [], shadings: [], annots: [], crossing: 0, ...part });
const QUAD = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] as const;

test("(20) 찍기를 다시 쓸 수 없으면(M11)·패치가 겹치면(방어) collect 가 unreadable — 쪽 전체 막음", () => {
  const content = Uint8Array.from("/Im0 Do f", (c) => c.charCodeAt(0));
  const image: ScanItem = { kind: "image", start: 0, end: 7, name: "Im0", nameAt: [0, 4], ref: null, quad: QUAD, ctm: [1, 0, 0, 1, 0, 0] };
  const paint = (opStart: number): ScanItem => ({ kind: "paint", op: "f", pathStart: 0, opStart, opEnd: opStart + 1, box: [0, 0, 1, 1], stroke: false, clipping: false, pattern: null, rect: true });
  assert.equal(collect(handFacts([image]), content, [work({ glyphs: [3] })], {}, new Set()), "unreadable"); // 목록에 없는 글자 → unrewritable
  assert.equal(collect(handFacts([image, paint(5)]), content, [work({ images: [0], paints: [1] })], {}, new Set()), "unreadable");
  const ok = collect(handFacts([image, paint(8)]), content, [work({ images: [0], paints: [1] })], {}, new Set());
  assert.notEqual(ok, "unreadable");
  if (ok !== "unreadable") assert.deepEqual(ok.goneImageNames, ["Im0"]);
});

// ── 5단계 B2 과제 6a: 그림 판정의 두 걸음(손으로 만든 책으로 부른다) ──


test("(B2-10) 그림에 반만 걸친 영역 + 책 성공 → 막히지 않고 imagesPartial 1·rewrites 하나, 그 영역의 글자도 빠진다", async () => {
  const p = await plan(`${TEXT} ${IMAGE}`, [HALF_IMAGE], { book: (_, im) => new Map([[xKey(im), OK]]) });
  assert.deepEqual(areaOf(p.result, 1), redactAreaReport(1, null, counts({ glyphs: 1, imagesPartial: 1 })));
  assert.equal(p.result.rewrites.length, 1);
  const r = p.result.rewrites[0]!;
  assert.equal(r.source.kind, "xobject");
  assert.equal(`${TEXT} ${IMAGE}`.slice(r.nameAt![0], r.nameAt![1]), "/Im0");
  assert.equal(r.inline, null);
  assert.deepEqual(r.ctm, [24, 0, 0, 30, 108, 100]);
  assert.deepEqual(r.areas, [HALF_IMAGE.rect]);
  assert.deepEqual(p.glyphs().map((g) => g.c), ["X", "A"]);
  assert.match(p.after, /\/Im0 Do/); // 이 과제는 그리기를 지우지 않는다(다시 쓰기 패치는 과제 6b)
  assert.deepEqual(p.result.boxes, [HALF_IMAGE.rect]);
  assert.equal(p.result.report.whole["decode-failed"], 0);
});

test("(B2-11) 같은 쪽·책 실패 → imagesWhole 1·whole[decode-failed] 1·그 Do 가 빈 바이트 패치", async () => {
  const p = await plan(`${TEXT} ${IMAGE}`, [HALF_IMAGE], { book: (_, im) => new Map([[xKey(im), { ok: false, reason: "decode-failed" }]]) });
  assert.deepEqual(areaOf(p.result, 1), redactAreaReport(1, null, counts({ glyphs: 1, imagesWhole: 1 })));
  assert.equal(p.result.whole["decode-failed"], 1);
  assert.equal(p.result.report.whole["decode-failed"], 1);
  assert.deepEqual(p.result.rewrites, []);
  assert.equal(kinds(p.scan(), "image").length, 0);
  assert.doesNotMatch(p.after, /Do/);
  assert.deepEqual(p.result.goneImageNames, ["Im0"]);
});

test("(B2-12) 인라인 다 덮음 → BI~EI 빈 패치·images 1, 인라인 일부 → rewrites[0].inline 이 그 범위와 헤더 자리(과제 6c)", async () => {
  const content = "q 10 0 0 10 60 20 cm BI /W 1 /H 1 /BPC 8 /CS /G ID x EI Q";
  const covered = await plan(content, [area(1, [55, 15, 75, 35])]);
  assert.deepEqual(areaOf(covered.result, 1), redactAreaReport(1, null, counts({ images: 1 })));
  assert.doesNotMatch(covered.after, /BI|EI/);
  assert.equal(kinds(covered.scan(), "inline").length, 0);
  const start = content.indexOf("BI"), end = content.indexOf("EI") + 2;
  const half = await plan(content, [area(1, [65, 25, 80, 40])], { book: () => new Map([[`i0.0.${start}`, OK]]) });
  assert.deepEqual(areaOf(half.result, 1), redactAreaReport(1, null, counts({ imagesPartial: 1 })));
  const header: [number, number] = [start + 2, content.indexOf("ID")];
  assert.deepEqual(half.result.rewrites.map((r) => [r.inline, r.nameAt, r.source]), [[{ span: [start, end], header }, null, { kind: "inline", target: 0, call: 0, start }]]);
});

// 계획의 예는 glyph-zero-size 지만, 크기 0 글자는 4단계 읽기가 bad 로 내 쪽 전체가 glyph-width 로 막힌다(redact-glyphs.test.ts (5)) —
// 쪽으로 일으킬 수 있는 영역별 글자 까닭(잘라내기 모드 7 Tr)으로 같은 것을 본다
test("(B2-13) 영역 하나가 glyph-clip-mode·pattern 둘에 걸림 → reasons 가 둘 다(판정 차례), blocked 는 첫 것", async () => {
  const content = "BT /F1 10 Tf 7 Tr 20 20 Td (Z) Tj ET /Pattern cs /P1 scn 18 18 10 10 re f";
  const p = await plan(content, [area(1, [15, 15, 35, 35])], { patterns: { P1: { PatternType: 1 } } });
  const a = areaOf(p.result, 1);
  assert.deepEqual(a.reasons, ["glyph-clip-mode", "pattern"]);
  assert.equal(a.blocked, "glyph-clip-mode");
  assert.deepEqual(a.counts, emptyCounts());
  assert.deepEqual(p.result.patches, []);
});

test("(B2-14) 같은 함수: redactNeeds 가 낸 출처를 모두 넣은 책으로 계획하면 internal 없이 끝난다(그림·인라인 반 걸침, 막힌 다른 영역이 다 덮어도)", async () => {
  const content = `${IMAGE} q 10 0 0 10 60 20 cm BI /W 1 /H 1 /BPC 8 /CS /G ID x EI Q /Pattern cs /P1 scn 101 91 4 4 re f`;
  const areas = [HALF_IMAGE, area(2, [65, 25, 80, 40]), area(3, [100, 90, 150, 140])]; // 영역 3 은 그림을 다 덮지만 무늬로 막힌다
  let keys: string[] = [];
  const p = await plan(content, areas, {
    patterns: { P1: { PatternType: 1 } },
    book: (input) => {
      keys = redactNeeds(input).map((n) => sourceKey(n.source));
      return new Map(keys.map((k) => [k, OK]));
    },
  });
  assert.equal(keys.length, 2);
  assert.equal(areaOf(p.result, 3).blocked, "pattern");
  assert.deepEqual(p.result.rewrites.map((r) => r.source.kind), ["xobject", "inline"]);
});

// 5단계 B2 과제 10: 모드별 갈래(B1 빈 목록·rewrite-xobject XObject 만)를 지우고 — 늘 XObject·인라인 모두, 쪽이 막히면 빈 목록
test("(B2-14′) redactNeeds: 그림·인라인 반 걸침을 모두 내고, 쪽이 막히면 빈 목록", async () => {
  const content = `${IMAGE} q 10 0 0 10 60 20 cm BI /W 1 /H 1 /BPC 8 /CS /G ID x EI Q`;
  const areas = [HALF_IMAGE, area(2, [65, 25, 80, 40])];
  const needsOf = async (spec: PageSpec, text = content): Promise<string[]> => {
    let out: string[] = [];
    await plan(text, areas, {
      ...spec,
      book: (input) => {
        const needs = redactNeeds(input);
        out = needs.map((n) => n.source.kind);
        return new Map(needs.map((n) => [sourceKey(n.source), OK])); // 계획이 이 밖의 출처를 묻지 않는다(묻으면 internal)
      },
    });
    return out;
  };
  assert.deepEqual(await needsOf({}), ["xobject", "inline"]);
  assert.deepEqual(await needsOf({}, `BT /F9 10 Tf 10 10 Td (A) Tj ET ${content}`), []);
});

test("(B2-15) /Subtype 없는 XObject 는 여전히 form", async () => {
  const tweak = (ctx: PDFContext, resources: PDFDict): void => {
    (resources.lookup(PDFName.of("XObject")) as PDFDict).set(PDFName.of("Raw0"), ctx.register(ctx.stream(new Uint8Array(0), {})));
  };
  const p = await plan("q 10 0 0 10 20 20 cm /Raw0 Do Q", [area(1, [25, 25, 40, 40])], { tweak });
  assert.equal(areaOf(p.result, 1).blocked, "form");
});

// 5단계 B2 과제 10: 옛 B1 의 까닭 차례(image-partial → inline-image) 시험을 바꿨다 — 같은 쪽에서 두 그림 모두 막지 않고 내용 차례로 다시 쓴다
test("(6a 검토 M1) 같은 영역에 인라인(내용에서 먼저)·XObject 그림이 반씩 걸침 → 막지 않고 둘 다 내용 차례로 다시 쓴다", async () => {
  const content = `q 10 0 0 10 110 105 cm BI /W 1 /H 1 /BPC 8 /CS /G ID x EI Q ${IMAGE}`;
  const p = await plan(content, [HALF_IMAGE], { book: allNeeds });
  const a = areaOf(p.result, 1);
  assert.deepEqual([a.blocked, a.reasons, a.counts.imagesPartial], [null, [], 2]);
  assert.deepEqual(p.result.rewrites.map((r) => r.source.kind), ["inline", "xobject"]);
});

// 5단계 B2 과제 10: 옛 b1 갈래(form 으로 막음)를 지우고 사본 갈래만 남겼다
test("(B2-8a) 폼 안 칠하기에 걸친 영역 → 그 호출 계획으로 지운다(쪽 패치 없음)", async () => {
  const content = "q 1 0 0 1 50 50 cm /Fm0 Do Q";
  const copy = await plan(content, [area(1, [49, 49, 60, 60])]);
  assert.deepEqual([areaOf(copy.result, 1).blocked, areaOf(copy.result, 1).counts.shapes, copy.result.patches], [null, 1, []]);
  assert.deepEqual(copy.result.forms.map((f) => [f.call, f.patches.length]), [[1, 1]]);
});
