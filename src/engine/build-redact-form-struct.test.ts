// 폼 사본의 구조 트리(5단계 B2 과제 8c — 계획 D18 ①·③, 개정 1 I12, 8b 검토 I1·M5, 6c 검토 M4·재검토 N1). 시험 번호는 과제 8c 본문의 번호.
// 합성 문서(test-support/redact-form-struct-docs.ts taggedDoc — 글꼴 F1 폭 500)에 폼 Fm0(물려받는 자원)과 구조 트리를 붙여 세션 저장 요청(buildDocument)으로 끝까지 돌리고 pdf-lib 로 다시 읽는다.
// 폼 FORM_MC 를 DRAW(1 0 0 1 100 600 cm)에서 부르면 A 는 x 110~120, 세로 595~620 — AREA_A 가 A 만 걸친다(폼 안 MCID 0 의 글자를 뺀다).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString, type PDFContext, type PDFDocument } from "@cantoo/pdf-lib";
import type { Box } from "../core/coords.ts";
import type { DocState, PageId } from "../core/doc-state.ts";
import { appearsAnywhere } from "./test-support/leak-search.ts";
import { built } from "./test-support/line-session.ts";
import { AREA_A, redactSession, reopen, withArea } from "./test-support/redact-docs.ts";
import { DRAW, FORM_MC, elem, mcr, taggedDoc } from "./test-support/redact-form-struct-docs.ts";
import { AREA_LEFT, GRAY8, IMG_DRAW, addFlateImage, figureTree, imagePdf, type ImagePage } from "./test-support/redact-image-docs.ts";

const N = PDFName.of;
/** 같은 폼을 아래(y 400)에 한 번 더 그림, 그 자리의 A 에 걸치는 영역 */
const DRAW_LOW = "q 1 0 0 1 100 400 cm /Fm0 Do Q";
const AREA_A_LOW: Box = [111, 390, 119, 425];
const SECRET = PDFHexString.fromText("비밀");
/** UTF-16BE "비밀"(머리 FEFF 뒤) — 풀린 문자열 값에서 찾는다 */
const SECRET_BYTES = Uint8Array.of(0xbe, 0x44, 0xbc, 0x00);
const GRAY = { Width: 8, Height: 8, BitsPerComponent: 8, ColorSpace: "DeviceGray" } as const;

/** 세션에서 영역들을 적용해 저장한 결과(막히면 실패) */
async function saved(bytes: Uint8Array, areas: readonly [PageId, Box][]) {
  const t = await redactSession(bytes);
  let state: DocState = t.state;
  for (const [page, rect] of areas) state = withArea(state, page, rect);
  const out = built(await t.build(state));
  return { bytes: new Uint8Array(out.bytes), detail: out.detail };
}

/** 결과 쪽 i 의 /XObject: 이름 → ref */
function xobjectRefs(doc: PDFDocument, i: number): Map<string, PDFRef> {
  const xo = doc.context.lookup(doc.getPage(i).node.Resources()!.get(N("XObject")), PDFDict);
  return new Map(xo.entries().map(([k, v]) => [k.decodeText(), v as PDFRef]));
}
/** 결과 쪽 i 의 폼 사본(RdF…) ref 들 */
const copiesOn = (doc: PDFDocument, i: number): PDFRef[] => [...xobjectRefs(doc, i)].filter(([n]) => n.startsWith("RdF")).map(([, r]) => r);
/** 결과의 구조 트리 뿌리와 최상위 요소들 */
function treeOf(doc: PDFDocument): { root: PDFDict; top: PDFDict[] } {
  const ctx = doc.context;
  const root = ctx.lookup(doc.catalog.get(N("StructTreeRoot")), PDFDict);
  const k = ctx.lookup(root.get(N("K")));
  const items = k instanceof PDFArray ? k.asArray() : k === undefined ? [] : [k];
  return { root, top: items.map((x) => ctx.lookup(x, PDFDict)) };
}
/** 요소의 /K 아이들(풀어서) */
function kidsOf(doc: PDFDocument, e: PDFDict): unknown[] {
  const k = doc.context.lookup(e.get(N("K")));
  return (k instanceof PDFArray ? k.asArray() : k === undefined ? [] : [k]).map((x) => doc.context.lookup(x));
}
const mcrsOf = (doc: PDFDocument, e: PDFDict): PDFDict[] => kidsOf(doc, e).filter((v): v is PDFDict => v instanceof PDFDict && v.get(N("Type")) === N("MCR"));
const keyOf = (doc: PDFDocument, ref: PDFRef): number | undefined => (doc.context.lookup(ref, PDFStream).dict.get(N("StructParents")) as PDFNumber | undefined)?.asNumber();
/** /ParentTree /Nums 의 [열쇠, 값] */
function parentNums(doc: PDFDocument, root: PDFDict): [number, unknown][] {
  const nums = doc.context.lookup(doc.context.lookup(root.get(N("ParentTree")), PDFDict).get(N("Nums")), PDFArray).asArray();
  return Array.from({ length: nums.length / 2 }, (_, i) => [(nums[i * 2] as PDFNumber).asNumber(), doc.context.lookup(nums[i * 2 + 1])]);
}

