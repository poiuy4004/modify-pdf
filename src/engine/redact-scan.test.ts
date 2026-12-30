// 가리기 쪽 훑기(5단계 B1 과제 4 — 계획 D8·D9·D10·D11, 개정 1 I16/D29·M6·M12) 시험. buildSynthetic 문서의 쪽 내용·자원으로 scanPage 를 부른다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFStream, type PDFDocument } from "@cantoo/pdf-lib";
import { REDACT_PATH_POINTS } from "../core/redact-limits.ts";
import { pageResources } from "./build-resource-graph.ts";
import { iterateContentOps } from "./content-tokens.ts";
import { readPageContent } from "./page-content.ts";
import { scanPage, type ScanItem } from "./redact-scan.ts";
import { buildSynthetic, type SyntheticSpec } from "./test-support/synthetic-pdf.ts";

const IMG = { kind: "image" } as const;
const EVERYWHERE = [-Infinity, -Infinity, Infinity, Infinity];

/** 쪽 하나짜리 문서를 만들고 손본 뒤 훑는다. 내용 바이트도 함께 준다(자리 확인용) */
async function scanOf(content: string, tweak?: (doc: PDFDocument) => void, spec: Partial<SyntheticSpec> = {}) {
  const doc = await buildSynthetic({ pages: [{ content, uses: ["Im0", "Fm0"] }], xobjects: { Im0: IMG, Fm0: { kind: "form", content: "0 0 5 5 re f" } }, ...spec });
  tweak?.(doc);
  const leaf = doc.getPage(0).node;
  const bytes = readPageContent(doc.context, leaf)!.bytes;
  return { result: scanPage(doc.context, bytes, pageResources(doc.context, leaf)), text: new TextDecoder("latin1").decode(bytes) };
}
async function itemsOf(content: string, tweak?: (doc: PDFDocument) => void, spec: Partial<SyntheticSpec> = {}): Promise<{ items: readonly ScanItem[]; text: string }> {
  const { result, text } = await scanOf(content, tweak, spec);
  assert.notEqual(result, "unreadable");
  return { items: result as readonly ScanItem[], text };
}
const only = <K extends ScanItem["kind"]>(items: readonly ScanItem[], kind: K) => items.filter((i): i is Extract<ScanItem, { kind: K }> => i.kind === kind);
const resources = (doc: PDFDocument): PDFDict => doc.getPage(0).node.lookup(PDFName.of("Resources"), PDFDict);
function setRes(doc: PDFDocument, key: string, entries: Record<string, unknown>): void {
  resources(doc).set(PDFName.of(key), doc.context.obj(entries as never));
}
const near = (a: readonly number[], b: readonly number[]): void => {
  assert.equal(a.length, b.length);
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 1e-9, `${a} ≠ ${b}`));
};

test("(1) re f → 칠하기 상자, 경로 시작·칠하기 연산자 자리", async () => {
  const { items, text } = await itemsOf("10 10 20 20 re f");
  const [p, ...rest] = only(items, "paint");
  assert.equal(rest.length, 0);
  assert.deepEqual(p!.box, [10, 10, 30, 30]);
  assert.equal(p!.op, "f");
  assert.equal(p!.stroke, false);
  assert.equal(p!.clipping, false);
  assert.equal(p!.pattern, null);
  assert.equal(p!.pathStart, 0);
  assert.equal(text.slice(p!.opStart, p!.opEnd), "f");
});

test("(2) 획: 선 굵기·미터·CTM 축척만큼 넓힌다", async () => {
  const { items } = await itemsOf("2 w 10 10 m 30 10 l S");
  const [p] = only(items, "paint");
  assert.equal(p!.stroke, true);
  assert.deepEqual(p!.box, [0, 0, 40, 20]); // (2/2)·10·1 = 10
  const scaled = (await itemsOf("q 2 0 0 2 0 0 cm 1 w 3 M 10 10 m 30 10 l S Q")).items;
  assert.deepEqual(only(scaled, "paint")[0]!.box, [20 - 3, 20 - 3, 60 + 3, 20 + 3]); // (1/2)·3·2 = 3
});

