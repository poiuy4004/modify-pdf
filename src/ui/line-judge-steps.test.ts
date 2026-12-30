// 4단계 A 과제 13 수정 1: 미리 판정 훅(useLineJudge)의 판단 — 무엇을 할지, 진행을 어떻게 적을지.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { LineInfo } from "../core/line-info.ts";
import { judgeStart, nextProgress, runJudge } from "./line-judge-steps.ts";
import { createLineSession, type LineDraft } from "./line-session.ts";
import type { GlyphSetProgress } from "../app/line-flow.ts";
import type { LineJudgement } from "../core/line-info.ts";
import { lineInfoOf } from "../core/test-support/line-info.ts";

const LINE: LineInfo = lineInfoOf({ line: 2, print: "0".repeat(16), text: "가나", box: [0, 0, 1, 1], order: 0, block: null, size: 10, fontName: "F", verdict: null, overAnnots: false });
const d = (over: Partial<LineDraft>): LineDraft => ({ page: "p", line: LINE, text: "가나다", status: "editing", judgement: null, stale: false, progress: null, awaiting: null, ...over });

test("judgeStart: 쓰는 중·판정 중에만 — 원래 글과 같으면 판정을 지우고(clear), 다르면 판정한다(judge). 끝내는 중·거절·실패·초안 없음은 idle", () => {
  assert.equal(judgeStart(null), "idle");
  assert.equal(judgeStart(d({})), "judge");
  assert.equal(judgeStart(d({ status: "judging" })), "judge");
  assert.equal(judgeStart(d({ text: "가나" })), "clear");
  for (const status of ["settling", "refused", "failed"] as const) assert.equal(judgeStart(d({ status })), "idle", status);
});

test("nextProgress: 같은 총량이면 줄지 않는다, 총량이 바뀌면 새 값, 다 차면 바로 걷는다(null — 100% 로 머무르지 않는다)", () => {
  assert.deepEqual(nextProgress(null, { next: 16, total: 60 }), { next: 16, total: 60 });
  assert.deepEqual(nextProgress({ next: 32, total: 60 }, { next: 16, total: 60 }), { next: 32, total: 60 }, "줄지 않는다");
  assert.deepEqual(nextProgress({ next: 32, total: 60 }, { next: 48, total: 60 }), { next: 48, total: 60 });
  assert.deepEqual(nextProgress({ next: 32, total: 60 }, { next: 5, total: 70 }), { next: 5, total: 70 }, "다른 총량");
  assert.equal(nextProgress({ next: 48, total: 60 }, { next: 60, total: 60 }), null);
  assert.equal(nextProgress(null, { next: 0, total: 0 }), null, "할 것이 없으면 바를 두지 않는다");
});

const OK: LineJudgement = { ok: true, verdict: { tags: ["shifted"], erased: 0, overflow: false }, unchanged: false };

