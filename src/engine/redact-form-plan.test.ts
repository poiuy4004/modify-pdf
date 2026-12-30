// 폼 안 판정과 사본 계획(5단계 B2 과제 8a — 계획 D12·D16·D17·D29·D33·D34, 개정 1 I9·I13) 시험. redactDoc 문서에 폼을 손으로 붙여
// 쪽 계획(planPageRedaction)과 호출 판정·계획(judgeFormCalls → planFormCalls)을 함께 본다.
// 글꼴 F1 은 폭 500(10pt 에서 5pt), /FontBBox 없음. 폼 "BT /F1 10 Tf 0 0 Td (AB) Tj ET" 를 `1 0 0 1 300 300 cm` 에서 부르면 A 300~305, B 305~310, 세로 297.5~310.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, PDFString, type PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import { REDACT_COPY_SAMPLE_BYTES_PER_PAGE } from "../core/redact-limits.ts";
import { pageResources } from "./build-resource-graph.ts";
import { createFontReader } from "./line-font.ts";
import { applyPatches } from "./line-patch.ts";
import { resourceView } from "./line-resources.ts";
import { readPageContent } from "./page-content.ts";
import { readFormCalls, type FormCall, type FormTree } from "./redact-form-read.ts";
import { judgeFormCalls, planFormCalls, type FormCallPlan } from "./redact-form-plan.ts";
import { CopyBudget, sourceKey, type DecodeBook } from "./redact-image-plan.ts";
import type { ImageOutcome } from "./redact-image-store.ts";
import { ALT_KEYS } from "./redact-marked.ts";
import { planPageRedaction, type RedactArea, type RedactPageInput, type RedactPagePlan } from "./redact-page.ts";
import { scanPage, type ScanItem } from "./redact-scan.ts";
import { redactNeeds, surveyPage } from "./redact-survey.ts";
import { nodeCMaps } from "./test-support/line-docs.ts";
import { redactDoc, reopen } from "./test-support/redact-docs.ts";

const OK: ImageOutcome = { ok: true, lossy: false, depthChanged: false, bytesBefore: 4, sampleBytes: 4 };
const TEXT_AB = "BT /F1 10 Tf 0 0 Td (AB) Tj ET";
const AT_300 = "q 1 0 0 1 300 300 cm /Fm0 Do Q";
/** 폼 안 B(305~310)만 걸치는 영역 */
const OVER_B: Box = [306, 301, 309, 303];
const latin1 = (u: Uint8Array): string => new TextDecoder("latin1").decode(u);
const area = (id: number, rect: Box): RedactArea => ({ id, rect });

interface FormSpec {
  readonly bbox?: readonly number[];
  readonly subtype?: boolean;
  /** 자원 사전에 더할 것(글꼴 F1 은 늘 쪽 것을 넣는다) */
  readonly res?: Record<string, unknown>;
}

/** 쪽 글꼴을 담은 폼 스트림(간접 참조) */
function form(doc: PDFDocument, content: string, spec: FormSpec = {}): PDFRef {
  const ctx = doc.context;
  const dict: Record<string, unknown> = { Type: "XObject", BBox: [...(spec.bbox ?? [0, 0, 200, 200])] };
  if (spec.subtype !== false) dict.Subtype = "Form";
  const s = ctx.stream(content, dict as never);
  const fonts = ctx.lookup(doc.getPage(0).node.Resources()!.get(PDFName.of("Font"))) as PDFDict;
  s.dict.set(PDFName.of("Resources"), ctx.obj({ Font: fonts, ...(spec.res ?? {}) } as never));
  return ctx.register(s);
}
const setXObjects = (doc: PDFDocument, entries: Record<string, PDFRef>): void => {
  doc.getPage(0).node.Resources()!.set(PDFName.of("XObject"), doc.context.obj(entries));
};
/** 2×2 회색 그림 */
const grayImage = (doc: PDFDocument): PDFRef =>
  doc.context.register(doc.context.stream(Uint8Array.of(1, 2, 3, 4), { Type: "XObject", Subtype: "Image", Width: 2, Height: 2, BitsPerComponent: 8, ColorSpace: "DeviceGray" } as never));