test("(2′) 획 굵기·미터를 ExtGState /LW·/ML 로 정해도 따른다. 모르는 값이면 모든 곳", async () => {
  const set = (doc: PDFDocument) => setRes(doc, "ExtGState", { G0: { LW: 4, ML: 2 }, G1: { LW: "x" } });
  const { items } = await itemsOf("/G0 gs 10 10 m 30 10 l S", set);
  assert.deepEqual(only(items, "paint")[0]!.box, [6, 6, 34, 14]); // (4/2)·2 = 4
  const bad = (await itemsOf("/G1 gs 10 10 m 30 10 l S", set)).items;
  assert.deepEqual(only(bad, "paint")[0]!.box, EVERYWHERE);
  const fillOnly = (await itemsOf("/G1 gs 10 10 20 20 re f", set)).items; // 칠만 하면 굵기와 무관
  assert.deepEqual(only(fillOnly, "paint")[0]!.box, [10, 10, 30, 30]);
});

test("(3) W n 뒤의 sh → 사각 클립 상자. 클립이 없거나 복잡하면 null", async () => {
  const { items, text } = await itemsOf("q 10 10 20 20 re W n /Sh0 sh Q");
  const [s] = only(items, "shading");
  assert.deepEqual(s!.clip, [10, 10, 30, 30]);
  assert.equal(s!.pattern, null);
  assert.equal(text.slice(s!.start, s!.end), "/Sh0 sh");
  assert.equal(only(items, "paint").length, 0); // n 은 칠하기가 아니다
  assert.equal(only((await itemsOf("/Sh0 sh")).items, "shading")[0]!.clip, null);
  assert.equal(only((await itemsOf("10 10 m 30 30 l 10 30 l h W n /Sh0 sh")).items, "shading")[0]!.clip, null);
});

test("(4) 그림 Do → 단위 정사각형의 상, Do 자리", async () => {
  const { items, text } = await itemsOf("q 50 0 0 40 100 100 cm /Im0 Do Q");
  const [im] = only(items, "image");
  assert.equal(im!.name, "Im0");
  assert.deepEqual(im!.quad, [{ x: 100, y: 100 }, { x: 150, y: 100 }, { x: 150, y: 140 }, { x: 100, y: 140 }]);
  assert.equal(text.slice(im!.start, im!.end), "/Im0 Do");
});

test("(4′) 글 객체 안의 그림 Do 도 image 로 낸다. CTM 을 모르면 모든 곳", async () => {
  const inText = (await itemsOf("BT q 10 0 0 10 0 0 cm /Im0 Do Q ET")).items;
  assert.equal(only(inText, "image").length, 1);
  const unknown = (await itemsOf("q 1 0 0 cm /Im0 Do Q")).items;
  const q = only(unknown, "image")[0]!.quad;
  assert.deepEqual(boundsOfQuad(q), EVERYWHERE);
});

test("(5) 폼 Do → /BBox 를 /Matrix·CTM 으로 옮긴 경계 상자", async () => {
  const tweak = (doc: PDFDocument) => {
    const fm = doc.context.lookup(resources(doc).lookup(PDFName.of("XObject"), PDFDict).get(PDFName.of("Fm0"))) as PDFStream;
    fm.dict.set(PDFName.of("BBox"), doc.context.obj([0, 0, 10, 10]));
    fm.dict.set(PDFName.of("Matrix"), doc.context.obj([2, 0, 0, 2, 0, 0]));
  };
  const { items, text } = await itemsOf("q 1 0 0 1 5 5 cm /Fm0 Do Q", tweak);
  const [f] = only(items, "form");
  assert.equal(f!.name, "Fm0");
  assert.deepEqual(f!.box, [5, 5, 25, 25]);
  assert.equal(text.slice(f!.start, f!.end), "/Fm0 Do");
  assert.equal(only(items, "image").length, 0);
  assert.equal(only(items, "paint").length, 0); // 폼 안으로 들어가지 않는다
});

test("(5′) 폼 /BBox 가 없거나 깨졌으면 모든 곳", async () => {
  const drop = (doc: PDFDocument) => {
    const fm = doc.context.lookup(resources(doc).lookup(PDFName.of("XObject"), PDFDict).get(PDFName.of("Fm0"))) as PDFStream;
    fm.dict.delete(PDFName.of("BBox"));
  };
  assert.deepEqual(only((await itemsOf("/Fm0 Do", drop)).items, "form")[0]!.box, EVERYWHERE);
  const broken = (doc: PDFDocument) => {
    const fm = doc.context.lookup(resources(doc).lookup(PDFName.of("XObject"), PDFDict).get(PDFName.of("Fm0"))) as PDFStream;
    fm.dict.set(PDFName.of("BBox"), doc.context.obj([0, 0, "x", 10]));
  };
  assert.deepEqual(only((await itemsOf("/Fm0 Do", broken)).items, "form")[0]!.box, EVERYWHERE);
});