// ── 8b 검토 I1 탐침(첫 실패 시험): MCR /Stm 이 원래 폼을 붙잡아 가린 글과 대체 글이 결과에 남던 틈 ──

test("(8b 검토 I1) 태그 문서: MCR /Stm 이 원래 폼을 가리켜도 저장 뒤 원래 폼 내용·요소의 /ActualText 가 결과에 없다", async () => {
  const bytes = await taggedDoc([DRAW], { StructParents: 0 }, (t) => {
    const e = elem(t, { K: mcr(t, 0), ActualText: PDFString.of("ALTSECRET") });
    return { top: [e], nums: [[0, t.ctx.obj([e])]], nextKey: 1 };
  });
  assert.ok(await appearsAnywhere(bytes, "(XAB)"), "양성 대조: 원본에 원래 폼 내용");
  assert.ok(await appearsAnywhere(bytes, "ALTSECRET"), "양성 대조: 원본에 대체 글");
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false, "원래 폼 스트림이 결과에 남았다");
  assert.equal(await appearsAnywhere(r.bytes, "ALTSECRET"), false, "요소의 /ActualText 가 결과에 남았다");
  assert.equal(r.detail.redactions!.formObjectsKept, 0);
  const doc = await reopen(r.bytes);
  assert.ok(doc.catalog.has(N("StructTreeRoot")), "구조 트리는 남는다(통째로 빼지 않음)");
});

// ── 과제 8c 시험 1~4 ──

test("1: MCR(/Stm F, 그 쪽)·폼 /StructParents 5·/ParentTree 5 → [요소 /Alt (비밀)] → MCR /Stm 이 사본, /Alt 없음, 원래 F 가 결과에 없고 사본은 열쇠 5 를 잇는다(변이 R28)", async () => {
  const bytes = await taggedDoc([DRAW], { StructParents: 5 }, (t) => {
    const e = elem(t, { K: mcr(t, 0), Alt: SECRET });
    return { top: [e], nums: [[5, t.ctx.obj([e])]], nextKey: 6 };
  });
  assert.ok(await appearsAnywhere(bytes, SECRET_BYTES), "양성 대조");
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const doc = await reopen(r.bytes);
  const [copy] = copiesOn(doc, 0);
  const { root, top } = treeOf(doc);
  assert.equal(top.length, 1, "요소가 남는다");
  const [m] = mcrsOf(doc, top[0]!);
  assert.equal(m?.get(N("Stm")), copy, "MCR 이 사본을 가리킨다");
  assert.equal(top[0]!.get(N("Alt")), undefined, "요소의 대체 글");
  assert.equal(await appearsAnywhere(r.bytes, SECRET_BYTES), false);
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false, "원래 F 가 결과에 남았다");
  assert.equal(keyOf(doc, copy!), 5, "원래 F 가 남지 않으면 사본은 열쇠를 그대로 잇는다(6c M4)");
  assert.deepEqual(parentNums(doc, root).map(([k]) => k), [5]);
  assert.equal((root.get(N("ParentTreeNextKey")) as PDFNumber).asNumber(), 6);
});

