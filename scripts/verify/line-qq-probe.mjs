// 서식 거절 가운데 q/Q 몫 재기(4단계 B 과제 12a 0·3단계 — 과제 5 의 line-size-probe.mjs 를 넓혀 쓴다): 고칠 수 있는 줄마다 색·굵게·크기 서식을
// 걸었을 때 범위 훑기(scanSpan)와 계획(planFormat)이 내는 결과를 세고, q/Q 때문에 거절되는 줄을 범위 안 q/Q 의 꼴(spanQShape — 균형·아래로 걸침·
// 위로 걸침·둘 다)로 나눈다. 판정은 엔진 함수를 그대로 쓴다 — 규칙을 이 파일에 다시 적지 않는다. 쪽 내용은 **파싱만** 한다(편집·저장·그리기 없음).
// 줄 하나·서식 하나의 갈래: ok(범위·계획을 지나감 — 꼴 none 이면 q/Q 없음, balanced 면 균형 블록을 품고 받음), qq(범위 훑기가 q/Q 로 거절 — 꼴별),
// other(그 밖 명령으로 범위 거절 — 원인별), plan(범위는 받지만 계획이 거절 — 까닭별). **ok 는 범위·계획 기준이다** — 넣은 뒤 확인(①~⑦·줄 끝)과
// 넘침은 재지 않는다(편집·저장이 필요 — verify:lines 몫).
// 두 무게: 줄(모든 줄을 더함 — 줄 많은 문서가 지배)과 문서(문서마다 갈래 수 ÷ 고칠 수 있는 줄을 더함 — verify:lines 처럼 문서당 같은 무게).
// 판정 경로(과제 12a 3단계): 문서마다 고칠 수 있는 줄 가운데 고르게 JUDGE_PER_DOC 줄을 골라 실제 서식 단계(applyLineFormats — 계획·넣은 뒤 확인
// ①~⑦·줄 끝 확인·넘침)로 판정한 결과도 센다(저장·그리기는 하지 않는다).
// 이 PC 를 지키는 규칙: 표본은 신뢰하지 않는 데이터 — 파싱만, 문서마다 새 자식 프로세스(runWatched·CHILD_LIMITS), 하나씩.
// 사용: node scripts/verify/line-qq-probe.mjs → verification-out/stage4b/qq-probe.json(커밋하지 않는다).
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { pageCommands, scanSpan, spanQShape } from "../../src/engine/line-format-span.ts";
import { planFormat } from "../../src/engine/line-format-plan.ts";
import { applyLineFormats } from "../../src/engine/line-format-apply.ts";
import { relayoutLine } from "../../src/engine/line-apply.ts";
import { CHILD_LIMITS, OUT, lastJsonLine } from "./common.mjs";
import { runWatched } from "./proc.mjs";
import { probeTargets } from "./line-size-probe.mjs";

/** 재는 서식(정규형 — 색은 아무 새 색, 크기는 흔한 배율) */
export const NEEDS = Object.freeze({
  color: { need: { color: true, bold: false, size: false }, format: { color: "#ff0000" } },
  bold: { need: { color: false, bold: true, size: false }, format: { bold: true } },
  size: { need: { color: false, bold: false, size: true }, format: { scale: 1.5 } },
});
/** q/Q 가 원인인 범위 거절인가 — 옛 규칙(q·Q 를 받지 않음)의 원인 이름과 새 규칙(걸친 q/Q)의 원인 이름 둘 다 */
const isQq = (cause) => cause === "q" || cause === "Q" || cause.startsWith("q/Q");

/** 줄 하나·서식 하나의 갈래 { kind, sub, shape }(순수 — 엔진의 쪽 모형 위에서) */
export function classifyFormat(model, line, cmds, key) {
  const { need, format } = NEEDS[key];
  const shape = spanQShape(model.content, model.read, line.first, line.last, cmds);
  const trace = {};
  const r = scanSpan(model.content, model.read, line.first, line.last, need, line.n, trace, cmds);
  if (!r.ok) {
    const cause = trace.cause ?? "?";
    return isQq(cause) ? { kind: "qq", sub: shape, shape } : { kind: "other", sub: cause, shape };
  }
  const kindOf = (name) => model.deps.res.colorSpaceKind(name);
  const plan = planFormat({ content: model.content, read: model.read, span: r.span, format, kindOf });
  return plan.ok ? { kind: "ok", sub: shape, shape } : { kind: "plan", sub: plan.reason, shape };
}

/** 문서마다 판정 경로로 돌리는 줄 수 */
export const JUDGE_PER_DOC = 10;

