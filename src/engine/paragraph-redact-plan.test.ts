// 문단 편집이 있는 쪽의 가리기 계획·미리보기(5단계 D 과제 15 고침 1회차 — 검토 I1, D35·위험 21): 문단 줄에 걸친 영역의 가리기 계획(report)과 화면 미리보기는
// 그 영역 때문에 거절되는(blocked/redacted) 문단만 빼고 계산한다. 저장(build)은 그대로 line-edit-refused 다(사용자가 [원래대로] 로 치울 때까지).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DocState } from "../core/doc-state.ts";
import type { LinePageInfo } from "../core/line-info.ts";
import type { ParagraphEdit } from "../core/paragraph-edits.ts";
import type { RedactPlanResult } from "../core/redact-report.ts";
import { addRedaction, markApplied } from "../core/redactions.ts";
import type { EngineResponse } from "./protocol.ts";
import { PDFName } from "@cantoo/pdf-lib";
import { redactDoc, redactSession } from "./test-support/redact-docs.ts";

const PARA = "BT /F1 10 Tf 12 TL 100 700 Td (AAA BBB) Tj T* (CCC AA) Tj T* (BBB) Tj ET BT /F1 10 Tf 100 600 Td (ABC) Tj ET";
const OVER_LINE_0: [number, number, number, number] = [95, 697, 130, 706]; // 문단 첫 줄("AAA BBB")에 걸친다
const FAR: [number, number, number, number] = [400, 100, 420, 120];
const EMPTY = { images: {}, fonts: {} };

/** acroForm: 카탈로그에 /AcroForm 을 단다 — 미리보기가 subset 길(rewritePipeline·lineInfoFor)로 간다(page-preview.ts 머리 주석, preview-shelf.ts) */
async function setup(acroForm = false) {
  const t = await redactSession(await redactDoc([PARA], acroForm ? (doc, ctx) => doc.catalog.set(PDFName.of("AcroForm"), ctx.obj({ Fields: [] })) : undefined));
  const info = (await t.ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] })) as unknown as { result: LinePageInfo };
  const lines = [0, 1, 2], prints = lines.map((n) => info.result.lines[n]!.print), text = "AAA BBB CC BB BBB";
  const j = (await t.ask({ type: "paragraph-judge", sourceId: "a", index: 0, edit: { lines, prints, text }, others: [], lines: [] })) as unknown as { result: { ok: boolean; verdict: ParagraphEdit["verdict"] } };
  assert.equal(j.result.ok, true, JSON.stringify(j));
  const edit: ParagraphEdit = { lines, prints, text, verdict: j.result.verdict };
  const withPara: DocState = { ...t.state, paragraphEdits: { "a:0": [edit] } };
  assert.equal((await t.build(withPara)).ok, true, "가리기 없이는 저장된다");
  const plan = async (state: DocState, rect: [number, number, number, number]) => {
    const a = addRedaction(state, "a:0", rect)!;
    const r = await t.ask({ type: "redact-plan", sourceId: "a", state: a.state, candidates: { "a:0": [a.id] }, assets: EMPTY });
    return { r, a };
  };
  return { t, withPara, plan };
}

const planOf = (r: EngineResponse): RedactPlanResult => {
  assert.equal(r.ok, true, JSON.stringify(r).slice(0, 300));
  return (r as unknown as { result: RedactPlanResult }).result;
};
const codeOf = (r: EngineResponse) => (r as unknown as { error?: { code: string } }).error?.code;

test("가리기 계획: 문단 줄에 걸친 영역도 계획이 된다 — 셈은 문단 편집이 없는 상태와 같다", async () => {
  const { withPara, plan } = await setup();
  const over = await plan(withPara, OVER_LINE_0);
  const plain = await plan({ ...withPara, paragraphEdits: {} }, OVER_LINE_0);
  assert.deepEqual(planOf(over.r), planOf(plain.r));
  assert.equal(planOf((await plan(withPara, FAR)).r) !== undefined, true, "먼 영역도 그대로 된다");
});

test("적용 뒤: 저장은 여전히 line-edit-refused, 화면 미리보기는 되고 그 문단의 paragraphs 가 없다(받아지지 않는 표시)", async () => {
  const { t, withPara, plan } = await setup();
  const { a } = await plan(withPara, OVER_LINE_0);
  const applied = markApplied(a.state, { "a:0": [a.id] });
  assert.equal(codeOf(await t.build(applied)), "line-edit-refused");
  const p = await t.preview(applied, "a:0");
  assert.equal(p.ok, true, JSON.stringify(p).slice(0, 300));
  const lines = (p as unknown as { result: { lines?: LinePageInfo } }).result.lines;
  assert.equal(lines?.paragraphs, undefined);
  assert.ok(lines === undefined || lines.lines.every((l) => l.paragraph === undefined));
});