test("1b: /K 로 닿지 않고 폼 열쇠의 /ParentTree 로만 닿는 요소의 대체 글도 빠진다(손대지 않은 MCID 의 요소는 그대로)", async () => {
  const content = `${FORM_MC} /P <</MCID 1>> BDC BT /F1 20 Tf 0 -200 Td (FAR) Tj ET EMC`;
  const bytes = await taggedDoc([DRAW], { StructParents: 5 }, (t) => {
    const hit = elem(t, { ActualText: PDFString.of("PT-ONLY-SECRET") });
    const keep = elem(t, { ActualText: PDFString.of("PT-KEEP") });
    return { top: [], nums: [[5, t.ctx.obj([hit, keep])]], nextKey: 6 };
  }, content);
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, "PT-ONLY-SECRET"), false);
  assert.equal(await appearsAnywhere(r.bytes, "PT-KEEP"), true, "손대지 않은 MCID 의 요소");
});

test("2: 같은 쪽에 F 사본이 둘이면 그 MCR 을 빼고(요소째) 대체 글도 남지 않는다(8b 검토 M5)", async () => {
  const bytes = await taggedDoc([`${DRAW} ${DRAW_LOW}`], { StructParents: 5 }, (t) => {
    const e = elem(t, { K: mcr(t, 0), ActualText: PDFString.of("TWO-COPIES") });
    return { top: [e], nums: [[5, t.ctx.obj([e])]], nextKey: 6 };
  });
  const r = await saved(bytes, [["a:0", AREA_A], ["a:0", AREA_A_LOW]]);
  const doc = await reopen(r.bytes);
  assert.equal(copiesOn(doc, 0).length, 2);
  assert.equal(treeOf(doc).top.length, 0, "MCR 하나뿐인 요소는 빠진다");
  assert.equal(await appearsAnywhere(r.bytes, "TWO-COPIES"), false);
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false, "원래 F 가 결과에 남았다");
  for (const c of copiesOn(doc, 0)) assert.equal(keyOf(doc, c), undefined, "MCR 이 가리키지 않는 사본은 열쇠를 갖지 않는다");
});

test("2b(8b 검토 M5): 같은 쪽에 사본과 원래 이름 그리기가 함께 있으면 MCR 을 빼고 그 길의 대체 글을 뺀다 — 요소는 다른 아이로 남는다", async () => {
  const pageContent = `${DRAW} ${DRAW_LOW} /P <</MCID 7>> BDC 0 g 300 300 5 5 re f EMC`;
  const bytes = await taggedDoc([pageContent], { StructParents: 5 }, (t) => {
    const e = elem(t, { K: [mcr(t, 0), 7], Pg: t.pages[0]!, ActualText: PDFString.of("MIXED-ALT") });
    t.doc.getPage(0).node.set(N("StructParents"), PDFNumber.of(0));
    return { top: [e], nums: [[0, t.ctx.obj([null, null, null, null, null, null, null, e])], [5, t.ctx.obj([e])]], nextKey: 6 };
  });
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const doc = await reopen(r.bytes);
  assert.equal(copiesOn(doc, 0).length, 1);
  assert.ok(xobjectRefs(doc, 0).has("Fm0"), "아래 그리기는 원래 이름 그대로");
  const { top } = treeOf(doc);
  assert.equal(top.length, 1, "요소는 MCID 7 로 남는다");
  assert.deepEqual(mcrsOf(doc, top[0]!), [], "MCR 이 빠진다");
  assert.equal(await appearsAnywhere(r.bytes, "MIXED-ALT"), false);
  assert.equal(r.detail.redactions!.formObjectsKept, 1, "원래 F 는 아래 그리기로 남는다(사실대로 센다)");
});

