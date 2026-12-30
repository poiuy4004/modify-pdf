// 판정 경로 재측정 — 4단계 C 과제 2 의 문(계획 D3, 개정 1). 선행 측정 M3 의 대조 쌍(spike/out/exp4/m3/judge.json — 자료로 읽기만 한다)을
// 제품 판정 길(엔진 조각·폭 표 + 판정 워커 모듈의 PDF.js 글자표 — 자식을 플래그 없이, 모듈이 스스로 Float16Array 를 지운다)로 다시 판정해
// 선행 측정 R2 와 견주고, 같은 글자를 선행 측정 꼴의 길(자식 --no-js-float16array)과 견준다.
// 판정은 judge-reader-report.mjs 의 gateVerdict 가 기계적으로 한다: ⓪ 표본 ⓐ 판정 같음 ⓑ 두 길 거리·Float32 · 판정 가능 행 95%. summary.md 첫 줄이 "문: …".
//
// 사용: node scripts/measure/judge-reader.mjs [--out verification-out/judge-reader]
// 이 PC 를 지키는 규칙: 혼자 돌린다(다른 무거운 검증과 함께 돌리지 않는다). 문서마다 자식 둘(엔진·PDF.js)을 차례로, CHILD_LIMITS(시간·RSS) 안에서.
// PDF.js 자식은 --no-js-float16array(선행 측정과 같은 Float32 경로). 출력에는 파일 이름만 남긴다(절대 경로·계정 이름을 적지 않는다).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { CHILD_LIMITS, ROOT, lastJsonLine } from "../verify/common.mjs";
import { runWatched } from "../verify/proc.mjs";
import { pathFromDrawOps } from "../../src/judge/pdf-glyph-table.ts";
import { compareRow, distribution, gateVerdict, GATE_GROUPS, groupTable, summaryMarkdown, twoPathDistance } from "./judge-reader-report.mjs";

const CHILD = join(import.meta.dirname, "judge-reader-child.mjs");
const JUDGE = join(ROOT, "spike/out/exp4/m3/judge.json");
const TIMEOUT = CHILD_LIMITS.baseTimeoutMs + CHILD_LIMITS.perPageMs * 5;

/** judge.json 의 파일 자리(절대 경로 또는 ~/…)를 이 PC 의 경로로 */
const localPath = (f) => (typeof f === "string" && f.startsWith("~/") ? join(homedir(), f.slice(2)) : f);

async function child(args, job) {
  const run = await runWatched(process.execPath, [...args, CHILD, JSON.stringify(job)], { timeoutMs: TIMEOUT, rssLimitBytes: CHILD_LIMITS.engineRss });
  const r = run.timedOut || run.rssExceeded ? { error: run.timedOut ? "시간 초과" : "RSS 상한" } : (lastJsonLine(run.stdout) ?? { error: `출력 없음: ${run.stderr.trim().slice(-200)}` });
  return { ...r, rss: Math.max(run.maxRss, r.selfRss ?? 0) };
}

/** 문서 하나: 제품 길 자식 → 선행 측정 꼴 자식. 행 결과와 글자마다 두 길 거리 */
async function measureDoc(doc) {
  const pdf = resolve(ROOT, doc.pdf);
  const rowsJob = doc.rows.map((r) => ({ file: localPath(r.file), label: r.label, faceGlyphs: r.faceGlyphs }));
  if (!existsSync(pdf) || statSync(pdf).size > CHILD_LIMITS.maxBytes) return { error: "문서를 열 수 없음", rows: [], distances: [] };
  const t0 = Date.now();
  const engine = await child([], { mode: "product", pdf, name: doc.pdfFont.name, rows: rowsJob });
  const pdfjs = await child(["--no-js-float16array"], { mode: "pdfjs", pdf, name: doc.pdfFont.name });
  const distances = [], unmatched = [];
  for (const g of engine.glyphs ?? []) {
    const ops = pdfjs.glyphs?.[g.code];
    // 짝 없는 코드는 빼지 않고 ∞ 로 센다(검토 수정 1 — ⓑ 를 좁히지 않는다)
    if (ops === undefined) { unmatched.push(g.code); distances.push({ code: g.code, text: g.text, d: Infinity }); continue; }
    distances.push({ code: g.code, text: g.text, d: twoPathDistance(g.path, ops === null ? null : pathFromDrawOps(ops)) });
  }
  return { engine, pdfjs, distances, unmatched, ms: Date.now() - t0 };
}

/** 문서의 행들을 문 판정 꼴로 */
function rowsOf(doc, m) {
  return doc.rows.map((r, i) => {
    const e = m.engine?.rows?.[i];
    const status = m.engine?.error || m.error ? "error" : (e?.status ?? "error");
    return { doc: doc.id, group: r.group, file: basename(localPath(r.file)), label: r.label, status, recorded: r.R2.verdict, now: e?.verdict ?? null, why: e?.why ?? e?.error ?? m.engine?.error ?? "", diag: e?.diag ?? [], faceGlyphs: e?.faceGlyphs, stats: e };
  });
}

const mib = (b) => (b ? `${(b / 2 ** 20).toFixed(0)}MiB` : "—");