/** 쪽 하나짜리 문서의 계획 입력(영역·모드를 받아 만든다) */
async function pageOf(page: string, tweak: (doc: PDFDocument) => void = () => {}) {
  const doc = await reopen(await redactDoc([page], tweak));
  const ctx = doc.context;
  const leaf = doc.getPage(0).node;
  const resources = pageResources(ctx, leaf);
  const content = readPageContent(ctx, leaf)!.bytes;
  const res = await resourceView(ctx, resources, createFontReader(ctx, nodeCMaps));
  return (areas: readonly RedactArea[]): RedactPageInput =>
    ({ ctx, content, resources, res, annots: undefined, areas, ownStart: content.length, target: 0 });
}
/** 그 입력의 redactNeeds 출처를 모두 "풀림"으로 둔 책 */
const bookFor = (input: RedactPageInput): DecodeBook => new Map(redactNeeds(input).map((n) => [sourceKey(n.source), OK]));
const planOf = (input: RedactPageInput): RedactPagePlan => planPageRedaction(input, bookFor(input));
const areaOf = (p: RedactPagePlan, id: number) => p.report.areas.find((a) => a.id === id)!;

/** 쪽 훑기의 호출 나무 */
function treeOf(input: RedactPageInput): FormTree {
  const s = surveyPage(input);
  assert.ok(!("blocked" in s), "쪽이 막혔다");
  assert.ok(s.forms !== null, "copy 모드면 호출 나무가 있다");
  return s.forms;
}
function callsOf(input: RedactPageInput): readonly FormCall[] {
  const tree = treeOf(input);
  assert.ok("calls" in tree, JSON.stringify("blocked" in tree ? tree.blocked : null));
  return tree.calls;
}
/** 호출 판정·계획을 직접 부른다(쪽 막힘 없음 — 모든 영역을 연다) */
function formPlan(input: RedactPageInput, calls: readonly FormCall[] = callsOf(input)) {
  const j = judgeFormCalls(input.ctx, calls, input.areas);
  const open = new Set(input.areas.map((a) => a.id).filter((id) => (j.reasons.get(id) ?? []).length === 0));
  return { j, p: planFormCalls(j, open, input.target, bookFor(input), new CopyBudget(1024, 1 << 30)) };
}
function plansOf(r: ReturnType<typeof formPlan>["p"]): readonly FormCallPlan[] {
  assert.ok(r !== "unreadable" && !("limit" in r), "계획이 막혔다");
  return r.plans;
}
/** 호출 내용에 계획 패치를 적용한 글 */
const patched = (calls: readonly FormCall[], plan: FormCallPlan): string => latin1(applyPatches(calls.find((c) => c.id === plan.call)!.content, plan.patches));