test("(6) 인라인 그림 → 그 시점 CTM 의 단위 정사각형, BI~EI 자리·헤더·데이터 범위", async () => {
  const content = "q 10 0 0 10 50 50 cm BI /W 1 /H 1 /BPC 8 /CS /G ID x EI Q";
  const { items, text } = await itemsOf(content);
  const [il] = only(items, "inline");
  assert.deepEqual(il!.quad, [{ x: 50, y: 50 }, { x: 60, y: 50 }, { x: 60, y: 60 }, { x: 50, y: 60 }]);
  assert.deepEqual(il!.ctm, [10, 0, 0, 10, 50, 50]);
  assert.equal(text.slice(il!.start, il!.end), "BI /W 1 /H 1 /BPC 8 /CS /G ID x EI");
  assert.equal(text.slice(...il!.header).trim(), "/W 1 /H 1 /BPC 8 /CS /G");
  assert.equal(text.slice(...il!.data), "x ");
});

test("(6b) 연달은 인라인 그림 둘은 자리가 서로 다르고, 그 범위를 비우면 둘 다 사라진다", async () => {
  const content = "q BI /W 1 /H 1 /BPC 8 /CS /G ID x EI BI /W 1 /H 1 /BPC 8 /CS /G ID y EI Q";
  const { items, text } = await itemsOf(content);
  const [a, b] = only(items, "inline");
  assert.ok(a!.end <= b!.start);
  assert.notEqual(a!.start, b!.start);
  const enc = (s: string) => Uint8Array.from(s, (ch) => ch.charCodeAt(0));
  const cut = text.slice(0, a!.start) + " ".repeat(a!.end - a!.start) + text.slice(a!.end, b!.start) + " ".repeat(b!.end - b!.start) + text.slice(b!.end);
  const ops = [...iterateContentOps(enc(cut))].map((o) => o.op);
  assert.equal(ops.filter((o) => o === "BI").length, 0);
  assert.deepEqual(ops, ["q", "Q"]);
});

test("(7) 표시된 내용: 인라인 속성 열쇠·이름 속성, 묶음 전체와 BDC 연산자 자리, 태그", async () => {
  const content = "/Span <</ActualText (x)>> BDC 1 0 0 1 0 0 cm EMC /P /MC0 BDC EMC /Artifact BMC EMC";
  const { items, text } = await itemsOf(content);
  const [a, b, c, ...rest] = only(items, "marked");
  assert.equal(rest.length, 0);
  assert.equal(a!.tag, "Span");
  assert.deepEqual(a!.props, { kind: "inline", keys: ["ActualText"] });
  assert.equal(text.slice(a!.start, a!.end), "/Span <</ActualText (x)>> BDC 1 0 0 1 0 0 cm EMC");
  assert.equal(text.slice(a!.opStart, a!.opEnd), "/Span <</ActualText (x)>> BDC");
  assert.equal(b!.tag, "P");
  assert.deepEqual(b!.props, { kind: "named", name: "MC0" });
  assert.equal(text.slice(b!.start, b!.end), "/P /MC0 BDC EMC");
  assert.equal(c!.tag, "Artifact");
  assert.deepEqual(c!.props, { kind: "none" });
});

test("(7′) 중첩 표시·닫히지 않은 표시(끝까지)·/OC 태그", async () => {
  const content = "/OC /oc1 BDC /Span <</Alt (a) /E (b)>> BDC EMC";
  const { items, text } = await itemsOf(content);
  const [outer, inner] = only(items, "marked");
  assert.equal(outer!.tag, "OC");
  assert.deepEqual(outer!.props, { kind: "named", name: "oc1" });
  assert.equal(outer!.end, text.length);
  assert.deepEqual(inner!.props, { kind: "inline", keys: ["Alt", "E"] });
  assert.equal(text.slice(inner!.start, inner!.end), "/Span <</Alt (a) /E (b)>> BDC EMC");
});