test("먼 영역을 적용한 문단 쪽: 저장·미리보기는 문단을 그대로 받는다(빼지 않는다)", async () => {
  const { t, withPara, plan } = await setup();
  const { a } = await plan(withPara, FAR);
  const applied = markApplied(a.state, { "a:0": [a.id] });
  assert.equal((await t.build(applied)).ok, true);
  const p = await t.preview(applied, "a:0");
  assert.deepEqual((p as unknown as { result: { lines: LinePageInfo } }).result.lines.paragraphs!.map((x) => x.lines), [[0, 1, 2]]);
});

test("subset 미리보기 길(/AcroForm 문서 — 고침 2 R-m1): 적용 뒤 미리보기도 되고 그 문단의 paragraphs 가 없다, 먼 영역이면 문단을 받는다", async () => {
  const { t, withPara, plan } = await setup(true);
  const over = await plan(withPara, OVER_LINE_0);
  const applied = markApplied(over.a.state, { "a:0": [over.a.id] });
  assert.equal(codeOf(await t.build(applied)), "line-edit-refused");
  const p = await t.preview(applied, "a:0");
  assert.equal(p.ok, true, JSON.stringify(p).slice(0, 300));
  const lines = (p as unknown as { result: { lines?: LinePageInfo } }).result.lines;
  assert.equal(lines?.paragraphs, undefined);
  const far = await plan(withPara, FAR);
  const farP = await t.preview(markApplied(far.a.state, { "a:0": [far.a.id] }), "a:0");
  assert.deepEqual((farP as unknown as { result: { lines: LinePageInfo } }).result.lines.paragraphs!.map((x) => x.lines), [[0, 1, 2]]);
});

// 과제 12 이월(과제 16): 원본 줄은 하나도 가려지지 않고 **늘어난 줄 자리만** 적용된 영역에 닿은 저장된 문단 — 후보(원본 사슬만 본다)로는 알 수 없으므로
// 판정(다시 열기 전 확인 reopenRefusal 이 보내는 것과 같은 요청)이 blocked(redacted) 여야 저장된 글이 입력란·저장본으로 나가지 않는다(D35 — 진짜 엔진·세션)
test("늘어난 줄만 가려진 저장된 문단: 후보는 사슬을 주지만 판정은 blocked(redacted), 저장은 line-edit-refused, 미리보기는 그 문단을 뺀다(D35 — 과제 12 이월)", async () => {
  const t = await redactSession(await redactDoc([PARA]));
  const info = (await t.ask({ type: "line-info", sourceId: "a", index: 0, rotation: 0, edits: [] })) as unknown as { result: LinePageInfo };
  const lines = [0, 1, 2], prints = lines.map((n) => info.result.lines[n]!.print), text = "AAA BBB CCC AA BBB AAA CCC"; // 넷째 줄 "CCC" 가 기준선 664 에 늘어난다
  const judge = async (redactions?: readonly (readonly number[])[]) => ((await t.ask({ type: "paragraph-judge", sourceId: "a", index: 0, edit: { lines, prints, text }, others: [], lines: [], ...(redactions ? { redactions } : {}) })) as unknown as { result: { ok: boolean; verdict: ParagraphEdit["verdict"]; flow: { box: number[] }[] } }).result;
  const free = await judge();
  assert.equal(free.ok, true, JSON.stringify(free));
  assert.equal(free.verdict.grown, 1);
  const [gx0, gy0, gx1, gy1] = free.flow[3]!.box as [number, number, number, number];
  const GROWN_ONLY: [number, number, number, number] = [gx0 - 2, gy0 + 0.5, gx1 + 5, gy1 - 0.5];
  for (const n of lines) assert.ok(info.result.lines[n]!.box[1] > GROWN_ONLY[3], `원본 줄 ${n} 은 영역에 닿지 않는다`);
  assert.deepEqual((await t.ask({ type: "paragraph-candidate", sourceId: "a", index: 0, line: 0, redactions: [GROWN_ONLY] }) as unknown as { result: unknown }).result, { chain: [0, 1, 2], refusal: null });
  assert.deepEqual(await judge([GROWN_ONLY]), { ok: false, reason: "blocked", line: 0, block: "redacted" });
  const withPara: DocState = { ...t.state, paragraphEdits: { "a:0": [{ lines, prints, text, verdict: free.verdict }] } };
  assert.equal((await t.build(withPara)).ok, true, "가리기 없이는 저장된다");
  const a = addRedaction(withPara, "a:0", GROWN_ONLY)!;
  const applied = markApplied(a.state, { "a:0": [a.id] });
  assert.equal(codeOf(await t.build(applied)), "line-edit-refused");
  const p = await t.preview(applied, "a:0");
  assert.equal(p.ok, true, JSON.stringify(p).slice(0, 300));
  assert.equal((p as unknown as { result: { lines?: LinePageInfo } }).result.lines?.paragraphs, undefined);
});