function fakeFlow() {
  let progress!: (p: GlyphSetProgress) => void, prepared!: () => void, answer!: (j: LineJudgement) => void;
  const flow = {
    prepare: (_page: string, on: (p: GlyphSetProgress) => void) => new Promise<void>((r) => ((progress = on), (prepared = r))),
    judge: () => new Promise<LineJudgement>((r) => (answer = r)),
  };
  return { flow, progress: (p: GlyphSetProgress) => progress(p), prepared: () => prepared(), answer: (j: LineJudgement) => answer(j) };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

test("runJudge(과제 13 수정 1 I3): 준비(첫 묶음 진행 전)부터 판정 중 — 진행이 오면 진행, 다 하면 걷고 판정 → 쓰는 중 + 판정", async () => {
  const session = createLineSession();
  session.start("p", LINE);
  session.patch({ text: "가나다", stale: true });
  const f = fakeFlow();
  const run = runJudge(f.flow as never, session, session.get()!, new AbortController().signal);
  assert.equal(session.get()?.status, "judging", "준비 앞에서 곧바로");
  assert.equal(session.get()?.progress, null);
  f.progress({ next: 16, total: 60 });
  assert.deepEqual(session.get()?.progress, { next: 16, total: 60 });
  f.prepared();
  await tick();
  assert.equal(session.get()?.progress, null);
  assert.equal(session.get()?.status, "judging");
  f.answer(OK);
  await run;
  assert.equal(session.get()?.status, "editing");
  assert.equal(session.get()?.judgement, OK);
  assert.equal(session.get()?.stale, false);
});

test("runJudge: 스스로 끊은 요청(던져도)은 실패로 적지 않는다. 끊기지 않은 오류는 failed", async () => {
  const session = createLineSession();
  session.start("p", LINE);
  const ac = new AbortController();
  const boom = { prepare: async () => { ac.abort(); throw new Error("cancelled"); }, judge: async () => OK };
  await runJudge(boom as never, session, session.get()!, ac.signal);
  assert.notEqual(session.get()?.status, "failed");
  const fail = { prepare: async () => { throw new Error("엔진"); }, judge: async () => OK };
  await runJudge(fail as never, session, session.get()!, new AbortController().signal);
  assert.equal(session.get()?.status, "failed");
});

test("judgeStart(4단계 B 과제 10): 글이 같아도 서식이 들어갈 때와 다르면 판정한다. 글을 모두 지운 초안의 서식은 보지 않는다(D1)", () => {
  assert.equal(judgeStart(d({ text: "가나", format: { bold: true } })), "judge");
  assert.equal(judgeStart(d({ text: "가나", line: { ...LINE, format: { bold: true } }, format: { bold: true } })), "clear");
  assert.equal(judgeStart(d({ text: "가나", line: { ...LINE, format: { bold: true } } })), "judge", "서식을 걷은 것도 바뀜");
  const erased = { ...LINE, text: "" };
  assert.equal(judgeStart(d({ text: "", line: erased, format: { bold: true } })), "clear", "빈 글에는 서식이 실리지 않는다");
});

test("runJudge(4단계 B 과제 10): 초안의 서식을 미리 판정에 싣는다(빈 글이면 싣지 않는다)", async () => {
  const session = createLineSession();
  session.start("p", LINE);
  session.patch({ text: "가나다", format: { color: "#ff0000" } });
  const seen: unknown[][] = [];
  const flow = { prepare: async () => {}, judge: async (...a: unknown[]) => (seen.push(a), OK) };
  const ac = new AbortController();
  await runJudge(flow as never, session, session.get()!, ac.signal);
  assert.deepEqual(seen[0], ["p", LINE, "가나다", ac.signal, { color: "#ff0000" }]);
  session.patch({ text: "" });
  await runJudge(flow as never, session, session.get()!, ac.signal);
  assert.deepEqual(seen[1], ["p", LINE, "", ac.signal, undefined]);
});

test("runJudge(4단계 C 과제 11): 초안의 font 를 미리 판정에 싣는다(없으면 싣지 않는다)", async () => {
  const session = createLineSession();
  session.start("p", LINE);
  const seen: unknown[][] = [];
  const flow = { prepare: async () => {}, judge: async (...a: unknown[]) => (seen.push(a), OK) };
  const font = { key: "owned:serif-400", tag: "imported", name: "나눔명조" } as const;
  await runJudge(flow as never, session, { ...session.get()!, text: "가나힣", font }, new AbortController().signal);
  assert.deepEqual(seen[0]![5], font);
  await runJudge(flow as never, session, { ...session.get()!, text: "가나힣" }, new AbortController().signal);
  assert.equal(seen[1]![5], undefined);
});

test("I2(과제 11 수정 2 — 검토 장면): 조각 둘인 줄에서 조각 A 로 imported 를 고른 뒤 조각 B 에 새 글자 — 판정이 '가져온 글자'로 받아져도 초안에는 glyph-missing(B 까지의 needs)이 남고, 그 조각들로 고른 뒤에야 받아진다", async () => {
  const slot = (key: string) => ({ key, baseName: "NotoSerifKR-Regular", embedded: true, kind: "type0" as const, serif: false, bold: false, judgeable: true });
  const font = { key: "owned:serif-400", tag: "imported", name: "본명조 보통" } as const;
  const imported: LineJudgement = {
    ok: true, unchanged: false, verdict: { tags: ["imported"], erased: 0, overflow: false, added: 2, fontName: "본명조 보통" },
    addedSlots: [{ slot: slot("A"), chars: ["힣"] }, { slot: slot("B"), chars: ["뷁"] }],
  };
  const session = createLineSession();
  session.start("p", LINE);
  session.patch({ text: "가힣나뷁", font, fontSlots: ["A"] });
  const flow = { prepare: async () => {}, judge: async () => imported };
  await runJudge(flow as never, session, session.get()!, new AbortController().signal);
  const j = session.get()!.judgement!;
  assert.ok(!j.ok && j.reason === "glyph-missing", "가져온 글자가 보이지 않는다");
  assert.deepEqual(j.needs!.map((n) => n.slot.key), ["A", "B"]);
  session.patch({ font, fontSlots: ["A", "B"] }); // 흐름이 두 조각 모두로 다시 판정해 고름
  await runJudge(flow as never, session, session.get()!, new AbortController().signal);
  assert.equal(session.get()!.judgement, imported);
});