test("(8) W f(클립 + 칠) → clipping: true, 다음 칠하기는 다시 false", async () => {
  const { items } = await itemsOf("10 10 20 20 re W f 0 0 5 5 re f");
  const [a, b] = only(items, "paint");
  assert.equal(a!.clipping, true);
  assert.equal(b!.clipping, false);
});

test("(9) q 깊이 초과·문법 오류·나눌 수 없는 붙은 연산자 → unreadable", async () => {
  assert.equal((await scanOf("q ".repeat(300))).result, "unreadable");
  assert.equal((await scanOf("(abc")).result, "unreadable");
  assert.equal((await scanOf("0 0 1 1 re f1")).result, "unreadable");
});

test("(9′) 경로 점이 상한을 넘으면 unreadable", async () => {
  const atLimit = "0 0 1 1 re\n".repeat(Math.floor(REDACT_PATH_POINTS / 4)) + "f";
  assert.notEqual((await scanOf(atLimit)).result, "unreadable"); // 상한까지는 읽는다
  const content = "0 0 1 1 re\n".repeat(Math.floor(REDACT_PATH_POINTS / 4) + 1) + "f";
  assert.equal((await scanOf(content)).result, "unreadable");
});

test("붙은 연산자(fQ)도 PDF.js 처럼 갈라 칠하기를 낸다 — 연산자 자리는 f 만", async () => {
  const { items, text } = await itemsOf("q 10 10 20 20 re fQ");
  const [p] = only(items, "paint");
  assert.equal(text.slice(p!.opStart, p!.opEnd), "f");
});

test("돌린 CTM 아래의 re: 네 꼭짓점을 모두 옮긴 상자", async () => {
  const { items } = await itemsOf("q 0 1 -1 0 100 0 cm 10 20 30 40 re f Q");
  near(only(items, "paint")[0]!.box, [100 - 60, 10, 100 - 20, 40]);
});

test("경로 시작은 첫 경로 연산자의 첫 피연산자, 여러 하위 경로", async () => {
  const content = "1 g 5 5 m 10 5 l h 20 20 30 30 re B";
  const { items, text } = await itemsOf(content);
  const [p] = only(items, "paint");
  assert.equal(p!.pathStart, content.indexOf("5 5 m"));
  assert.equal(text.slice(p!.opStart, p!.opEnd), "B");
  assert.equal(p!.stroke, true);
  assert.deepEqual(p!.box, [0, 0, 55, 55]); // (1/2)·10 = 5 넓힘
});

test("피연산자가 틀린 경로 연산자·모르는 CTM 아래 경로 → 모든 곳", async () => {
  assert.deepEqual(only((await itemsOf("10 10 20 re f")).items, "paint")[0]!.box, EVERYWHERE);
  assert.deepEqual(only((await itemsOf("q 1 cm 10 10 20 20 re f Q")).items, "paint")[0]!.box, EVERYWHERE);
});

test("v·y 곡선: 모든 점(조절점 포함)이 상자에 든다", async () => {
  const { items } = await itemsOf("0 0 m 50 80 10 10 v 10 10 m -20 30 40 40 y f");
  assert.deepEqual(only(items, "paint")[0]!.box, [-20, 0, 50, 80]);
});

test("Pattern(D29): 타일링·셰이딩 무늬, 없는 무늬는 타일링, 색을 바꾸면 null, q/Q 로 되돌림", async () => {
  const set = (doc: PDFDocument) => {
    const tiling = doc.context.register(doc.context.stream("0 0 1 1 re f", { PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 1, 1], XStep: 1, YStep: 1 }));
    setRes(doc, "Pattern", { P1: tiling, P2: { PatternType: 2, Shading: { ShadingType: 2 } } });
  };
  const paints = async (content: string) => only((await itemsOf(content, set)).items, "paint").map((p) => p.pattern);
  assert.deepEqual(await paints("/Pattern cs /P1 scn 0 0 1 1 re f"), ["tiling"]);
  assert.deepEqual(await paints("/Pattern cs /P2 scn 0 0 1 1 re f"), ["shading"]);
  assert.deepEqual(await paints("/Pattern cs /Nope scn 0 0 1 1 re f"), ["tiling"]);
  assert.deepEqual(await paints("/Pattern cs /P1 scn 0 g 0 0 1 1 re f"), [null]);
  assert.deepEqual(await paints("/Pattern cs /P1 scn /DeviceRGB cs 0 0 1 1 re f"), [null]);
  // 획 무늬는 획을 그리는 연산자에만
  assert.deepEqual(await paints("/Pattern CS /P1 SCN 0 0 1 1 re f 0 0 1 1 re S 0 0 1 1 re B"), [null, "tiling", "tiling"]);
  // 채움 셰이딩 + 획 타일링 → 타일링
  assert.deepEqual(await paints("/Pattern cs /P2 scn /Pattern CS /P1 SCN 0 0 1 1 re b"), ["tiling"]);
  assert.deepEqual(await paints("q /Pattern cs /P1 scn Q 0 0 1 1 re f"), [null]);
});

