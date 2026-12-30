// 가리기 쓰기 부품(5단계 B1 과제 6a — redact-write.ts): 대상 만들기(개정 1 I3)·report 갈래·진행·선반 없는 길(I5)·꼴 검사.
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyPageFacts, emptyWhole } from "../core/redact-report.ts";
import { PDFName } from "@cantoo/pdf-lib";
import type { DocState } from "../core/doc-state.ts";
import { buildDocument } from "./build.ts";
import { EngineError } from "./errors.ts";
import { readPageContent } from "./page-content.ts";
import { boxOps, paint, redactTargets, writeRedactions } from "./redact-write.ts";
import { RedactImageStore } from "./redact-image-store.ts";
import { session } from "./test-support/build-check.ts";
import { nodeCMaps, textOf } from "./test-support/line-docs.ts";
import { AREA_A, TEXT, addRawXObject, redactDoc, reopen, withArea } from "./test-support/redact-docs.ts";

const FORM_AREA = [310, 310, 320, 320] as const;

async function fixture() {
  // /Subtype 없는 XObject(D16 — 폼 모드에서도 겹친 영역만 form 으로 막는다. 과제 8b 가 폼 사본을 켜서 /Form 은 더 막지 않는다)
  const bytes = await redactDoc([`${TEXT} q 1 0 0 1 300 300 cm /Fm0 Do Q`, TEXT], (doc) => addRawXObject(doc, 0, "0 0 50 50 re f", [0, 0, 50, 50]));
  const { state } = await session([["a", bytes]]);
  return { pdf: await reopen(bytes), state };
}

test("redactTargets: 적용된 영역이 있는 쪽만, 사용자 공간 영역·쪽 상자·꼬리", async () => {
  const { pdf, state } = await fixture();
  const s = withArea(withArea(state, "a:0", AREA_A), "a:1", AREA_A, false);
  const refs = pdf.getPages().map((p) => p.ref);
  const tail = refs[1]!; // 아무 ref — 짝만 본다
  const targets = redactTargets(pdf.context, refs, s.order, s, new Map([[refs[0]!, tail]]));
  assert.equal(targets.length, 1);
  assert.deepEqual({ page: targets[0]!.page, box: targets[0]!.box, tail: targets[0]!.tail, areas: targets[0]!.areas }, { page: "a:0", box: [0, 0, 612, 792], tail, areas: [{ id: 1, rect: AREA_A }] });
  assert.throws(() => redactTargets(pdf.context, refs.slice(1), s.order, s, new Map()), EngineError);
});

test("redactTargets: 영역 목록의 꼴이 깨지면 MALFORMED(internal)", async () => {
  const { pdf, state } = await fixture();
  const refs = pdf.getPages().map((p) => p.ref);
  const bad = { ...state, redactions: { "a:0": [{ id: 1, rect: [0, 0, 0.1, 0.1], applied: true, origin: "drawn" }] } } as unknown as DocState;
  assert.throws(() => redactTargets(pdf.context, refs, bad.order, bad, new Map()), (e: unknown) => e instanceof EngineError && e.code === "internal");
});

test("report 갈래: 막힌 영역은 보고만 하고 안 막힌 영역은 쓴다, 쪽마다 진행", async () => {
  const { pdf, state } = await fixture();
  const s = withArea(withArea(withArea(state, "a:0", AREA_A), "a:0", [...FORM_AREA]), "a:1", AREA_A);
  const targets = redactTargets(pdf.context, pdf.getPages().map((p) => p.ref), s.order, s, new Map());
  const done: number[] = [];
  const r = await writeRedactions(pdf, targets, "report", { loadCMap: nodeCMaps, images: new RedactImageStore(null) }, (n) => void done.push(n));
  assert.deepEqual(done, [1, 2]);
  assert.deepEqual(r.reports[0]!.areas.map((a) => [a.id, a.blocked, a.counts.glyphs]), [[1, null, 1], [2, "form", 0]]);
  assert.deepEqual(r.written.map((w) => w.target.page), ["a:0", "a:1"]);
  const content = textOf(readPageContent(pdf.context, pdf.getPage(0).node)!.bytes);
  assert.ok(content.endsWith(`${boxOps([AREA_A])}\n\n`), content);
});

test("apply 갈래: 막힌 영역이 있으면 쪽·영역·까닭을 담아 redact-blocked", async () => {
  const { pdf, state } = await fixture();
  const s = withArea(withArea(state, "a:0", AREA_A), "a:0", [...FORM_AREA]);
  const targets = redactTargets(pdf.context, pdf.getPages().map((p) => p.ref), s.order, s, new Map());
  await assert.rejects(writeRedactions(pdf, targets, "apply", { loadCMap: nodeCMaps, images: new RedactImageStore(null) }), (e: unknown) =>
    e instanceof EngineError && e.code === "redact-blocked" && JSON.stringify(e.redact) === JSON.stringify({ pages: [{ page: "a:0", areas: [{ id: 2, reason: "form" }] }] }));
});

test("선반 없는 다시 쓰기 길에 적용된 영역이 있으면 internal(개정 1 I5)", async () => {
  const bytes = await redactDoc([TEXT]);
  const { sources, state } = await session([["a", bytes]]);
  await assert.rejects(buildDocument(sources, withArea(state, "a:0", AREA_A)), (e: unknown) => e instanceof EngineError && e.code === "internal");
  assert.equal((await buildDocument(sources, withArea(state, "a:0", AREA_A, false))).identity, true);
});

test("상자 없이 지울 것이 있는 계획은 internal(셈과 파일이 어긋나는 길 방어 — 6a 검토 Minor 2)", async () => {
  const { pdf } = await fixture();
  const leaf = pdf.getPage(1).node;
  const content = readPageContent(pdf.context, leaf)!;
  const plan = { report: { areas: [], pageBlocked: null, ...emptyPageFacts() }, patches: [{ start: 0, end: 2, bytes: new Uint8Array() }], annots: [], goneImageNames: [], removedImageNames: [], propertyRenames: [], boxes: [], touchedMcids: [], rewrites: [], whole: emptyWhole() };
  const before = leaf.get(PDFName.of("Contents"));
  assert.throws(() => paint(pdf.context, leaf, content, plan), (e: unknown) => e instanceof EngineError && e.code === "internal");
  assert.equal(leaf.get(PDFName.of("Contents")), before, "던지기 전에 쪽을 고치지 않는다");
  assert.equal(paint(pdf.context, leaf, content, { ...plan, patches: [] }), true);
});

