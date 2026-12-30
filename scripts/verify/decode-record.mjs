// 5단계 B2 과제 1b: 코퍼스 그림 풀개 기록과 지원 형식 문턱(계획 D2 — 풀개 확인 2/2).
// 대상: (a) B1 보고서(verification-out/stage5b1/redact-2026-12-28.json)의 막힌 영역이 일부만 걸친 쪽 수준 그림 +
//       (b) 코퍼스 전체에서 갈래(flate·dct·dct-cmyk·jpx·ccitt)마다 앞의 서른 그림(문서 차례·객체 번호 차례, 고유 스트림).
// 문서마다 자식(decode-record-child.mjs, CHILD_LIMITS)에서 풀고 그대로 다시 쓴 그림을 PDF.js·poppler 로 그려 화소 차를 잰다.
// Chrome 대조(wasm ↔ node JS 대체 표본 해시)는 decode-probe-worker.ts 로 따로 재어 chrome-hashes.json 에 두고 --summarize 로 합친다.
//
// 사용: caffeinate -i node scripts/verify/decode-record.mjs           (코퍼스 실행 — 무거운 검증, 혼자 돌린다)
//       node scripts/verify/decode-record.mjs --summarize             (기록 + chrome-hashes.json → 갈래별 판정 다시 셈)
// 결과: verification-out/stage5b2/decode-record.json, Chrome 입력 verification-out/stage5b2/decode-input/*.pdf (커밋하지 않는다)
// 표본은 믿지 않는 데이터다 — 읽고 그리기만 한다.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHILD_LIMITS as LIMITS, OUT, lastJsonLine, listTargets } from "./common.mjs";
import { popplerPageCount, requirePoppler } from "./poppler.mjs";
import { runWatched } from "./proc.mjs";
import { LOSSY_OVER_RATIO, branchOf, decodeVerdict, formatVerdicts, rowStats } from "./decode-verdict.mjs";

const CHILD = join(import.meta.dirname, "decode-record-child.mjs");
const DIR = join(OUT, "stage5b2");
const INPUT_DIR = join(DIR, "decode-input");
const RECORD = join(DIR, "decode-record.json");
const CHROME = join(DIR, "chrome-hashes.json");
const B1_REPORT = join(OUT, "stage5b1", "redact-2026-12-28.json");
export const FORMATS = ["flate", "dct", "dct-cmyk", "jpx", "ccitt"];
/** 판정 갈래(추가 1 — DCT 는 회색·RGB 를 따로) */
const BRANCHES = ["flate", "dct-gray", "dct-rgb", "dct-cmyk", "jpx", "ccitt"];
const PER_FORMAT = 30;
const CHROME_PER_FORMAT = 10;

/** B1 보고서의 막힌 영역 — 문서 이름 → [{ page(1부터), rect }] */
function blockedAreas() {
  const r = JSON.parse(readFileSync(B1_REPORT, "utf8"));
  const map = new Map();
  for (const d of r.docs) for (const p of d.picks ?? []) for (const a of p.areas) {
    if (a.open === false) map.set(d.name, [...(map.get(d.name) ?? []), { page: p.page, rect: a.rect }]);
  }
  return map;
}