test("없는 이름·모르는 갈래(/PS)의 Do 는 내지 않는다", async () => {
  assert.equal((await itemsOf("/Nope Do")).items.length, 0);
  const ps = (doc: PDFDocument) => {
    const ref = doc.context.register(doc.context.stream("", { Type: "XObject", Subtype: "PS" }));
    resources(doc).lookup(PDFName.of("XObject"), PDFDict).set(PDFName.of("Ps0"), ref);
  };
  assert.equal((await itemsOf("/Ps0 Do", ps)).items.length, 0);
});

test("/Subtype 이 없는 XObject 의 Do 는 폼으로 본다(막는 쪽) — /BBox 가 있으면 그 상자, 없으면 모든 곳", async () => {
  const add = (bbox: boolean) => (doc: PDFDocument) => {
    const ref = doc.context.register(doc.context.stream("", bbox ? { BBox: [0, 0, 10, 10] } : {}));
    resources(doc).lookup(PDFName.of("XObject"), PDFDict).set(PDFName.of("X0"), ref);
  };
  const [withBox] = only((await itemsOf("q 1 0 0 1 5 5 cm /X0 Do Q", add(true))).items, "form");
  assert.equal(withBox!.name, "X0");
  assert.deepEqual(withBox!.box, [5, 5, 15, 15]);
  assert.deepEqual(only((await itemsOf("/X0 Do", add(false))).items, "form")[0]!.box, EVERYWHERE);
});

test("사각 끝(2 J)·미터 1 의 대각 획: 상자가 끝 모서리 잉크까지 덮는다", async () => {
  const { items } = await itemsOf("2 J 1 M 2 w 10 10 m 20 20 l S");
  const box = only(items, "paint")[0]!.box;
  const r = Math.SQRT2; // 끝점에서 사각 끝 모서리까지의 축 방향 거리(w/2·√2)
  const eps = 1e-9;
  assert.ok(box[0] <= 10 - r + eps && box[1] <= 10 - r + eps, `${box}`);
  assert.ok(box[2] >= 20 + r - eps && box[3] >= 20 + r - eps, `${box}`);
});

test("빈 경로의 칠하기는 내지 않는다(그리는 것이 없다)", async () => {
  assert.equal(only((await itemsOf("f")).items, "paint").length, 0);
});

/** 네 점의 경계 상자(시험 도우미) */
function boundsOfQuad(q: readonly { x: number; y: number }[]): number[] {
  const xs = q.map((p) => p.x), ys = q.map((p) => p.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

test("(5단계 B2 과제 6a) 그림 Do 에 이름 자리·간접 참조·CTM 을 싣는다. 직접 스트림은 ref null, CTM 을 모르면 null", async () => {
  let im0: unknown;
  const { items, text } = await itemsOf("q 50 0 0 40 100 100 cm /Im0 Do Q", (doc) => { im0 = resources(doc).lookup(PDFName.of("XObject"), PDFDict).get(PDFName.of("Im0")); });
  const [im] = only(items, "image");
  assert.equal(text.slice(im!.nameAt[0], im!.nameAt[1]), "/Im0");
  assert.equal(im!.ref, im0);
  assert.notEqual(im!.ref, null);
  assert.deepEqual(im!.ctm, [50, 0, 0, 40, 100, 100]);
  const direct = await itemsOf("/Im0 Do", (doc) => {
    const xo = resources(doc).lookup(PDFName.of("XObject"), PDFDict);
    xo.set(PDFName.of("Im0"), doc.context.lookup(xo.get(PDFName.of("Im0"))) as PDFStream);
  });
  assert.equal(only(direct.items, "image")[0]!.ref, null);
  assert.equal(only((await itemsOf("q 1 0 0 cm /Im0 Do Q")).items, "image")[0]!.ctm, null);
});