test("(1) 폼 안 글자 B 에 걸친 영역 → 그 호출 패치 하나(B 를 뺀 TJ), 쪽 계획 forms[0].call 1, glyphs 1, 막힘 없음", async () => {
  const input = (await pageOf(AT_300, (d) => setXObjects(d, { Fm0: form(d, TEXT_AB) })))([area(1, OVER_B)]);
  const plan = planOf(input);
  assert.equal(plan.report.pageBlocked, null);
  assert.deepEqual([areaOf(plan, 1).blocked, areaOf(plan, 1).reasons, areaOf(plan, 1).counts.glyphs], [null, [], 1]);
  assert.deepEqual(plan.forms.map((f) => f.call), [1]);
  assert.equal(plan.forms[0]!.patches.length, 1);
  assert.deepEqual(plan.patches, []); // 쪽 내용은 그대로(폼 Do 이름 바꾸기는 과제 8b)
  assert.deepEqual(plan.boxes, [OVER_B]);
  const calls = callsOf(input);
  const after = patched(calls, plan.forms[0]!);
  assert.ok(after.includes("<41>") && !after.includes("42") && !after.includes("(AB)"), after);
  // 같은 판정이 뺀 글자와 그 판정 상자를 낸다(D33)
  const r = formPlan(input).p;
  assert.ok(r !== "unreadable" && !("limit" in r));
  assert.deepEqual(r.removedGlyphs.map((g) => [g.call, g.glyph]), [[1, 1]]);
  assert.ok(r.removedGlyphs[0]!.box[0] <= 306 && r.removedGlyphs[0]!.box[2] >= 309);
  // (과제 10 이 옛 B1 모드 대조 — glyph-in-form 막음 — 를 모드와 함께 지웠다. 그 까닭 자체가 없다는 것은 redact-glyphs.test.ts 가 본다)
});

test("(2) 같은 폼 두 호출 가운데 하나만 영역 → 사본 계획 하나(그 호출)", async () => {
  const page = "q 1 0 0 1 300 300 cm /Fm0 Do Q q 1 0 0 1 300 100 cm /Fm0 Do Q";
  const make = await pageOf(page, (d) => setXObjects(d, { Fm0: form(d, TEXT_AB) }));
  assert.deepEqual(planOf(make([area(1, OVER_B)])).forms.map((f) => f.call), [1]);
  assert.deepEqual(planOf(make([area(1, [306, 101, 309, 103])])).forms.map((f) => f.call), [2]);
});

test("(3) 폼 안 폼의 글자 → 바깥 호출 계획의 children 에 안쪽 계획, 바깥 사본은 안쪽 이름을 더 그리지 않는다", async () => {
  const input = (await pageOf(AT_300, (d) => {
    const inner = form(d, TEXT_AB);
    setXObjects(d, { Fm0: form(d, "/Fm1 Do", { res: { XObject: { Fm1: inner } } }) });
  }))([area(1, OVER_B)]);
  const plan = planOf(input);
  assert.equal(areaOf(plan, 1).counts.glyphs, 1);
  const [outer] = plan.forms;
  assert.deepEqual([plan.forms.length, outer!.call, outer!.patches.length, outer!.children.map((c) => c.call)], [1, 1, 0, [2]]);
  assert.equal(outer!.children[0]!.patches.length, 1);
  assert.deepEqual(outer!.removedNames, ["Fm1"]);
  assert.ok(!patched(callsOf(input), outer!.children[0]!).includes("42"));
});

test("(4) 폼 안 그림 일부 → 그 호출 rewrites 하나. 인라인이면 필요 목록의 출처 call 이 그 호출(사본 안 인라인 — 과제 8b)", async () => {
  const xo = (await pageOf(AT_300, (d) => setXObjects(d, { Fm0: form(d, "q 20 0 0 20 0 0 cm /Im0 Do Q", { res: { XObject: { Im0: grayImage(d) } } }) })))([area(1, [310, 290, 330, 330])]);
  const px = planOf(xo);
  assert.deepEqual([px.forms.length, px.forms[0]!.rewrites.length, areaOf(px, 1).counts.imagesPartial], [1, 1, 1]);
  assert.equal(px.forms[0]!.rewrites[0]!.source.kind, "xobject");

  const inline = "q 20 0 0 20 0 0 cm BI /W 2 /H 2 /BPC 8 /CS /G /F /AHx ID 01020304> EI Q";
  const il = (await pageOf(AT_300, (d) => setXObjects(d, { Fm0: form(d, inline) })))([area(1, [310, 290, 330, 330])]);
  const needs = redactNeeds(il);
  assert.equal(needs.length, 1);
  const src = needs[0]!.source;
  assert.ok(src.kind === "inline");
  assert.deepEqual([src.call, src.target, src.start], [1, 0, inline.indexOf("BI")]);
  assert.deepEqual(needs[0]!.inline?.header, [inline.indexOf("BI") + 2, inline.indexOf("ID")]);
  const pi = planOf(il);
  const rw = pi.forms[0]!.rewrites;
  assert.deepEqual([rw.length, rw[0]!.inline?.span], [1, [inline.indexOf("BI"), inline.indexOf("EI") + 2]]);
  assert.equal(areaOf(pi, 1).counts.imagesPartial, 1);
  // 다 덮으면 BI~EI 를 지우는 패치(빈 바이트)
  const full = planOf({ ...il, areas: [area(1, [290, 290, 330, 330])] });
  assert.ok(!patched(callsOf(il), full.forms[0]!).includes("BI"));
  assert.equal(areaOf(full, 1).counts.images, 1);
});