function notesOf(measured, started) {
  const docs = measured.map((x) => x.m);
  const rss = Math.max(0, ...docs.flatMap((m) => [m.engine?.rss ?? 0, m.pdfjs?.rss ?? 0]));
  const caps = docs.reduce((a, m) => ({ sample: a.sample + (m.engine?.caps?.sample ?? 0), cand: a.cand + (m.engine?.caps?.cand ?? 0), maxSample: Math.max(a.maxSample, m.engine?.caps?.maxSample ?? 0), maxCand: Math.max(a.maxCand, m.engine?.caps?.maxCand ?? 0) }), { sample: 0, cand: 0, maxSample: 0, maxCand: 0 });
  const arrays = [...new Set(docs.map((m) => m.pdfjs?.arrayType).filter(Boolean))];
  return [
    `걸린 시간 ${Math.round((Date.now() - started) / 1000)}초, 자식 최대 RSS ${(rss / 2 ** 20).toFixed(0)}MiB`,
    `점 수 상한(OUTLINE_MAX_POINTS) 걸린 글리프: 조각 ${caps.sample}, 후보 대응 글리프 ${caps.cand} (0.5‰ 표본 점 최대 — 조각 ${caps.maxSample}, 후보 ${caps.maxCand})`,
    `선행 측정 꼴 길의 경로 배열 꼴: ${arrays.join(", ") || "—"}`,
    `제품 길 글자 가운데 선행 측정 꼴 길에 없는 코드: ${docs.reduce((n, m) => n + (m.unmatched?.length ?? 0), 0)}`,
    `제품 길 경로 모름(null) 글자: ${docs.reduce((n, m) => n + (m.engine?.glyphs ?? []).filter((g) => g.path === null).length, 0)}`,
    ...measured.filter(({ m }) => m.engine?.error || m.pdfjs?.error || m.error).map(({ doc, m }) => `${doc.id}: ${m.error ?? m.engine?.error ?? m.pdfjs?.error}`),
    ...measured.map(({ doc, m }) => `${doc.id}: 조각 ${m.engine?.slot?.kind ?? "—"} 판정 가능 ${m.engine?.slot?.judgeable ?? "—"}, 폭 표 ${m.engine?.widthCount ?? "—"}, 글자 ${m.engine?.glyphs?.length ?? 0}, 폭 맞음 ${m.engine?.agree ?? "—"}/${m.engine?.total ?? "—"}${m.engine?.why ? ` (unknown: ${m.engine.why})` : ""}, 같은 이름 사전 ${m.engine?.sameName ?? 0}, 글자표 ${m.engine?.sampleMs ?? "—"}ms, 문서 ${m.ms ?? "—"}ms, RSS 제품 ${mib(m.engine?.rss)}(글자표까지 ${mib(m.engine?.rssTable)}) / 선행 꼴 ${mib(m.pdfjs?.rss)}`),
  ];
}

async function main() {
  const started = Date.now();
  const outArg = process.argv.indexOf("--out");
  const outDir = resolve(ROOT, outArg > 0 ? process.argv[outArg + 1] : "verification-out/judge-reader");
  mkdirSync(outDir, { recursive: true });
  const judge = JSON.parse(readFileSync(JUDGE, "utf8"));
  const measured = [];
  for (const doc of judge.docs) {
    process.stderr.write(`${doc.id} …\n`);
    measured.push({ doc, m: await measureDoc(doc) });
  }
  const rows = measured.flatMap(({ doc, m }) => rowsOf(doc, m));
  const inScope = new Set(rows.filter((r) => r.status === "ok" && GATE_GROUPS.includes(r.group)).map((r) => r.doc));
  const glyphs = measured.filter(({ doc }) => inScope.has(doc.id)).flatMap(({ doc, m }) => m.distances.map((x) => ({ doc: doc.id, ...x })));
  const arrays = measured.reduce((a, { m }) => ({ float16: a.float16 + (m.engine?.float16 ?? 0), float32: a.float32 + (m.engine?.float32 ?? 0) }), { float16: 0, float32: 0 });
  const hadFloat16 = measured.map(({ m }) => m.engine?.hadFloat16 ?? null);
  const gate = gateVerdict(rows, glyphs.map((g) => g.d), arrays, hadFloat16);
  const changed = rows.map((r) => ({ ...r, ...compareRow(r) })).filter((r) => r.equal === false).map((r) => ({ doc: r.doc, group: r.group, file: r.file, label: r.label, note: r.note, breach: r.breach, why: `${r.why}${r.diag.length ? ` · 글자 ${r.diag.map((d) => `${d.key}(폭 ${d.wd}, 윤곽 ${d.d}‰)`).join(", ")}` : ""}` }));
  const far = glyphs.filter((g) => !(g.d <= 0.5)).map((g) => ({ ...g, d: Number.isFinite(g.d) ? g.d : "Infinity" }));
  const summary = { gate, groups: groupTable(rows), distances: distribution(glyphs.map((g) => g.d)), changed, notes: notesOf(measured, started), far, rows: rows.map(({ stats, ...r }) => ({ ...r, compared: stats?.compared, rescued: stats?.rescued, outlineMax: stats?.outlineMax })) };
  writeFileSync(join(outDir, "summary.json"), `${JSON.stringify({ ...summary, distances: { ...summary.distances, max: Number.isFinite(summary.distances.max) ? summary.distances.max : "Infinity" } }, null, 1)}\n`);
  writeFileSync(join(outDir, "summary.md"), summaryMarkdown(summary));
  process.stdout.write(`문: ${gate.verdict}\n`);
}

await main();