test("3: 폼에 /StructParents 가 없고 요소가 /K 의 MCR(/Stm F, /MCID 0)로만 닿음, /ActualText (비밀) → 결과에 비밀 없음(I12 — 변이 R38)", async () => {
  const bytes = await taggedDoc([DRAW], {}, (t) => {
    const e = elem(t, { K: mcr(t, 0), ActualText: SECRET });
    return { top: [e], nums: [], nextKey: 0 };
  });
  assert.ok(await appearsAnywhere(bytes, SECRET_BYTES), "양성 대조");
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const doc = await reopen(r.bytes);
  const { top } = treeOf(doc);
  assert.equal(mcrsOf(doc, top[0]!)[0]?.get(N("Stm")), copiesOn(doc, 0)[0], "MCR 이 사본을 가리킨다");
  assert.equal(await appearsAnywhere(r.bytes, SECRET_BYTES), false, "MCR 로만 닿는 요소의 대체 글이 남았다");
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false);
});

test("3b: 손대지 않은 MCID 를 가리키는 MCR 의 요소는 대체 글이 남는다(사본을 가리켜도)", async () => {
  const content = `${FORM_MC} /P <</MCID 1>> BDC BT /F1 20 Tf 0 -200 Td (FAR) Tj ET EMC`;
  const bytes = await taggedDoc([DRAW], {}, (t) => {
    const hit = elem(t, { K: mcr(t, 0, 0), ActualText: PDFString.of("MCR-HIT") });
    const keep = elem(t, { K: mcr(t, 0, 1), ActualText: PDFString.of("MCR-KEEP") });
    return { top: [hit, keep], nums: [], nextKey: 0 };
  }, content);
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, "MCR-HIT"), false);
  assert.equal(await appearsAnywhere(r.bytes, "MCR-KEEP"), true);
});

test("4: 순환 구조 트리(요소가 자기 조상을 /K 로) → B1 과 같이 통째로 빼고 빌드가 끝남, 가린 글·대체 글 없음", async () => {
  const bytes = await taggedDoc([DRAW], { StructParents: 5 }, (t) => {
    const a = elem(t, { ActualText: PDFString.of("CYC-A") });
    const b = elem(t, { P: a, K: [a], ActualText: PDFString.of("CYC-B") });
    t.ctx.lookup(a, PDFDict).set(N("K"), t.ctx.obj([mcr(t, 0), b]));
    return { top: [a], nums: [[5, t.ctx.obj([a])]], nextKey: 6 };
  });
  const r = await saved(bytes, [["a:0", AREA_A]]);
  for (const s of ["(XAB)", "CYC-A", "CYC-B"]) assert.equal(await appearsAnywhere(r.bytes, s), false, s);
  const doc = await reopen(r.bytes);
  assert.equal(doc.catalog.get(N("StructTreeRoot")), undefined);
  assert.equal(keyOf(doc, copiesOn(doc, 0)[0]!), undefined, "트리를 뺐으면 사본의 /StructParents 도 뺀다(검토 M3)");
  assert.equal(r.detail.tagsRemovedWhole, true);
});

// ── 6c 검토 M4: 폼 사본의 /StructParents ──

test("(6c M4) 원래 F 가 다른 쪽에 남으면 사본은 새 열쇠 max(NextKey, 가장 큰 열쇠 + 1)와 /ParentTree 칸(같은 요소 배열)을 받고, 원래 F 는 열쇠 5 그대로. 다른 쪽 MCR 은 원래 F 를 가리킨 채 대체 글도 남는다", async () => {
  const bytes = await taggedDoc([DRAW, DRAW], { StructParents: 5 }, (t) => {
    const e = elem(t, { K: mcr(t, 0), Alt: PDFString.of("P0-ALT") });
    const other = elem(t, { K: mcr(t, 1), Alt: PDFString.of("P1-KEEP") });
    return { top: [e, other], nums: [[5, t.ctx.obj([e])]], nextKey: 3 };
  });
  const r = await saved(bytes, [["a:0", AREA_A]]);
  const doc = await reopen(r.bytes);
  const [copy] = copiesOn(doc, 0);
  const original = xobjectRefs(doc, 1).get("Fm0")!;
  const { root, top } = treeOf(doc);
  assert.equal(keyOf(doc, original), 5, "원래 F 는 고치지 않는다");
  assert.equal(keyOf(doc, copy!), 6, "새 열쇠 = max(3, 5 + 1)");
  const nums = parentNums(doc, root);
  assert.deepEqual(nums.map(([k]) => k), [5, 6]);
  const value = nums[1]![1] as PDFArray;
  assert.equal(doc.context.lookup(value.get(0)), top[0], "새 칸은 같은 요소를 가리킨다");
  assert.notEqual(value, nums[0]![1], "배열은 따로(원래 칸을 함께 쓰지 않음)");
  assert.equal((root.get(N("ParentTreeNextKey")) as PDFNumber).asNumber(), 7);
  assert.equal(mcrsOf(doc, top[0]!)[0]?.get(N("Stm")), copy);
  assert.equal(mcrsOf(doc, top[1]!)[0]?.get(N("Stm")), original, "가리지 않은 쪽 MCR 은 원래 F");
  assert.equal(top[0]!.get(N("Alt")), undefined);
  assert.equal(await appearsAnywhere(r.bytes, "P1-KEEP"), true, "가리지 않은 쪽 요소의 대체 글");
});