/** 줄 하나·서식 하나를 실제 서식 단계로 판정한 결과: "ok" 또는 거절 까닭 */
export function judgeFormat(model, line, key) {
  const l = model.lines[line];
  const r = applyLineFormats(model, [{ line, print: l.print, text: l.text, format: NEEDS[key].format }], relayoutLine);
  const o = r.outcomes[0];
  return o.ok ? "ok" : o.reason;
}

/** 0..n−1 에서 고르게 k 개(n ≤ k 면 모두) — 차례대로 */
export function evenPick(n, k) {
  if (n <= k) return Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: k }, (_, i) => Math.floor((i * n) / k));
}

/** 서식 하나의 빈 셈: 갈래마다 하위 열쇠 → 줄 수 */
const newNeed = () => ({ ok: {}, qq: {}, other: {}, plan: {} });
export const newCounts = () => ({
  pages: 0, unreadablePages: 0, lines: 0, editable: 0, needs: { color: newNeed(), bold: newNeed(), size: newNeed() },
  judgedLines: 0, judged: { color: {}, bold: {}, size: {} },
});
const bump = (map, key, n = 1) => { map[key] = (map[key] ?? 0) + n; };

/** 쪽 모형 하나를 셈에 더한다(model 이 null 이면 읽지 못한 쪽). 고칠 수 있는 줄 = 줄 묶기의 block 이 없는 줄. 명령은 쪽마다 한 번 훑는다 */
export function addPage(counts, model) {
  counts.pages++;
  if (model === null) { counts.unreadablePages++; return counts; }
  const cmds = pageCommands(model.content);
  for (const line of model.lines) {
    counts.lines++;
    if (line.block !== null) continue;
    counts.editable++;
    for (const key of Object.keys(NEEDS)) {
      const c = classifyFormat(model, line, cmds, key);
      bump(counts.needs[key][c.kind], c.sub);
    }
  }
  return counts;
}

const sum = (map) => Object.values(map).reduce((a, b) => a + b, 0);
const ratio = (a, b) => (b === 0 ? null : a / b);

/**
 * 서식 하나의 셈 → 비율. refused = qq + other + plan. qqShare·balancedShare = 거절 가운데 q/Q·균형 q/Q 몫, shapes = q/Q 거절의 꼴별 몫,
 * okBalanced = 균형 q/Q 를 품고 받은 줄
 */
export function rates(n, editable) {
  const qq = sum(n.qq), refused = qq + sum(n.other) + sum(n.plan);
  return {
    editable, refused, refusedRate: ratio(refused, editable), qq, qqShare: ratio(qq, refused),
    balancedShare: ratio(n.qq.balanced ?? 0, refused), okBalanced: n.ok.balanced ?? 0,
    shapes: Object.fromEntries(["balanced", "down", "up", "both"].map((s) => [s, ratio(n.qq[s] ?? 0, qq)])),
  };
}

/** 문서별 결과 → 두 무게의 전체. 문서 무게는 문서마다 셈 ÷ 고칠 수 있는 줄을 더한 것(고칠 수 있는 줄이 없는 문서는 뺀다) */
export function summarize(docs) {
  const read = docs.filter((d) => d.counts !== undefined), byLine = newCounts(), byDoc = newCounts();
  for (const d of read) {
    const c = d.counts;
    for (const k of ["pages", "unreadablePages", "lines", "editable"]) byLine[k] += c[k];
    if (c.editable > 0) byDoc.editable += 1;
    for (const key of Object.keys(NEEDS)) for (const kind of ["ok", "qq", "other", "plan"]) for (const [sub, v] of Object.entries(c.needs[key][kind])) {
      bump(byLine.needs[key][kind], sub, v);
      if (c.editable > 0) bump(byDoc.needs[key][kind], sub, v / c.editable);
    }
  }
  for (const d of read) {
    const c = d.counts;
    byLine.judgedLines += c.judgedLines;
    if (c.judgedLines > 0) byDoc.judgedLines += 1;
    for (const key of Object.keys(NEEDS)) for (const [why, v] of Object.entries(c.judged[key])) {
      bump(byLine.judged[key], why, v);
      if (c.judgedLines > 0) bump(byDoc.judged[key], why, v / c.judgedLines);
    }
  }
  const judgedView = (c) => Object.fromEntries(Object.keys(NEEDS).map((key) => [key, { lines: c.judgedLines, refusedRate: ratio(c.judgedLines - (c.judged[key].ok ?? 0), c.judgedLines), reasons: c.judged[key] }]));
  const view = (c) => Object.fromEntries(Object.keys(NEEDS).map((key) => [key, { ...rates(c.needs[key], c.editable), counts: c.needs[key] }]));
  return {
    docs: read.length, skipped: docs.length - read.length, pages: byLine.pages, unreadablePages: byLine.unreadablePages, lines: byLine.lines, editable: byLine.editable,
    byLine: view(byLine), byDoc: view(byDoc), judgedByLine: judgedView(byLine), judgedByDoc: judgedView(byDoc),
  };
}

