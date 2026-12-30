// 가린 줄(5단계 B1 과제 8 — 계획 D25′·I11·M2): 줄 정보·바꾸기 요청이 적용 영역(쪽 공간)을 실어 오면, 글자 판정 상자가 걸친 줄은
// block "redacted" 와 빈 글로 낸다. 바꾸기는 찾기 단계부터 그 줄을 보지 않는다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PDFDict, PDFName, type PDFDocument } from "@cantoo/pdf-lib";
import { createSession } from "./session.ts";
import type { EngineRequest, EngineResponse } from "./protocol.ts";
import { MALFORMED_REQUEST_TEXT } from "./errors.ts";
import { pageResources } from "./build-resource-graph.ts";
import { linePageInfo } from "./line-apply.ts";
import { createFontReader } from "./line-font.ts";
import { resourceView } from "./line-resources.ts";
import { readPageContent } from "./page-content.ts";
import { formGlyphJudges } from "./redact-form-glyphs.ts";
import { judgeFormCalls, planFormCalls } from "./redact-form-plan.ts";
import { readFormCalls } from "./redact-form-read.ts";
import { CopyBudget } from "./redact-image-plan.ts";
import { redactLines } from "./redact-lines.ts";
import { scanPage, type ScanItem } from "./redact-scan.ts";
import { lineDoc, modelOf, nodeCMaps, simpleFont, widthsOf } from "./test-support/line-docs.ts";
import { BAND, formLineDoc } from "./test-support/redact-form-line-docs.ts";

const W = widthsOf({ A: 600, B: 600, C: 600, W: 900 }, 32, 126);
// 줄 0 "ABA"(100,700) · 줄 1 "AB"(100,680) · 줄 2 "CW"(50,50), 크기 10
const PAGE = "BT /F1 10 Tf 100 700 Td (ABA) Tj 0 -20 Td (AB) Tj ET BT /F1 10 Tf 50 50 Td (CW) Tj ET";
/** 줄 0 만 덮는 쪽 공간 사각형(상자 원점 0 일 때) */
const OVER_LINE0 = [95, 698, 130, 712];
/** 줄 2 의 "W" 한 글자만 걸치는 사각형 */
const OVER_W = [58, 48, 70, 60];

async function opened(pages: readonly string[] = [PAGE], tweak?: (doc: PDFDocument) => void) {
  const doc = await lineDoc(pages, (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  tweak?.(doc);
  const bytes = await doc.save({ useObjectStreams: false });
  const s = createSession({ now: () => new Date(0), onInternalError: () => {}, loadCMap: nodeCMaps });
  let id = 0;
  const ask = async (r: Record<string, unknown>) => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  assert.equal((await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer })).ok, true);
  return ask;
}
const ok = <T,>(r: EngineResponse): T => { assert.equal(r.ok, true, JSON.stringify(r)); return (r as unknown as { result: T }).result; };
type Info = { lines: { line: number; print: string; text: string; block: string | null; verdict: unknown }[]; block: string | null };
const lineInfo = (redactions?: unknown, edits: unknown[] = []) =>
  ({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits, ...(redactions !== undefined ? { redactions } : {}) });

test("line-info: 적용 영역에 걸친 줄은 redacted·빈 글, 걸치지 않은 줄은 그대로", async () => {
  const ask = await opened();
  const info = ok<Info>(await ask(lineInfo([OVER_LINE0])));
  assert.deepEqual(info.lines.map((l) => [l.line, l.text, l.block]), [[0, "", "redacted"], [1, "AB", null], [2, "CW", null]]);
  // 지문은 그대로 둔다(편집 값이 그 줄을 가리키는 열쇠 — 화면에 보이지 않는다)
  const plain = ok<Info>(await ask(lineInfo()));
  assert.equal(info.lines[0]!.print, plain.lines[0]!.print);
});