// ── 6c 재검토 N1: 쪽으로 좁힌 keepKid ──

test("(6c N1) 두 쪽이 나눠 그리는 그림을 한 쪽만 가리면 다른 쪽 OBJR 과 대체 글은 남고, 가린 쪽 OBJR 은 빠지거나(다 덮음) 사본으로 바뀐다(일부)", async () => {
  for (const rect of [AREA_LEFT, [10, 10, 110, 110]] as const) {
    let im!: PDFRef;
    const bytes = await imagePdf((ctx) => {
      im = addFlateImage(ctx, GRAY8, GRAY);
      return [{ content: IMG_DRAW, xobjects: { Im0: im } }, { content: IMG_DRAW, xobjects: { Im0: im } }];
    }, (doc, pages) => void figureTree(doc, [{ page: pages[0]!, image: im }, { page: pages[1]!, image: im }]));
    const r = await saved(bytes, [["a:0", rect]]);
    const doc = await reopen(r.bytes);
    const { top } = treeOf(doc);
    const original = xobjectRefs(doc, 1).get("Im0");
    const objrOf = (e: PDFDict) => doc.context.lookup(e.get(N("K")), PDFDict).get(N("Obj"));
    const p1 = top.find((e) => objrOf(e) === original);
    assert.ok(p1 !== undefined, `쪽 2 의 Figure 와 OBJR 이 남는다 — 영역 ${rect.join()}`);
    assert.equal(await appearsAnywhere(r.bytes, "FIG-ALT-1"), true, "쪽 2 Figure 의 대체 글");
    assert.equal(await appearsAnywhere(r.bytes, "FIG-ALT-0"), false, "가린 쪽 Figure 의 대체 글");
    const p0 = top.filter((e) => e !== p1);
    if (rect === AREA_LEFT) assert.deepEqual(p0.map(objrOf), [...xobjectRefs(doc, 0)].filter(([n]) => n.startsWith("RdI")).map(([, v]) => v), "일부 — 가린 쪽 OBJR 은 사본");
    else assert.equal(p0.length, 0, "다 덮음 — 가린 쪽 Figure 는 빠진다");
  }
});

test("(6c N1) 다른 쪽 OBJR 이라도 그 쪽이 지운 그림을 그리지 않으면(결과에 남지 않음) OBJR 을 빼서 원래 그림을 붙잡지 않는다", async () => {
  let im!: PDFRef;
  const bytes = await imagePdf((ctx): ImagePage[] => [{ content: IMG_DRAW, xobjects: { Im0: (im = addFlateImage(ctx, GRAY8, GRAY)) } }, { content: "", xobjects: {} }],
    (doc, pages) => void figureTree(doc, [{ page: pages[0]!, image: im }, { page: pages[1]!, image: im }]));
  const r = await saved(bytes, [["a:0", [10, 10, 110, 110]]]);
  assert.equal(await appearsAnywhere(r.bytes, GRAY8), false, "원래 그림이 결과에 남았다");
  assert.equal(await appearsAnywhere(r.bytes, "FIG-ALT-1"), false, "OBJR 을 뺀 요소의 대체 글");
  assert.ok((await reopen(r.bytes)).catalog.has(N("StructTreeRoot")), "그 OBJR 만 빼고 구조 트리는 남는다(마지막 확인의 통째로 빼기에 기대지 않음)");
});

