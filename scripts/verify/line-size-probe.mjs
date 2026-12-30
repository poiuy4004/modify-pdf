// 크기 거절 비율 재기(4단계 B 과제 5 Step 0 — 사전 검토 I5, 조정자 판정; 과제 5 확장 라운드 1a 에서 새 규칙·원인별 셈을 더했다): 고칠 수 있는 줄
// 가운데 크기 서식이 줄 안 명령 때문에 format-ops 로 거절될 줄의 비율을 문서별·전체로 낸다 — 지금 규칙(Tm·T*·BT·ET·Tz·'·" 가 막고 Td·TD 는 받는다)과
// 확장 전 규칙(Td·TD 도 막던 — sizeBefore) 둘 다.
// 쪽 내용을 **파싱만** 한다: 엔진과 같은 읽기(openDocument → LineShelf → 쪽 모형 = 글자 읽기 + 줄 묶기)와 엔진의 범위 훑기(scanSpan)·
// 크기 거절 표(sizeBlockers·sizeMoves)·크기 계획(sizeParts)을 그대로 쓴다 — 같은 규칙을 이 파일에 다시 적지 않는다. 편집·저장·그리기는 하지 않는다.
// 줄 하나의 갈래: other = 크기와 무관하게 이미 서식을 받지 못함(색도 거절 — 원인 명령은 otherByCause), size = 색은 받지만 크기 범위 규칙이 거절,
// plan = 범위는 받지만 크기 계획(sizeParts — Td 를 읽지 못함·폭 모름·세로 글꼴·글꼴 이름 없음)이 거절, ok = 범위 규칙과 계획을 지나감.
// **ok 는 범위·계획 기준이다** — 넣은 뒤 다시 읽어 확인(D10 ①~⑦, 줄 끝 확인)과 넘침은 재지 않는다(그것까지는 편집·저장이 필요하다).
// 비율 = size ÷ 고칠 수 있는 줄(그리고 참고로 size ÷ (size + plan + ok)).
// 이 PC 를 지키는 규칙: 표본은 신뢰하지 않는 데이터 — 실행하지 않고 파싱만, 문서마다 새 자식 프로세스(runWatched·CHILD_LIMITS), 하나씩.
// 사용: node scripts/verify/line-size-probe.mjs → verification-out/stage4b/size-probe.json(커밋하지 않는다).
//       시험 문서 넷(line-fixture*.pdf — verification-out/stage4b/fixtures 에 새로 쓴다) + samples/public/*.pdf.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { scanSpan, sizeBlockers, sizeMoves } from "../../src/engine/line-format-span.ts";
import { sizeParts } from "../../src/engine/line-format-size.ts";
import { CHILD_LIMITS, OUT, SAMPLES, lastJsonLine } from "./common.mjs";
import { runWatched } from "./proc.mjs";

const COLOR = { color: true, bold: false, size: false };

/** 계획을 시험할 배율(크기를 키우는 흔한 값 — 계획의 거절은 배율과 무관한 짜임에서 나온다) */
const PROBE_SCALE = 1.5;

/**
 * 줄 하나의 갈래(순수 — 엔진의 쪽 모형 위에서): { kind: "other" | "size" | "plan" | "ok", blockers, moves, before, cause }.
 * blockers = 지금 규칙에서 크기를 막는 연산자, moves = 줄 안 Td·TD(나온 차례), before = 확장 전 규칙이면 크기 거절이었는가,
 * cause = other 의 원인(scanSpan 이 거절한 첫 명령 — SpanTrace)
 */
export function classifyLine(model, line) {
  const trace = {};
  const r = scanSpan(model.content, model.read, line.first, line.last, COLOR, line.n, trace);
  if (!r.ok) return { kind: "other", blockers: [], moves: [], before: false, cause: trace.cause ?? "?" };
  const blockers = sizeBlockers(r.span.ops), moves = sizeMoves(r.span.ops);
  const before = blockers.length > 0 || moves.length > 0;
  if (blockers.length > 0) return { kind: "size", blockers, moves, before, cause: null };
  const plan = sizeParts(model.content, model.read, r.span, PROBE_SCALE);
  return { kind: typeof plan === "string" ? "plan" : "ok", blockers, moves, before, cause: null };
}

/**
 * 빈 셈. byOp = 연산자마다 그것이 든 줄 수, byCombo = 크기를 막은 연산자 묶음마다 줄 수(지금 규칙), sizeBefore = 확장 전 규칙의 크기 거절,
 * movesAccepted = 줄 안 Td·TD 가 있는데 지금 받는 줄(ok), otherByCause = 색 범위로도 받지 못하는 줄의 원인별 줄 수(과제 12 근거)
 */
export const newCounts = () => ({
  pages: 0, unreadablePages: 0, lines: 0, editable: 0, other: 0, size: 0, plan: 0, ok: 0, sizeBefore: 0, movesAccepted: 0,
  byOp: {}, byCombo: {}, otherByCause: {},
});

/** 연산자 묶음의 열쇠(정렬해 + 로 잇는다) */
export const comboKey = (ops) => [...ops].sort().join("+");
const bump = (map, key) => { map[key] = (map[key] ?? 0) + 1; };

/** 쪽 모형 하나를 셈에 더한다(model 이 null 이면 읽지 못한 쪽). 고칠 수 있는 줄 = 줄 묶기의 block 이 없는 줄 */
export function addPage(counts, model) {
  counts.pages++;
  if (model === null) { counts.unreadablePages++; return counts; }
  for (const line of model.lines) {
    counts.lines++;
    if (line.block !== null) continue;
    counts.editable++;
    const c = classifyLine(model, line);
    counts[c.kind]++;
    if (c.before) counts.sizeBefore++;
    if (c.kind === "ok" && c.moves.length > 0) counts.movesAccepted++;
    if (c.cause !== null) bump(counts.otherByCause, c.cause);
    for (const op of c.blockers) bump(counts.byOp, op);
    if (c.blockers.length > 0) bump(counts.byCombo, comboKey(c.blockers));
  }
  return counts;
}