async function recordOne(target, blocked, quota, inputQuota) {
  const work = mkdtempSync(join(tmpdir(), "modifypdf-decode-"));
  try {
    let pages = 1;
    try { pages = popplerPageCount(target.path, target.password); } catch { /* 자식이 판정 */ }
    const job = { path: target.path, password: target.password, name: target.name, workDir: work, inputDir: INPUT_DIR, quota, inputQuota, blocked };
    const run = await runWatched(process.execPath, [CHILD, JSON.stringify(job)], { timeoutMs: LIMITS.baseTimeoutMs + LIMITS.perPageMs * pages, rssLimitBytes: LIMITS.engineRss });
    const r = run.timedOut || run.rssExceeded ? { fail: run.timedOut ? "시간 초과" : "RSS 상한" } : (lastJsonLine(run.stdout) ?? { fail: `자식 출력 없음: ${run.stderr.trim().slice(-300)}` });
    return { ...r, rss: Math.max(run.maxRss, r.selfRss ?? 0) };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const median = (xs) => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const tally = (xs) => xs.reduce((m, x) => ({ ...m, [x]: (m[x] ?? 0) + 1 }), {});
const maxOf = (xs) => (xs.length === 0 ? null : Math.max(...xs));

/** 갈래별 요약(풀림·까닭·성분·깊이·시간·화소 차·Chrome 해시)과 판정 */
export function summarize(rows, chrome) {
  const byRef = new Map((chrome?.results ?? []).map((c) => [`${c.doc}|${c.ref}`, c]));
  const merged = rows.map((r) => {
    const c = byRef.get(`${r.doc}|${r.ref}`);
    const hashSame = c === undefined || !r.ok ? null : c.ok ? c.sampleSha256 === r.sampleSha256 : false;
    return { ...r, hashSame, chrome: c === undefined ? null : { ok: c.ok, ms: c.ms ?? null, error: c.error ?? null } };
  });
  const verdicts = formatVerdicts(merged, BRANCHES);
  const per = {};
  for (const f of [...BRANCHES, "jbig2", "unknown"]) {
    const list = merged.filter((r) => branchOf(r) === f);
    if (list.length === 0 && !BRANCHES.includes(f)) continue;
    const ok = list.filter((r) => r.ok);
    const measured = ok.filter((r) => rowStats(r) !== null);
    per[f] = {
      targets: list.length, setA: list.filter((r) => r.set !== "b").length, decoded: ok.length,
      reasons: tally(list.filter((r) => !r.ok).map((r) => r.reason)), comps: tally(ok.map((r) => r.comps)), bpc: tally(list.map((r) => r.bpc)),
      lossy: ok.filter((r) => r.lossy).length, depthChanged: ok.filter((r) => r.depthChanged).length,
      msMedian: median(ok.map((r) => r.ms)), msMax: maxOf(ok.map((r) => r.ms)),
      samples: measured.length, pdfjsDiffMax: maxOf(measured.map((r) => r.pdfjs.diff)), popplerMax: maxOf(measured.map((r) => r.poppler.max)),
      popplerMeanMax: maxOf(measured.map((r) => r.poppler.mean)), popplerOverRatioMax: maxOf(measured.map((r) => r.poppler.overRatio)),
      pdfjsFullDiffMax: maxOf(measured.filter((r) => r.pdfjsFull).map((r) => r.pdfjsFull.diff)), reduced: measured.filter((r) => r.pdfjsReducePower).length, notDrawn: measured.filter((r) => r.drawn === false).length,
      renderErrors: ok.filter((r) => r.renderError).length,
      chrome: { measured: list.filter((r) => r.hashSame !== null).length, same: list.filter((r) => r.hashSame === true).length },
      failedRows: measured.filter((r) => decodeVerdict(rowStats(r)) === "fail").map((r) => `${r.doc} ${r.ref}`),
      // 정책 개정: 큰 차 비율은 문턱이 아니지만 참고 선(0.1%)을 넘는 그림을 남긴다
      overLineRows: measured.filter((r) => r.poppler.overRatio > LOSSY_OVER_RATIO).map((r) => `${r.doc} ${r.ref} ${(r.poppler.overRatio * 100).toFixed(3)}%`),
      verdict: verdicts[f]?.verdict ?? "fail",
    };
  }
  return { per, rows: merged };
}

function printTable(per) {
  console.log("갈래 | 대상(a) | 풀림 | 실패 까닭 | 성분 | 깊이 | 표본 | 시간 중앙/최대 ms | PDF.js 다른 화소 최대 | poppler 최대/평균 최대/큰 차 비율 최대 | Chrome 같음 | 판정");
  for (const [f, s] of Object.entries(per)) {
    console.log([f, `${s.targets}(${s.setA})`, `${s.decoded}/${s.targets}`, JSON.stringify(s.reasons), JSON.stringify(s.comps), JSON.stringify(s.bpc), s.samples,
      `${s.msMedian ?? "-"}/${s.msMax ?? "-"}`, s.pdfjsDiffMax ?? "-", `${s.popplerMax ?? "-"}/${s.popplerMeanMax ?? "-"}/${s.popplerOverRatioMax ?? "-"}`, `${s.chrome.same}/${s.chrome.measured}`, s.verdict].join(" | "));
  }
}

async function run() {
  const started = Date.now();
  requirePoppler();
  mkdirSync(INPUT_DIR, { recursive: true });
  const blocked = blockedAreas();
  const quota = Object.fromEntries(FORMATS.map((f) => [f, PER_FORMAT]));
  const inputQuota = Object.fromEntries(FORMATS.map((f) => [f, CHROME_PER_FORMAT]));
  const rows = [], docs = [];
  const totals = {};
  const targets = listTargets(false);
  for (const [i, t] of targets.entries()) {
    const size = statSync(t.path).size;
    if (size > LIMITS.maxBytes) { docs.push({ name: t.name, skip: `크기 ${size}B > 한도` }); continue; }
    const r = await recordOne(t, blocked.get(t.name) ?? [], quota, inputQuota);
    for (const row of r.rows ?? []) {
      rows.push(row);
      if (row.set !== "a" && quota[row.format] > 0) quota[row.format]--;
      if (row.input && inputQuota[row.format] > 0) inputQuota[row.format]--;
    }
    for (const [k, v] of Object.entries(r.counts ?? {})) totals[k] = (totals[k] ?? 0) + v;
    docs.push({ name: t.name, rows: r.rows?.length ?? 0, partialRefs: r.partialRefs ?? null, fail: r.fail ?? null, rss: r.rss });
    console.log(`${i + 1}/${targets.length} ${t.name} … 그림 ${r.rows?.length ?? 0}${r.fail ? ` 실패: ${r.fail}` : ""}`);
  }
  const record = { elapsedMs: Date.now() - started, limits: LIMITS, maxRss: Math.max(0, ...docs.map((d) => d.rss ?? 0)), imageCounts: totals, docs, rows };
  writeFileSync(RECORD, JSON.stringify(record, null, 2));
  report(record);
}

function report(record) {
  const chrome = existsSync(CHROME) ? JSON.parse(readFileSync(CHROME, "utf8")) : null;
  const { per } = summarize(record.rows, chrome);
  printTable(per);
  console.log(`문서 ${record.docs.length} · 그림 ${record.rows.length} · 코퍼스 그림 수 ${JSON.stringify(record.imageCounts)} · ${(record.elapsedMs / 1000).toFixed(1)}초 · 최대 RSS ${(record.maxRss / 2 ** 20).toFixed(0)}MiB`);
  writeFileSync(join(DIR, "decode-summary.json"), JSON.stringify({ chrome: chrome === null ? null : { ...chrome, results: undefined }, per }, null, 2));
}

if (process.argv[1] === import.meta.filename) {
  const go = process.argv.includes("--summarize") ? async () => report(JSON.parse(readFileSync(RECORD, "utf8"))) : run;
  go().catch((e) => { console.error(`기록을 돌릴 수 없습니다: ${e instanceof Error ? e.stack : e}`); process.exitCode = 2; });
}