test("쪽을 모르는 MCR(/Pg 없음, 조상에도 없음)이 원래 F 를 가리키면 빼고 대체 글도 뺀다", async () => {
  const bytes = await taggedDoc([DRAW], {}, (t) => {
    const loose = t.ctx.obj({ Type: "MCR", Stm: t.form, MCID: 0 });
    const e = elem(t, { K: [loose], ActualText: PDFString.of("NO-PAGE-ALT") });
    return { top: [e], nums: [], nextKey: 0 };
  });
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false);
  assert.equal(await appearsAnywhere(r.bytes, "NO-PAGE-ALT"), false);
});

test("/K 로 닿지 않고 /ParentTree 로만 닿는 요소의 MCR 이 원래 F 를 붙잡으면 구조 정보를 통째로 뺀다(마지막 확인)", async () => {
  const bytes = await taggedDoc([DRAW], { StructParents: 5 }, (t) => {
    const hidden = elem(t, { K: mcr(t, 0) });
    return { top: [], nums: [[5, t.ctx.obj([hidden])]], nextKey: 6 };
  });
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false, "원래 F 가 결과에 남았다");
  assert.equal((await reopen(r.bytes)).catalog.get(N("StructTreeRoot")), undefined);
  assert.equal(r.detail.tagsRemovedWhole, true);
});

// ── 고침 1(검토 task-8c-review.md I1): 구조 트리의 남김 판정은 "확실히 그려짐"만 쓴다 — 문서 어디엔가 읽지 못하는 내용이 있어도 ──

/** 풀 수 없는 폼(/FlateDecode 쓰레기 바이트) — 이것이 있는 쪽은 다 읽지 못한다 */
const badForm = (ctx: PDFContext): PDFRef =>
  ctx.register(PDFRawStream.of(ctx.obj({ Type: "XObject", Subtype: "Form", BBox: [0, 0, 10, 10], Filter: "FlateDecode" }), Uint8Array.of(1, 2, 3, 4, 5, 6)));
/** 쪽 i 의 /XObject 에 이름 하나를 더한다(keepFm0 이 거짓이면 Fm0 을 뺀다) */
function addBadForm(doc: PDFDocument, ctx: PDFContext, i: number, keepFm0: boolean): void {
  const xo = ctx.lookup(doc.getPage(i).node.Resources()!.get(N("XObject")), PDFDict);
  xo.set(N("Fx"), badForm(ctx));
  if (!keepFm0) xo.delete(N("Fm0"));
}

test("(고침 1 P7) 쪽 3 에 풀 수 없는 폼이 있어도, 지운 그림을 그리지 않는 다른 쪽 OBJR 은 빠지고 원래 표본·대체 글이 결과에 없다", async () => {
  let im!: PDFRef;
  const bytes = await imagePdf((ctx): ImagePage[] => [
    { content: IMG_DRAW, xobjects: { Im0: (im = addFlateImage(ctx, GRAY8, GRAY)) } }, { content: "", xobjects: {} }, { content: "q /Fx Do Q", xobjects: { Fx: badForm(ctx) } },
  ], (doc, pages) => void figureTree(doc, [{ page: pages[0]!, image: im }, { page: pages[1]!, image: im }]));
  const r = await saved(bytes, [["a:0", [10, 10, 110, 110]]]);
  assert.equal(await appearsAnywhere(r.bytes, GRAY8), false, "원래 그림이 결과에 남았다");
  assert.equal(await appearsAnywhere(r.bytes, "FIG-ALT-1"), false);
  assert.equal(r.detail.redactions!.imageObjectsKept, 0);
});

test("(고침 1 P11) 다른 쪽에 풀 수 없는 폼이 있어도, /ParentTree 로만 닿는 MCR 이 원래 F 를 붙잡으면 구조 정보를 통째로 뺀다", async () => {
  const bytes = await taggedDoc([DRAW, "q /Fx Do Q"], { StructParents: 5 }, (t) => {
    const hidden = elem(t, { K: mcr(t, 0) });
    return { top: [], nums: [[5, t.ctx.obj([hidden])]], nextKey: 6 };
  }, FORM_MC, (doc, ctx) => addBadForm(doc, ctx, 1, false));
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false, "원래 F 가 결과에 남았다");
  assert.equal(r.detail.tagsRemovedWhole, true);
  assert.equal(r.detail.redactions!.formObjectsKept, 0);
});