test("(5) 폼 안 크기 0 글자에 걸침 → glyph-zero-size, 아무 패치 없음", async () => {
  const input = (await pageOf(AT_300, (d) => setXObjects(d, { Fm0: form(d, "BT /F1 0 Tf 0 0 Td (A) Tj ET") })))([area(1, [299, 299, 301, 301])]);
  // 4단계 읽기는 크기 0 글자를 bad 로 내 쪽 전체가 glyph-width 로 막힌다 — 영역 규칙은 bad 표시만 지운 사본으로 본다(redact-glyphs.test.ts (5)와 같음)
  assert.equal(planOf(input).report.pageBlocked, "glyph-width");
  const tree = readFormCalls(input.ctx, input.content, input.resources, input.res, scanPage(input.ctx, input.content, input.resources) as readonly ScanItem[]);
  assert.ok("calls" in tree);
  const calls = tree.calls.map((c) => ({ ...c, read: { ...c.read, glyphs: c.read.glyphs.map((g) => ({ ...g, bad: null })) } }));
  const { j, p } = formPlan(input, calls);
  assert.deepEqual(j.reasons.get(1), ["glyph-zero-size"]);
  assert.deepEqual(plansOf(p), []);
});

test("(6) 폼 안 타일링 무늬 칠하기와 겹침 → pattern", async () => {
  const input = (await pageOf(AT_300, (d) => setXObjects(d, { Fm0: form(d, "/Pattern cs /P1 scn 0 0 10 10 re f", { res: { Pattern: { P1: { PatternType: 1 } } } }) })))([
    area(1, [302, 302, 304, 304]),
  ]);
  const plan = planOf(input);
  assert.deepEqual([areaOf(plan, 1).blocked, plan.forms], ["pattern", []]);
});

test("(7) 옛 B1 의 틈: 폼 /BBox 밖에 찍힌 글자(폼 상자와 안 겹치는 영역)도 뺀다", async () => {
  const make = await pageOf(AT_300, (d) => setXObjects(d, { Fm0: form(d, "BT /F1 10 Tf 50 50 Td (Q) Tj ET", { bbox: [0, 0, 10, 10] }) }));
  const input = make([area(1, [351, 351, 353, 353])]); // 글자는 (350, 350), 폼 상자는 [300, 300, 310, 310]
  const plan = planOf(input);
  assert.deepEqual([areaOf(plan, 1).blocked, areaOf(plan, 1).counts.glyphs, plan.forms.length], [null, 1, 1]);
  assert.ok(!patched(callsOf(input), plan.forms[0]!).includes("(Q)"));
});

