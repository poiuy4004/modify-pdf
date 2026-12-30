// 4단계 B 성능(과제 12 — 조정자 요구 1): 서식 단계(src/engine/line-format-apply.ts formatStep)의 비용을 단계별로 따로 잰다. 앞 과제들이 넘긴 것:
// 줄 끝 확인(checkLineEnds — 서식이 있는 쪽의 다시 읽기, 과제 4), ⑦ 합성 대조(composePatches + 원본에 적용 + 바이트 견주기, 과제 3·6), 확인 거절 재시도
// (거절된 서식 편집을 빼고 글 단계부터 다시 — 최악 O(거절 수 × 내용 길이)). 엔진 함수를 formatStep 과 같은 차례로 직접 불러 첫 차례 하나를 쪼개 잰다
// (같은 계산을 다시 적은 것이 아니라 같은 함수를 부른다 — 결과는 쓰지 않고 시간만 본다). 재시도 몫 = 고른 편집 전체 − 받아진 편집만의 applyLineFormats.
// 쪽 모형은 엔진과 같은 읽기(openDocument → LineShelf — line-facts.mjs openFacts).
import { applyLineEdits } from "../../src/engine/line-apply.ts";
import { applyLineFormats } from "../../src/engine/line-format-apply.ts";
import { pageCommands, scanSpan } from "../../src/engine/line-format-span.ts";
import { planFormat, rgbOperands } from "../../src/engine/line-format-plan.ts";
import { formatJobs } from "../../src/engine/line-format-targets.ts";
import { verifyFormats } from "../../src/engine/line-format-verify.ts";
import { checkLineEnds } from "../../src/engine/line-format-tail.ts";
import { readGlyphs } from "../../src/engine/line-glyphs.ts";
import { groupLines } from "../../src/engine/line-group.ts";
import { applyPatches, composePatches } from "../../src/engine/line-patch.ts";
import { relayoutLine } from "../../src/engine/line-relayout.ts";

const FORMATS = { color: { color: "#c0392b" }, bold: { bold: true }, size: { scale: 1.25 } };
const LINES_PER_PAGE = 3;
const ms = (t0) => performance.now() - t0;

/** formatStep 의 첫 차례를 단계별로(ms). 서식 줄이 범위·계획에서 거절되면 그 뒤 단계는 재지 않는다(엔진도 거기서 멈춘다) */
function stepParts(model, edits) {
  const t = {}, keep = edits.map((_, i) => i);
  let t0 = performance.now();
  const result = applyLineEdits(model, edits, relayoutLine);
  t.text = ms(t0);
  t0 = performance.now();
  const { jobs } = formatJobs(model, edits, keep, result);
  const cmds = pageCommands(result.content);
  const kindOf = (name) => model.deps.res.colorSpaceKind(name);
  const planned = [];
  for (const job of jobs) {
    const span = scanSpan(result.content, result.after, job.first, job.last, { color: job.format.color !== undefined, bold: job.format.bold === true, size: job.format.scale !== undefined }, job.line, undefined, cmds);
    const plan = span.ok ? planFormat({ content: result.content, read: result.after, span: span.span, format: job.format, kindOf }) : span;
    if (plan.ok) planned.push({ job, patches: plan.patches });
  }
  t.plan = ms(t0);
  if (planned.length === 0 || planned.length < jobs.length) return t;
  const patches = planned.flatMap((p) => p.patches);
  t0 = performance.now();
  const content = applyPatches(result.content, patches);
  const after = readGlyphs(content, model.deps.res);
  t.reread = ms(t0);
  if (after === null) return t;
  t0 = performance.now();
  const targets = planned.map(({ job }) => ({ line: job.line, first: job.first, last: job.last, format: job.format, expectFill: job.format.color === undefined ? null : `DeviceRGB|rg ${rgbOperands(job.format.color)}` }));
  verifyFormats(result.after, after, groupLines(result.after, model.deps.rotate), targets, model.deps.rotate);
  t.verify = ms(t0);
  t0 = performance.now();
  checkLineEnds(result.content, content, result.after, model.deps.res, planned.map((p) => ({ line: p.job.line, last: p.job.last, patches: p.patches })));
  t.tail = ms(t0);
  t0 = performance.now();
  const joined = composePatches(model.content, result.patches, patches);
  const same = applyPatches(model.content, joined);
  t.compose = ms(t0);
  t.composeSame = same.length === content.length && same.every((v, i) => v === content[i]);
  return t;
}

/** 쪽 모형 하나·갈래 하나: 고칠 수 있는 줄 앞 LINES_PER_PAGE 개에 서식 → { total, once(받아진 것만), refused, parts } */
function measureKind(model, kind) {
  const lines = model.lines.filter((l) => l.block === null && l.text.trim() !== "").slice(0, LINES_PER_PAGE);
  if (lines.length === 0) return null;
  const edits = lines.map((l) => ({ line: l.n, print: l.print, text: l.text, format: FORMATS[kind] }));
  let t0 = performance.now();
  const all = applyLineFormats(model, edits, relayoutLine);
  const total = ms(t0);
  const okEdits = edits.filter((_, i) => all.outcomes[i]?.ok === true);
  t0 = performance.now();
  if (okEdits.length > 0) applyLineFormats(model, okEdits, relayoutLine);
  const once = okEdits.length > 0 ? ms(t0) : 0;
  return { total, once, refused: edits.length - okEdits.length, parts: okEdits.length > 0 ? stepParts(model, okEdits) : null };
}

/** 문서 하나(facts = openFacts 결과, pages = 잴 쪽들): 갈래·쪽마다 측정 목록 */
export async function measureFormatSteps(facts, pages) {
  const out = { color: [], bold: [], size: [] };
  for (const i of pages) {
    const model = await facts.model(i);
    if (model === null) continue;
    for (const kind of Object.keys(out)) {
      const r = measureKind(model, kind);
      if (r !== null) out[kind].push({ page: i, bytes: model.content.length, ...r });
    }
  }
  return out;
}