test("line-info: 영역이 없거나 빈 목록이면 지금과 같다", async () => {
  const ask = await opened();
  const plain = ok<Info>(await ask(lineInfo()));
  assert.deepEqual(ok<Info>(await ask(lineInfo([]))), plain);
  assert.deepEqual(plain.lines.map((l) => [l.text, l.block]), [["ABA", null], ["AB", null], ["CW", null]]);
});

test("line-info: 한 글자만 걸쳐도 줄 전체가 redacted 이고, 받은 답 어디에도 가린 글이 없다(C2)", async () => {
  const ask = await opened();
  const r = await ask(lineInfo([OVER_W]));
  const info = ok<Info>(r);
  assert.deepEqual(info.lines.map((l) => [l.text, l.block]), [["ABA", null], ["AB", null], ["", "redacted"]]);
  assert.equal(JSON.stringify(r).includes("CW"), false);
});

test("line-info: 고친 줄도 걸치면 편집 글을 비운다(판정은 그대로)", async () => {
  const ask = await opened();
  const plain = ok<Info>(await ask(lineInfo()));
  const edits = [{ line: 0, print: plain.lines[0]!.print, text: "ACA" }];
  const info = ok<Info>(await ask(lineInfo([OVER_LINE0], edits)));
  assert.deepEqual([info.lines[0]!.text, info.lines[0]!.block], ["", "redacted"]);
  assert.notEqual(info.lines[0]!.verdict, null);
  assert.equal(JSON.stringify(info).includes("ACA"), false);
});

test("line-info: 영역은 쪽 공간 — 엔진이 쪽 상자 원점을 더해 사용자 공간으로 바꾼다(M2)", async () => {
  // 상자 원점 (100, 100): 사용자 공간 (200, 800) 의 줄은 쪽 공간 (100, 700)
  const ask = await opened(["BT /F1 10 Tf 200 800 Td (ABA) Tj ET"], (doc) => doc.getPage(0).node.set(PDFName.of("MediaBox"), doc.context.obj([100, 100, 712, 892])));
  assert.deepEqual(ok<Info>(await ask(lineInfo([OVER_LINE0]))).lines.map((l) => l.block), ["redacted"]);
  // 사용자 공간 좌표를 그대로 보내면(쪽 공간으로 (195, 795…) — 사용자 (295, 895…)) 걸치지 않는다
  assert.deepEqual(ok<Info>(await ask(lineInfo([[195, 798, 230, 812]]))).lines.map((l) => l.block), [null]);
});

test("line-info: 영역의 꼴이 틀리면 MALFORMED", async () => {
  const ask = await opened();
  for (const bad of [{}, [[0, 0, 1]], [[0, 0, "1", 1]], [[0, 0, Infinity, 5]], [[10, 10, 0, 0]], "x"]) {
    const r = await ask(lineInfo(bad));
    assert.equal(r.ok, false, JSON.stringify(bad));
    assert.equal((r as { error: { message: string } }).error.message, MALFORMED_REQUEST_TEXT);
  }
});

type Replace = { places: { line: number }[]; changes: { line: number }[] | null; block: string | null };
const replace = (judge: boolean, redactions?: unknown) => ({
  type: "line-replace", sourceId: "a", index: 0, rotation: 0, query: "A", replacement: "C", edits: [], judge, ...(redactions !== undefined ? { redactions } : {}),
});

test("line-replace: 가린 줄은 찾기 단계부터 곳이 없다(I11 — 그 줄의 글로 맞추지 않는다)", async () => {
  const ask = await opened();
  assert.deepEqual(ok<Replace>(await ask(replace(false))).places.map((p) => p.line), [0, 0, 1]);
  assert.deepEqual(ok<Replace>(await ask(replace(false, [OVER_LINE0]))).places.map((p) => p.line), [1]);
  const judged = ok<Replace>(await ask(replace(true, [OVER_LINE0])));
  assert.deepEqual(judged.places.map((p) => p.line), [1]);
  assert.deepEqual(judged.changes?.map((c) => c.line), [1]);
});