test("(8) /Subtype 없는 XObject 와 겹친 영역만 form(D16), 겹치지 않은 영역은 그대로", async () => {
  const page = "q 1 0 0 1 300 300 cm /X0 Do Q BT /F1 10 Tf 100 700 Td (Z) Tj ET";
  const input = (await pageOf(page, (d) => setXObjects(d, { X0: form(d, "0 0 5 5 re f", { subtype: false, bbox: [0, 0, 10, 10] }) })))([
    area(1, [302, 302, 304, 304]),
    area(2, [101, 701, 103, 703]),
  ]);
  const plan = planOf(input);
  assert.deepEqual([areaOf(plan, 1).blocked, areaOf(plan, 2).blocked, areaOf(plan, 2).counts.glyphs], ["form", null, 1]);
  // 폼 안에서 부른 /Subtype 없는 XObject 도 그 호출 안에서 막는다
  const nested = (await pageOf(AT_300, (d) => {
    const x0 = form(d, "0 0 5 5 re f", { subtype: false, bbox: [0, 0, 10, 10] });
    setXObjects(d, { Fm0: form(d, "/X0 Do", { res: { XObject: { X0: x0 } } }) });
  }))([area(1, [302, 302, 304, 304])]);
  assert.equal(areaOf(planOf(nested), 1).blocked, "form");
});

test("(9) 폼 안 대체 글: 인라인 사전은 그 호출 패치로 빼고, /Properties 이름이면 propertyRenames", async () => {
  const body = "BT /F1 10 Tf 0 0 Td (S) Tj ET EMC";
  const inl = (await pageOf(AT_300, (d) => setXObjects(d, { Fm0: form(d, `/Span <</ActualText (secret)>> BDC ${body}`) })))([area(1, [301, 301, 303, 303])]);
  const pi = planOf(inl);
  assert.equal(areaOf(pi, 1).counts.altTexts, 1);
  const after = patched(callsOf(inl), pi.forms[0]!);
  assert.ok(!after.includes("ActualText") && !after.includes("secret"), after);

  const named = (await pageOf(AT_300, (d) =>
    setXObjects(d, { Fm0: form(d, `/Span /MC0 BDC ${body}`, { res: { Properties: { MC0: { ActualText: PDFString.of("secret") } } } }) }),
  ))([area(1, [301, 301, 303, 303])]);
  const pn = planOf(named);
  assert.deepEqual(pn.forms[0]!.propertyRenames, [{ from: "MC0", to: "RedactAlt1", dropKeys: ALT_KEYS }]);
  assert.ok(patched(callsOf(named), pn.forms[0]!).includes("/RedactAlt1"));
  assert.deepEqual(pn.propertyRenames, []); // 쪽 자원은 그대로

  // 쪽에서 폼 Do 를 감싼 대체 글도 뺀다(폼 안 글자를 뺐으므로 그 Do 를 건드린 것)
  const outer = (await pageOf(`/Span <</ActualText (secret)>> BDC ${AT_300} EMC`, (d) => setXObjects(d, { Fm0: form(d, TEXT_AB) })))([area(1, OVER_B)]);
  const po = planOf(outer);
  assert.equal(areaOf(po, 1).counts.altTexts, 1);
  assert.ok(!latin1(applyPatches(outer.content, po.patches)).includes("ActualText"));
});

test("(10) 폼 안 /MCID 3 묶음의 글자를 빼면 그 호출 계획 touchedMcids [3](쪽 MCID 와 따로)", async () => {
  const input = (await pageOf(AT_300, (d) => setXObjects(d, { Fm0: form(d, "/P <</MCID 3>> BDC BT /F1 10 Tf 0 0 Td (X) Tj ET EMC") })))([area(1, [301, 301, 303, 303])]);
  const plan = planOf(input);
  assert.deepEqual([plan.forms[0]!.touchedMcids, plan.touchedMcids], [[3], []]);
});