test("(고침 1 P12) 다른 쪽에 풀 수 없는 폼이 있어도, F 를 그리지 않는 그 쪽의 MCR 은 빠지고 원래 F·그 요소의 대체 글이 결과에 없다", async () => {
  const bytes = await taggedDoc([DRAW, "q /Fx Do Q"], { StructParents: 5 }, (t) => {
    const e0 = elem(t, { K: mcr(t, 0), ActualText: PDFString.of("P12-0") });
    const e1 = elem(t, { K: mcr(t, 1), ActualText: PDFString.of("P12-1") });
    return { top: [e0, e1], nums: [[5, t.ctx.obj([e0])]], nextKey: 6 };
  }, FORM_MC, (doc, ctx) => addBadForm(doc, ctx, 1, false));
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false, "원래 F 가 결과에 남았다");
  assert.equal(await appearsAnywhere(r.bytes, "P12-1"), false);
  assert.equal(r.detail.redactions!.formObjectsKept, 0);
  assert.ok((await reopen(r.bytes)).catalog.has(N("StructTreeRoot")), "구조 트리는 남는다");
});

test("(고침 1) 읽지 못하는 폼이 원래 F 를 정말 가리킬 수 있으면(물려받는 쪽 자원에 Fm0) F 는 자원 쓸기 규칙으로 남아 formObjectsKept 1 — 구조 트리의 MCR 은 빠지고 그 대체 글도 없다(B1 의 그림 OBJR 과 같은 동작)", async () => {
  const bytes = await taggedDoc([DRAW, "q /Fx Do Q"], { StructParents: 5 }, (t) => {
    const e0 = elem(t, { K: mcr(t, 0), ActualText: PDFString.of("KEPT-0") });
    const e1 = elem(t, { K: mcr(t, 1), ActualText: PDFString.of("KEPT-1") });
    return { top: [e0, e1], nums: [[5, t.ctx.obj([e0])]], nextKey: 6 };
  }, FORM_MC, (doc, ctx) => addBadForm(doc, ctx, 1, true));
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(r.detail.redactions!.formObjectsKept, 1, "남은 원래 F 를 사실대로 센다");
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), true, "쪽 2 자원이 F 를 가리키므로 남는다");
  const doc = await reopen(r.bytes);
  const { top } = treeOf(doc);
  const original = xobjectRefs(doc, 1).get("Fm0");
  assert.ok(original !== undefined);
  assert.ok(top.every((e) => mcrsOf(doc, e).every((m) => m.get(N("Stm")) !== original)), "원래 F 를 가리키는 MCR 이 남았다");
  assert.equal(top.length, 1, "쪽 2 MCR 하나뿐인 요소는 빠지고, 쪽 1 요소는 사본을 가리키는 MCR 로 남는다");
  for (const s of ["KEPT-0", "KEPT-1"]) assert.equal(await appearsAnywhere(r.bytes, s), false, s);
});

test("(고침 1) 그림판: 읽지 못하는 폼이 쪽 2 자원의 지운 그림을 가리킬 수 있으면 그림은 남아 imageObjectsKept 1 — 쪽 2 OBJR 은 빠지고 대체 글도 없다(B1 keepKid 와 같은 결과)", async () => {
  let im!: PDFRef;
  const bytes = await imagePdf((ctx): ImagePage[] => {
    im = addFlateImage(ctx, GRAY8, GRAY);
    return [{ content: IMG_DRAW, xobjects: { Im0: im } }, { content: "q /Fx Do Q", xobjects: { Im0: im, Fx: badForm(ctx) } }];
  }, (doc, pages) => void figureTree(doc, [{ page: pages[0]!, image: im }, { page: pages[1]!, image: im }]));
  const r = await saved(bytes, [["a:0", [10, 10, 110, 110]]]);
  assert.equal(r.detail.redactions!.imageObjectsKept, 1, "남은 원래 그림을 사실대로 센다");
  assert.equal(await appearsAnywhere(r.bytes, GRAY8), true, "쪽 2 자원이 그림을 가리키므로 남는다");
  for (const s of ["FIG-ALT-0", "FIG-ALT-1"]) assert.equal(await appearsAnywhere(r.bytes, s), false, s);
  const doc = await reopen(r.bytes);
  assert.ok(doc.catalog.has(N("StructTreeRoot")));
  assert.equal(treeOf(doc).top.length, 0, "두 Figure 모두 OBJR 하나뿐이라 빠진다");
});