test("line-replace: 영역의 꼴이 틀리면 MALFORMED", async () => {
  const ask = await opened();
  const r = await ask(replace(false, [[0, 0, 1]]));
  assert.equal(r.ok, false);
});

// ── 5단계 B2 과제 8a(D33·개정 1 I13·변이 R39): 폼 안 글자의 걸침을 계획과 같은 판정 상자로 ──

/** 쪽 글자 줄(100,700) 하나와, (300,300) 에서 부른 폼 Fm0 안의 글자 줄(AB) 하나 */
async function formLines() {
  const doc = await formLineDoc();
  const ctx = doc.context;
  const leaf = doc.getPage(0).node;
  const model = await modelOf(doc);
  const resources = pageResources(ctx, leaf);
  const content = readPageContent(ctx, leaf)!.bytes;
  const res = await resourceView(ctx, resources, createFontReader(ctx, nodeCMaps));
  const tree = readFormCalls(ctx, content, resources, res, scanPage(ctx, content, resources) as readonly ScanItem[]);
  assert.ok("calls" in tree);
  const info = linePageInfo(model, [], null, { rotation: 0, annots: [] });
  return { model, info, ctx, calls: tree.calls };
}

test("(8a-12) 폼 안 글자: /FontBBox 띠에만 걸친 영역 — 계획이 그 글자를 빼고 줄 정보에도 그 글이 없다(copy). 판정에 없는 폼 안 글자는 넓게 막는다", async () => {
  const { model, info, ctx, calls } = await formLines();
  assert.deepEqual(info.lines.map((l) => l.text), ["CW", "AB"]);
  // 계획이 그 글자(호출 1 의 A)를 뺀다
  const j = judgeFormCalls(ctx, calls, [{ id: 1, rect: BAND }]);
  const p = planFormCalls(j, new Set([1]), 0, new Map(), new CopyBudget(1, 1));
  assert.ok(p !== "unreadable" && !("limit" in p));
  assert.deepEqual(p.removedGlyphs.map((g) => [g.call, g.glyph]), [[1, 0]]);
  // copy: 같은 판정 상자로 줄을 막는다
  const judges = formGlyphJudges(model.read, calls);
  assert.ok(judges !== null);
  const copy = redactLines(model, info, [BAND], judges);
  assert.deepEqual(copy.lines.map((l) => [l.text, l.block]), [["CW", null], ["", "redacted"]]);
  // 5단계 B2 과제 10: 옛 B1 갈래(판정을 주지 않으면 줄 잉크로만 봐 그대로 — 틈)는 지웠다. 판정 목록에 그 글자가 없으면(빈 판정)
  // 계획과 같은 상자를 모르므로 영역이 쪽과 겹치기만 해도 그 줄을 막는다(더 막는 쪽)
  assert.deepEqual(redactLines(model, info, [BAND], new Map()).lines.map((l) => [l.text, l.block]), [["CW", null], ["", "redacted"]]);
});

test("(8a-12′) 판정을 얻지 못하면(form-limit 등 — unknown) 폼 안 글자가 든 줄은 영역이 쪽과 겹치기만 해도 막는다", async () => {
  const { model, info } = await formLines();
  const far: readonly [number, number, number, number] = [10, 10, 20, 20];
  assert.deepEqual(redactLines(model, info, [far], "unknown").lines.map((l) => [l.text, l.block]), [["CW", null], ["", "redacted"]]);
  // 쪽 밖 영역은 겹치지 않는다
  assert.equal(redactLines(model, info, [[1000, 1000, 1010, 1010]], "unknown"), info);
});

// ── 5단계 B2 과제 8b(8a 검토 M2·연결 1): 줄 정보 요청이 원본 내용의 폼 안 판정(formGlyphJudges) 또는 "unknown" 을 넘긴다 ──