test("(11) 서로 다른 폼 65개 모두 지울 것 → limit. 폼과 겹치는 영역만 form-limit, 쪽 글자 영역은 적용(I9)", async () => {
  const names = Array.from({ length: 65 }, (_, i) => `F${i}`);
  const page = names.map((n, i) => `q 1 0 0 1 ${10 + (i % 13) * 40} ${50 + Math.floor(i / 13) * 40} cm /${n} Do Q`).join(" ") + " BT /F1 10 Tf 100 700 Td (Z) Tj ET";
  const make = await pageOf(page, (d) => setXObjects(d, Object.fromEntries(names.map((n) => [n, form(d, "BT /F1 10 Tf 0 0 Td (A) Tj ET", { bbox: [0, 0, 10, 10] })]))));
  const input = make([area(1, [0, 0, 612, 400]), area(2, [101, 701, 103, 703])]);
  const r = formPlan(input).p;
  assert.ok(r !== "unreadable" && "limit" in r);
  assert.ok(r.limit.length >= 65);
  const plan = planOf(input);
  assert.deepEqual([areaOf(plan, 1).blocked, areaOf(plan, 2).blocked, areaOf(plan, 2).counts.glyphs, plan.forms], ["form-limit", null, 1, []]);
  assert.deepEqual(plan.boxes, [[101, 701, 103, 703]]);
  // 상한 안이면 사본 계획: 맨 윗줄(y 210 의 13개)을 빼면 52개
  const fewer = planOf(make([area(1, [0, 0, 612, 200])]));
  assert.deepEqual([areaOf(fewer, 1).blocked, areaOf(fewer, 1).counts.glyphs, fewer.forms.length], [null, 52, 52]);
});

// ── 고침 1(검토 task-8a-review.md) ──

test("(고침 1 I1 P1) 폼 안 칠하기만 지움 → 쪽에 직접 둔 칠하기처럼 감싼 /ActualText 를 그대로 둔다(altTexts 0)", async () => {
  const wrap = (inner: string) => `/Span <</ActualText (secret)>> BDC ${inner} EMC`;
  const formCase = (await pageOf(wrap(AT_300), (d) => setXObjects(d, { Fm0: form(d, "0 0 5 5 re f") })))([area(1, [299, 299, 306, 306])]);
  const pageCase = (await pageOf(wrap("300 300 5 5 re f")))([area(1, [299, 299, 306, 306])]);
  const pf = planOf(formCase), pp = planOf(pageCase);
  assert.deepEqual([areaOf(pf, 1).blocked, areaOf(pf, 1).counts.shapes, areaOf(pf, 1).counts.altTexts, pf.forms.length], [null, 1, 0, 1]);
  assert.deepEqual([areaOf(pp, 1).counts.shapes, areaOf(pp, 1).counts.altTexts], [1, 0]);
  assert.ok(latin1(applyPatches(formCase.content, pf.patches)).includes("ActualText (secret)"));
  assert.deepEqual([pf.touchedMcids, pf.forms[0]!.touchedMcids], [[], []]);
});

test("(고침 1 I1 P1b) /OC 이름 속성(대체 글 있음)이 감싼 폼 Do 안 칠하기만 지움 → 쪽에 직접 둔 것처럼 막지 않는다", async () => {
  const props = (d: PDFDocument): void => doc0(d).set(PDFName.of("Properties"), d.context.obj({ MC0: { ActualText: PDFString.of("secret") } } as never));
  const formCase = (await pageOf(`/OC /MC0 BDC ${AT_300} EMC`, (d) => {
    setXObjects(d, { Fm0: form(d, "0 0 5 5 re f") });
    props(d);
  }))([area(1, [299, 299, 306, 306])]);
  const pageCase = (await pageOf("/OC /MC0 BDC 300 300 5 5 re f EMC", props))([area(1, [299, 299, 306, 306])]);
  assert.deepEqual(areaOf(planOf(pageCase), 1).reasons, []);
  assert.deepEqual([areaOf(planOf(formCase), 1).reasons, areaOf(planOf(formCase), 1).counts.shapes], [[], 1]);
});