/** 백분율 글(null 이면 —) */
const pct = (r) => (r === null ? "—" : `${(r * 100).toFixed(1)}%`);
/** 비율(분모 0 이면 null) */
const ratio = (a, b) => (b === 0 ? null : a / b);
/**
 * 셈 → 비율을 단 셈. sizeRate = size ÷ 고칠 수 있는 줄(지금 규칙의 범위 거절), refusedRate = (size + plan) ÷ 고칠 수 있는 줄(계획 거절까지),
 * sizeBeforeRate = 확장 전 규칙, sizeOfFormattable = size ÷ (size + plan + ok)
 */
export const withRates = (c) => ({
  ...c,
  sizeRate: ratio(c.size, c.editable), refusedRate: ratio(c.size + c.plan, c.editable), sizeBeforeRate: ratio(c.sizeBefore, c.editable),
  sizeOfFormattable: ratio(c.size, c.size + c.plan + c.ok), otherRate: ratio(c.other, c.editable),
});

/** 문서별 결과 → 전체(읽은 문서만 더한다 — SKIP·실패는 수에 넣지 않고 따로 센다) */
export function summarize(docs) {
  const total = newCounts();
  for (const d of docs) {
    if (d.counts === undefined) continue;
    for (const k of ["pages", "unreadablePages", "lines", "editable", "other", "size", "plan", "ok", "sizeBefore", "movesAccepted"]) total[k] += d.counts[k];
    for (const key of ["byOp", "byCombo", "otherByCause"]) for (const [k, n] of Object.entries(d.counts[key])) total[key][k] = (total[key][k] ?? 0) + n;
  }
  return { docs: docs.filter((d) => d.counts !== undefined).length, skipped: docs.filter((d) => d.counts === undefined).length, ...withRates(total) };
}

/** 자식: 문서 하나를 열어 모든 쪽을 파싱해 센다. 마지막 줄에 JSON 한 줄 */
async function child(job) {
  const { openDocument } = await import("../../src/engine/open.ts");
  const { LineShelf } = await import("../../src/engine/line-shelf.ts");
  const { nodeCMapLoader } = await import("./object-session.mjs");
  const out = (r) => process.stdout.write(`${JSON.stringify(r)}\n`);
  let doc;
  try {
    doc = await openDocument(new Uint8Array(readFileSync(job.path)), undefined);
  } catch (e) {
    return out({ skip: `열지 못함(${e instanceof Error ? e.message : e})` });
  }
  const lines = await new LineShelf(nodeCMapLoader).of("probe", doc);
  const counts = newCounts();
  for (let i = 0; i < doc.pages.length; i++) addPage(counts, (await lines.page(i)).model);
  out({ counts: withRates(counts) });
}

/** 재기 대상: 시험 문서 넷(새로 씀) + samples/public/*.pdf — q/Q 재기(line-qq-probe.mjs)도 쓴다 */
export async function probeTargets(dir) {
  const { FIXTURE_BUILDERS, fixtureName, writeLineFixtures } = await import("./line-fixture.mjs");
  await writeLineFixtures(dir);
  const fixtures = Object.keys(FIXTURE_BUILDERS).map((v) => ({ name: fixtureName(v), group: "line-fixture", path: join(dir, fixtureName(v)) }));
  const samples = existsSync(SAMPLES) ? readdirSync(SAMPLES).filter((f) => f.toLowerCase().endsWith(".pdf")).sort().map((f) => ({ name: f, group: "sample", path: join(SAMPLES, f) })) : [];
  return [...fixtures, ...samples];
}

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
    console.log(`${t.name}\t${c ? `줄 ${c.editable} · 크기 거절 ${c.size}+계획 ${c.plan} (${pct(c.refusedRate)}, 전 ${pct(c.sizeBeforeRate)}) · 그 밖 거절 ${c.other}` : `SKIP ${r.skip}`}`);
  }
  const report = { summary: summarize(docs), docs };
  writeFileSync(join(outDir, "size-probe.json"), `${JSON.stringify(report, null, 2)}\n`);
  const s = report.summary;
  console.log(`전체: 문서 ${s.docs}(SKIP ${s.skipped}) · 고칠 수 있는 줄 ${s.editable} · 크기 범위 거절 ${s.size} (${pct(s.sizeRate)}) · 계획 거절 ${s.plan} · 합 ${pct(s.refusedRate)}`);
  console.log(`  확장 전 규칙: 크기 거절 ${s.sizeBefore} (${pct(s.sizeBeforeRate)}) · 받음 ${s.ok}(그 가운데 줄 안 Td·TD ${s.movesAccepted}) · 그 밖 거절 ${s.other} (${pct(s.otherRate)})`);
  console.log(`  그 밖 거절 원인별(줄 수): ${JSON.stringify(Object.fromEntries(Object.entries(s.otherByCause).sort((a, b) => b[1] - a[1])))}`);
  console.log(`연산자별(줄 수): ${JSON.stringify(s.byOp)}`);
  console.log(`묶음별(줄 수): ${JSON.stringify(s.byCombo)} → verification-out/stage4b/size-probe.json`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const at = process.argv.indexOf("--child");
  if (at >= 0) await child(JSON.parse(process.argv[at + 1]));
  else await main();
}