/** formLines 와 같은 쪽을 세션으로 연다. calls 개 Fm0 그리기(첫째는 (300,300), 나머지는 (300,100) — 같은 폼) */
async function openedForms(calls: number) {
  const doc = await formLineDoc(calls);
  const bytes = await doc.save({ useObjectStreams: false });
  const s = createSession({ now: () => new Date(0), onInternalError: () => {}, loadCMap: nodeCMaps });
  let id = 0;
  const ask = async (r: Record<string, unknown>) => (await s.handle({ id: ++id, ...r } as EngineRequest)).response;
  assert.equal((await ask({ type: "open", sourceId: "a", bytes: bytes.slice().buffer })).ok, true);
  return ask;
}

test("(8b 연결 1) line-info 끝에서 끝: 폼 안 글자의 /FontBBox 띠에 걸친 영역은 그 줄을 막는다(계획과 같은 판정 — B1 줄 잉크로는 못 막던 틈)", async () => {
  const ask = await openedForms(1);
  const info = ok<Info>(await ask(lineInfo([BAND])));
  assert.deepEqual(info.lines.map((l) => [l.text, l.block]), [["CW", null], ["", "redacted"]]);
});

test("(8b 연결 1·8a 검토 M2) line-info 끝에서 끝: form-limit 쪽(호출 수 상한)이면 폼 안 글자가 든 줄은 먼 영역에도 막힌다(unknown)", async () => {
  const ask = await openedForms(257); // REDACT_FORM_CALLS_PER_PAGE(256) 를 넘는다
  const far = [10, 10, 20, 20];
  const info = ok<Info>(await ask(lineInfo([far])));
  assert.ok(info.lines.length >= 2, JSON.stringify(info.lines.map((l) => l.text)));
  assert.deepEqual(info.lines.filter((l) => l.block === null).map((l) => l.text), ["CW"], "쪽 글자 줄만 남는다");
});

test("(8b 고침 1 — 검토 I2) line-replace 끝에서 끝: 폼 안 글자의 /FontBBox 띠에 걸친 영역이면 그 줄의 글로 찾지 않는다(계획과 같은 판정)", async () => {
  const ask = await openedForms(1);
  const find = (redactions?: unknown) => ({ type: "line-replace", sourceId: "a", index: 0, rotation: 0, query: "AB", replacement: "BA", edits: [], judge: false, ...(redactions !== undefined ? { redactions } : {}) });
  assert.deepEqual(ok<Replace>(await ask(find())).places.map((p) => p.line), [1], "영역 없이는 폼 줄에서 찾는다");
  assert.deepEqual(ok<Replace>(await ask(find([BAND]))).places, []);
});

test("redactedOn(5단계 D 과제 9 — D35): 답한 줄 번호 = redactLines 가 redacted 로 덮은 줄 번호, 영역은 사용자 공간. 영역이 없으면 빈 것", async () => {
  const { LineShelf } = await import("./line-shelf.ts");
  const { openDocument } = await import("./open.ts");
  const { userAreas } = await import("./redact-areas.ts");
  const { formJudgesOf } = await import("./redact-line-forms.ts");
  const { redactedOn } = await import("./redact-lines.ts");
  const doc = await lineDoc([PAGE], (c) => ({ F1: simpleFont(c, { widths: W, embedded: true }) }));
  const lines = await new LineShelf(nodeCMaps).of("a", await openDocument(await doc.save({ useObjectStreams: false })));
  const model = (await lines.page(0)).model!;
  for (const rects of [[OVER_LINE0], [OVER_W], [OVER_LINE0, OVER_W]] as const) {
    const areas = userAreas(lines, 0, rects as never);
    const info = redactLines(model, linePageInfo(model, [], null, { rotation: 0, annots: [] }), areas, formJudgesOf(lines, 0, model, areas));
    const want = info.lines.filter((l) => l.block === "redacted").map((l) => l.line);
    const got = redactedOn(lines, 0, model, rects as never);
    assert.deepEqual([...got.lines].sort(), want, JSON.stringify(rects));
    assert.deepEqual(got.areas, areas);
  }
  const none = redactedOn(lines, 0, model, []);
  assert.deepEqual([none.lines.size, none.areas], [0, []]);
});