test("(고침 1 I2 Mb) 폼 안 폼: 바깥 폼 내용에서 안쪽 Do 를 감싼 /ActualText 를 바깥 사본 패치가 뺀다", async () => {
  const input = (await pageOf(AT_300, (d) => {
    const inner = form(d, TEXT_AB);
    setXObjects(d, { Fm0: form(d, "/Span <</ActualText (secret)>> BDC /Fm1 Do EMC", { res: { XObject: { Fm1: inner } } }) });
  }))([area(1, OVER_B)]);
  const plan = planOf(input);
  const outer = patched(callsOf(input), plan.forms[0]!);
  assert.ok(!outer.includes("ActualText") && !outer.includes("secret"), outer);
  assert.equal(areaOf(plan, 1).counts.altTexts, 1);
});

test("(고침 1 I2 Mc) 안쪽 폼 글자만 빼도 marks 가 바깥 호출로 번진다 — 쪽 /OC 이름 속성(대체 글)이 감싼 바깥 Do 면 그 영역만 막는다", async () => {
  const input = (await pageOf(`/OC /MC0 BDC ${AT_300} EMC BT /F1 10 Tf 100 700 Td (Z) Tj ET`, (d) => {
    const inner = form(d, TEXT_AB);
    setXObjects(d, { Fm0: form(d, "/Fm1 Do", { res: { XObject: { Fm1: inner } } }) });
    doc0(d).set(PDFName.of("Properties"), d.context.obj({ MC0: { ActualText: PDFString.of("secret") } } as never));
  }))([area(1, OVER_B), area(2, [101, 701, 103, 703])]);
  const plan = planOf(input);
  // 영역 판정에서 막혀야 한다(쪽 전체 막음으로 떨어지면 영역 2 까지 막힌다)
  assert.deepEqual([plan.report.pageBlocked, areaOf(plan, 1).blocked, areaOf(plan, 2).blocked, areaOf(plan, 2).counts.glyphs, plan.forms], [null, "content-unreadable", null, 1, []]);
});

/** 폼 65개(F0~F64, 저마다 다른 스트림)를 그리는 쪽 내용 — 줄마다 13개, 세로 50~210 */
const MANY = Array.from({ length: 65 }, (_, i) => `F${i}`);
const manyPage = (extra: string): string => MANY.map((n, i) => `q 1 0 0 1 ${10 + (i % 13) * 40} ${50 + Math.floor(i / 13) * 40} cm /${n} Do Q`).join(" ") + ` ${extra}`;
const doc0 = (d: PDFDocument) => d.getPage(0).node.Resources()!;

test("(고침 1 I2 Ma) 사본 수 상한 물러섬: 폼 상자와 안 겹치고 /BBox 밖 폼 글자에만 걸친 영역 → form-limit", async () => {
  const make = await pageOf(manyPage("q 1 0 0 1 300 600 cm /G Do Q"), (d) => {
    const xo: Record<string, PDFRef> = Object.fromEntries(MANY.map((n) => [n, form(d, "BT /F1 10 Tf 0 0 Td (A) Tj ET", { bbox: [0, 0, 10, 10] })]));
    xo.G = form(d, "BT /F1 10 Tf 50 50 Td (Q) Tj ET", { bbox: [0, 0, 10, 10] }); // 글자 (350, 650), 폼 상자 [300, 600, 310, 610]
    setXObjects(d, xo);
  });
  const plan = planOf(make([area(1, [0, 0, 612, 400]), area(2, [351, 651, 353, 653])]));
  assert.deepEqual([areaOf(plan, 1).blocked, areaOf(plan, 2).blocked, plan.forms], ["form-limit", "form-limit", []]);
});