/** 자식: 문서 하나를 열어 모든 쪽을 파싱해 센다. 마지막 줄에 JSON 한 줄 */
async function child(job) {
  const { openDocument } = await import("../../src/engine/open.ts");
  const { LineShelf } = await import("../../src/engine/line-shelf.ts");
  const { nodeCMapLoader } = await import("./object-session.mjs");
  const { readFileSync } = await import("node:fs");
  const out = (r) => process.stdout.write(`${JSON.stringify(r)}\n`);
  let doc;
  try {
    doc = await openDocument(new Uint8Array(readFileSync(job.path)), undefined);
  } catch (e) {
    return out({ skip: `열지 못함(${e instanceof Error ? e.message : e})` });
  }
  const lines = await new LineShelf(nodeCMapLoader).of("probe", doc);
  const counts = newCounts();
  const editable = [];
  for (let i = 0; i < doc.pages.length; i++) {
    const model = (await lines.page(i)).model;
    addPage(counts, model);
    for (const l of model?.lines ?? []) if (l.block === null) editable.push([i, l.n]);
  }
  for (const k of evenPick(editable.length, JUDGE_PER_DOC)) {
    const [page, line] = editable[k];
    const model = (await lines.page(page)).model;
    counts.judgedLines++;
    for (const key of Object.keys(NEEDS)) bump(counts.judged[key], judgeFormat(model, line, key));
  }
  out({ counts });
}

const pct = (r) => (r === null ? "—" : `${(r * 100).toFixed(1)}%`);

async function main() {
  const outDir = join(OUT, "stage4b");
  mkdirSync(outDir, { recursive: true });
  const docs = [];
  for (const t of await probeTargets(join(outDir, "fixtures"))) { // 하나씩(메모리)
    const size = statSync(t.path).size;
    if (size > CHILD_LIMITS.maxBytes) { docs.push({ ...t, skip: `크기 ${size}B > 한도` }); continue; }
    const run = await runWatched(process.execPath, [import.meta.filename, "--child", JSON.stringify({ path: t.path })], { timeoutMs: CHILD_LIMITS.baseTimeoutMs * 2, rssLimitBytes: CHILD_LIMITS.engineRss });
    const r = run.timedOut || run.rssExceeded ? { skip: run.timedOut ? "시간 초과" : "RSS 한도" } : lastJsonLine(run.stdout) ?? { skip: `출력 없음: ${run.stderr.trim().slice(-200)}` };
    docs.push({ name: t.name, group: t.group, ...r });
    const c = r.counts;
    console.log(`${t.name}\t${c ? `줄 ${c.editable} · 색 q/Q ${sum(c.needs.color.qq)}(균형 ${c.needs.color.qq.balanced ?? 0}) · 색 받음 ${sum(c.needs.color.ok)}` : `SKIP ${r.skip}`}`);
  }
  const summary = summarize(docs);
  const name = process.argv.includes("--after") ? "qq-probe-after.json" : "qq-probe.json";
  writeFileSync(join(outDir, name), `${JSON.stringify({ summary, docs }, null, 2)}\n`);
  console.log(`전체: 문서 ${summary.docs}(SKIP ${summary.skipped}) · 고칠 수 있는 줄 ${summary.editable}`);
  for (const w of ["byLine", "byDoc"]) for (const key of Object.keys(NEEDS)) {
    const s = summary[w][key];
    console.log(`  ${w} ${key}: 거절 ${pct(s.refusedRate)} · 거절 가운데 q/Q ${pct(s.qqShare)} · 균형 ${pct(s.balancedShare)} · q/Q 꼴 ${JSON.stringify(Object.fromEntries(Object.entries(s.shapes).map(([k, v]) => [k, pct(v)])))} · 균형 받음 ${s.okBalanced}`);
  }
  for (const w of ["judgedByLine", "judgedByDoc"]) for (const key of Object.keys(NEEDS)) {
    const s = summary[w][key];
    console.log(`  ${w} ${key}: 판정 줄 ${s.lines} · 거절 ${pct(s.refusedRate)} · ${JSON.stringify(Object.fromEntries(Object.entries(s.reasons).map(([k, v]) => [k, Number(v.toFixed(2))])))}`);
  }
  console.log(`→ verification-out/stage4b/${name}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const at = process.argv.indexOf("--child");
  if (at >= 0) await child(JSON.parse(process.argv[at + 1]));
  else await main();
}