// ── 최종 고침 재검토 N1: OBJR 이 원래 폼(사본을 뜬 폼 XObject)을 가리키면 MCR /Stm 과 같은 규칙 ──

const FORM_TEXT = "BT /F1 20 Tf 0 0 Td (XAB) Tj ET";
/** 쪽 i 의 Figure 요소(OBJR /Obj 원래 폼, /Alt alt) */
const formFigure = (t: Parameters<Parameters<typeof taggedDoc>[2]>[0], i: number, alt: string): PDFRef =>
  t.ctx.register(t.ctx.obj({ Type: "StructElem", S: "Figure", P: t.root, Pg: t.pages[i]!, K: t.ctx.obj({ Type: "OBJR", Obj: t.form, Pg: t.pages[i]! }), Alt: PDFString.of(alt) } as never));

test("(최종 고침 재검토 N1) 그 쪽 OBJR 이 원래 폼을 가리키면 OBJR 이 빠지고 요소의 /Alt 도 없다 — 원래 폼 내용이 결과에 없고 formObjectsKept 0", async () => {
  const bytes = await taggedDoc([DRAW], { StructParent: 0 }, (t) => {
    const fig = formFigure(t, 0, "FORM-ALT");
    return { top: [fig], nums: [[0, fig]], nextKey: 1 };
  }, FORM_TEXT);
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false, "원래 폼 내용이 결과에 남았다");
  assert.equal(await appearsAnywhere(r.bytes, "FORM-ALT"), false, "원래 폼 OBJR 요소의 대체 글이 남았다");
  assert.equal(r.detail.redactions?.formObjectsKept, 0);
});

test("(최종 고침 재검토 N1) 원래 폼이 다른 쪽에 남아도 가린 쪽 OBJR 은 빠지고 그 /Alt 도 없다, 가리지 않은 쪽 OBJR·대체 글은 남는다", async () => {
  const bytes = await taggedDoc([DRAW, DRAW], { StructParent: 0 }, (t) => {
    const a = formFigure(t, 0, "FORM-ALT-0"), b = formFigure(t, 1, "FORM-KEEP-1");
    return { top: [a, b], nums: [[0, a]], nextKey: 1 };
  }, FORM_TEXT);
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, "FORM-ALT-0"), false, "가린 쪽 요소의 대체 글이 남았다");
  assert.equal(await appearsAnywhere(r.bytes, "FORM-KEEP-1"), true, "가리지 않은 쪽 요소의 대체 글");
  assert.equal(r.detail.redactions?.formObjectsKept, 1, "원래 폼은 쪽 2 가 그려 남는다");
});

test("(최종 고침 재검토 N1) /ParentTree 로만 닿는 요소의 OBJR 이 원래 폼을 붙잡으면 구조 정보를 통째로 뺀다(안전판)", async () => {
  const bytes = await taggedDoc([DRAW], { StructParent: 0 }, (t) => {
    const hidden = formFigure(t, 0, "FORM-ALT");
    return { top: [], nums: [[0, hidden]], nextKey: 1 };
  }, FORM_TEXT);
  const r = await saved(bytes, [["a:0", AREA_A]]);
  assert.equal(await appearsAnywhere(r.bytes, "(XAB)"), false, "원래 폼 내용이 결과에 남았다");
  assert.equal((await reopen(r.bytes)).catalog.get(N("StructTreeRoot")), undefined);
  assert.equal(r.detail.tagsRemovedWhole, true);
});