test("(고침 1 M1 P2) 사본 수 상한 물러섬: /FontBBox 띠가 폼 상자·대체 상자 위로 삐져나온 폼 안 글자 — 띠에만 걸친 영역도 form-limit", async () => {
  const make = await pageOf(manyPage("q 1 0 0 1 300 600 cm /T0 Do Q"), (d) => {
    const fonts = d.context.lookup(doc0(d).get(PDFName.of("Font"))) as PDFDict;
    const f1 = d.context.lookup(fonts.get(PDFName.of("F1"))) as PDFDict;
    (d.context.lookup(f1.get(PDFName.of("FontDescriptor"))) as PDFDict).set(PDFName.of("FontBBox"), d.context.obj([0, -200, 600, 1500]));
    const xo: Record<string, PDFRef> = Object.fromEntries(MANY.map((n) => [n, form(d, "BT /F1 10 Tf 0 0 Td (A) Tj ET", { bbox: [0, 0, 10, 10] })]));
    xo.T0 = form(d, "BT /F1 10 Tf 0 0 Td (S) Tj ET", { bbox: [0, 0, 100, 11] }); // 폼 상자 [300, 600, 400, 611], 대체 상자 위 610, /FontBBox 위 615
    setXObjects(d, xo);
  });
  const band: Box = [301, 612, 303, 613];
  assert.equal(areaOf(planOf(make([area(2, band)])), 2).counts.glyphs, 1); // 상한 아래면 그 글자를 뺀다
  const limited = planOf(make([area(1, [0, 0, 612, 400]), area(2, band)]));
  assert.deepEqual([areaOf(limited, 2).blocked, areaOf(limited, 2).counts.glyphs], ["form-limit", 0]);
});

test("(고침 1 M3) 호출 찍기를 안전하게 다시 쓸 수 없으면 planFormCalls 가 unreadable(쪽 전체 content-unreadable 의 재료)", async () => {
  const input = (await pageOf(AT_300, (d) => setXObjects(d, { Fm0: form(d, TEXT_AB) })))([area(1, OVER_B)]);
  // 글자 목록이 찍기를 빈틈없이 덮지 않게(B 의 바이트 자리를 한 칸 민다) — rewriteShows 가 unrewritable
  const calls = callsOf(input).map((c) => ({ ...c, read: { ...c.read, glyphs: c.read.glyphs.map((g) => (g.k === 1 ? { ...g, offset: g.offset + 1 } : g)) } }));
  assert.equal(formPlan(input, calls).p, "unreadable");
});

test("(고침 1 M3) 사본 수 상한으로 물러서면 쪽 그림 예산을 새로 — 폼 그림이 예산을 다 썼어도 쪽 그림 일부는 다시 쓴다", async () => {
  let im0: PDFRef | undefined, im1: PDFRef | undefined;
  const make = await pageOf(manyPage("q 20 0 0 20 560 700 cm /Im0 Do Q"), (d) => {
    im1 = grayImage(d);
    im0 = grayImage(d);
    const xo: Record<string, PDFRef> = Object.fromEntries(MANY.map((n) => [n, form(d, "q 10 0 0 1000 0 0 cm /Im1 Do Q", { bbox: [0, 0, 10, 10], res: { XObject: { Im1: im1 } } })]));
    setXObjects(d, { ...xo, Im0: im0 });
  });
  const input = make([area(1, [0, 0, 612, 400]), area(2, [555, 690, 570, 730])]);
  const key = (r: PDFRef) => sourceKey({ kind: "xobject", ref: r });
  // 폼 그림 하나가 쪽 표본 예산을 다 쓴다(첫 계획). 물러선 계획이 같은 예산을 쓰면 쪽 그림은 copy-limit 로 통째로 지워진다
  const book: DecodeBook = new Map(redactNeeds(input).map((n) => [sourceKey(n.source), sourceKey(n.source) === key(im1!) ? { ...OK, sampleBytes: REDACT_COPY_SAMPLE_BYTES_PER_PAGE } : OK]));
  assert.ok(book.has(key(im0!)) && book.has(key(im1!)));
  const plan = planPageRedaction(input, book);
  assert.deepEqual([areaOf(plan, 1).blocked, areaOf(plan, 2).blocked, areaOf(plan, 2).counts.imagesPartial, plan.rewrites.length, plan.whole["copy-limit"]], ["form-limit", null, 1, 1, 0]);
});
