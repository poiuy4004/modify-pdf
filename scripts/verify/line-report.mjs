// 4단계 A 검증(과제 15)의 판정 모음과 보고서(Markdown). verify-line-edits.mjs 가 쓴다. 꼴은 3단계 object-report.mjs 를 본떴다.
/** [열쇠, 제목, 통과 기준인가] — 통과 기준(1·2·3·4·5·6·7②·10)만 종료 코드에 든다 */
export const LINE_CRITERIA = [
  ["keep", "1 원점 유지의 자리(글자 하나)", true],
  ["twoSpans", "1 원점 유지의 자리(두 구간)", true],
  ["retype", "2 같은 글자로 되쓰기", true],
  ["erase", "3 지운 글", true],
  ["readable", "4 읽히는 글", true],
  ["screen", "5 화면 = 저장", true],
  ["others", "6 다른 쪽 불변", true],
  ["relayout", "7① 같은 글자 다시 치기(기록)", false],
  ["push", "7② 폭이 다른 글자 — 뒤 글자 밀기", true],
  ["lineEdits", "7③ 줄 단위 편집의 거절(기록)", false],
  ["unprinted", "8 찍힌 적 없는 글자(A — 기록)", false],
  ["crypt", "10 암호 문서 — 다시 암호로 열림", true],
  ["grouping", "12 줄 묶기(기록)", false],
];
/**
 * 4단계 B(과제 12)의 기준 — 같은 자식이 A 기준 뒤에 잰다. 통과 기준(종료 코드에 든다)은 1 B·3·4·5·6·10·크기 밀기(4 는 과제 12 수정 1 조정자 판정 —
 * 스펙 8.1-4). 굵게 자리는 기록 기준으로 두되 실패하면 보고서 실패 목록에 그대로 나온다
 */
export const B_CRITERIA = [
  ["bColor", "B 1 색만 — 원점·줄 밖 색·상자 밖 화소", true],
  ["bBold", "B 굵게 자리 — 원점·채움 색(기록)", false],
  ["bSize", "B 크기 밀기 — 첫 글자·다른 줄·밀린 끝", true],
  ["bOrphan", "B 3 닿지 않는 내용 없음(서식·바꾸기)", true],
  ["bReadable", "B 4 읽히는 글(서식·바꾸기 — PDF.js 글자층·앱 찾기·pdftotext, 쪽 밖 글자 뺌)", true],
  ["bScreen", "B 5 화면 = 저장(서식·바꾸기)", true],
  ["bOthers", "B 6 다른 쪽 불변(서식·바꾸기)", true],
  ["bCrypt", "B 10 암호 문서 — 색 편집 뒤 다시 암호로 열림", true],
  ["bReplace", "B 찾아 바꾸기 — 곳마다 판정(기록)", false],
  ["bFindDiff", "B 12 화면 찾기 셈 대 엔진 곳 셈(기록)", false],
  ["bRevert", "B N3 하나 빼면 함께 빠지는 편집(기록)", false],
];
export const B_PASS_KEYS = new Set(B_CRITERIA.filter(([, , p]) => p).map(([k]) => k));
/**
 * 4단계 C(과제 14)의 묶음 G. gA·gB 는 기준 8 시험 문서(glyph-child.mjs — 보고서의 문서 하나 "기준 8 시험 문서"로 싣는다), c* 는 표본 문서마다
 * (line-child-c.mjs — 찍히지 않은 글자를 대체 글꼴로 넣기). G-d(기준 4 의 pdftotext)는 cReadable 안에 든다
 */
export const C_CRITERIA = [
  ["gA", "C 8 가져온 글자 원점(G-a — 정답과 0.1pt, 다른 글자 0pt·밀기 0.1pt)", true],
  ["gB", "C 8 음성 대조(G-b — 다른 굵기·다른 글꼴 모두 reject)", true],
  ["cOrigins", "C G-c 1 대체 글꼴 넣기 — 편집 줄 밖 원점 0pt", true],
  ["cErase", "C G-c 3 지운 코드 횟수·닿지 않는 스트림 없음", true],
  ["cReadable", "C G-c 4 읽히는 글(PDF.js 글자층·앱 찾기·pdftotext — G-d)", true],
  ["cScreen", "C G-c 5 화면 = 저장", true],
  ["cOthers", "C G-c 6 다른 쪽 불변", true],
  ["cCrypt", "C 10 암호 문서 — 새 글자 편집 뒤 다시 암호로 열림", true],
  ["cAccept", "C G-c 고른 곳의 받아들임(기록)", false],
  ["cFallbackAll", "C glyph-missing 모두를 대체로 넣으면 받아지는 비율(기록)", false],
  ["cSize", "C 새 조각이 더한 파일 크기(기록 — 쪽마다 복사)", false],
];
export const C_PASS_KEYS = new Set(C_CRITERIA.filter(([, , p]) => p).map(([k]) => k));
const ALL_CRITERIA = [...LINE_CRITERIA, ...B_CRITERIA, ...C_CRITERIA];
const PASS_KEYS = new Set(ALL_CRITERIA.filter(([, , p]) => p).map(([k]) => k));
/**
 * 전역 하한(과제 12 수정 1): 스펙이 "한 건 이상"을 요구하는 기준(10 암호 — 8.1-10)과 B 의 통과 기준은 전체 실행에서 문서 하나 이상이 PASS 여야 한다.
 * 모두 NONE 이면 그 기준을 재지 못한 채 통과로 나오므로 실패로 친다. 일부 문서만 돌린 실행(--only)에는 걸지 않는다
 */
export const FLOOR_KEYS = Object.freeze(["crypt", ...B_PASS_KEYS, ...C_PASS_KEYS]);

/** 자식의 결과 → { status, reason } */
export function judgeLineDoc(r) {
  if (r.timedOut) return { status: "SKIP", reason: "시간 한도(돌리지 못함)" };
  if (r.rssExceeded) return { status: "SKIP", reason: "메모리 한도(돌리지 못함)" };
  if (r.fail) return { status: "FAIL", reason: r.fail };
  if (r.skip) return { status: "SKIP", reason: r.skip };
  const bad = Object.entries(r.criteria ?? {}).filter(([k, v]) => PASS_KEYS.has(k) && v.status === "FAIL");
  return bad.length ? { status: "FAIL", reason: bad.map(([k, v]) => `${k}: ${v.reason ?? "실패"}`).join(" | ") } : { status: "PASS", reason: null };
}

const BUCKET = { PASS: "pass", FAIL: "fail", RECORD: "record", NONE: "none" };

export function summarizeLines(docs, { floor = false } = {}) {
  const per = Object.fromEntries(ALL_CRITERIA.map(([k]) => {
    const row = { pass: 0, fail: 0, record: 0, none: 0, count: 0, failDocs: [] };
    for (const d of docs) {
      const c = d.criteria?.[k];
      if (!c) continue;
      row[BUCKET[c.status] ?? "none"]++;
      row.count += c.count ?? 0;
      if (c.status === "FAIL") row.failDocs.push(d.name);
    }
    return [k, row];
  }));
  const failures = docs.flatMap((d) => Object.entries(d.criteria ?? {}).filter(([k, v]) => PASS_KEYS.has(k) && v.status === "FAIL").flatMap(([k, v]) => (v.failures ?? []).map((f) => ({ doc: d.name, criterion: k, ...f }))));
  const count = (s) => docs.filter((d) => d.status === s).length;
  const floorFails = floor ? FLOOR_KEYS.filter((k) => (per[k]?.pass ?? 0) === 0) : [];
  return { docs: docs.length, pass: count("PASS"), fail: count("FAIL"), skip: count("SKIP"), per, failures, floorFails };
}

/** C 기록의 문서 합: G-c 받아들임(까닭별)·대체로 넣으면 받아지는 비율·새 조각 크기 */
export function cTotals(docs) {
  const t = { picked: 0, ok: 0, refusals: {}, unembedded: 0, missing: 0, after: 0, afterOk: 0, afterTags: {}, afterRefusals: {}, sizePages: 0, sizeBytes: 0 };
  const add = (to, from) => { for (const [k, n] of Object.entries(from ?? {})) to[k] = (to[k] ?? 0) + n; };
  for (const d of docs) {
    const a = d.criteria?.cAccept, f = d.criteria?.cFallbackAll, z = d.criteria?.cSize;
    if (a?.tally) { t.picked += a.tally.total; t.ok += a.tally.ok; add(t.refusals, a.tally.refusals); t.unembedded += a.unembedded ?? 0; }
    if (f?.status === "RECORD") { t.missing += f.glyphMissingBefore ?? 0; t.after += f.places ?? 0; t.afterOk += f.ok ?? 0; add(t.afterTags, f.tags); add(t.afterRefusals, f.refusals); }
    if (z?.status === "RECORD") { t.sizePages += z.pages ?? 0; t.sizeBytes += z.bytes ?? 0; }
  }
  return t;
}

export const linesExitCode = (s) => (s.fail > 0 || (s.floorFails?.length ?? 0) > 0 ? 1 : 0);

/** 판정(line-judge) 결과를 까닭별로: { total, ok, reasons: { 까닭: { count, ratio } }, blocks: { LineBlock 또는 "(쪽 수준)": 수 } } */
export function refusalTable(docs) {
  const t = { total: 0, ok: 0, reasons: {}, blocks: {} };
  for (const d of docs) {
    const j = d.judged;
    if (!j) continue;
    t.total += j.total;
    t.ok += j.ok;
    for (const [r, n] of Object.entries(j.refusals ?? {})) t.reasons[r] = { count: (t.reasons[r]?.count ?? 0) + n, ratio: 0 };
    for (const [b, n] of Object.entries(j.blocks ?? {})) { const key = b === "" ? "(쪽 수준)" : b; t.blocks[key] = (t.blocks[key] ?? 0) + n; }
  }
  for (const v of Object.values(t.reasons)) v.ratio = t.total ? Math.round((v.count / t.total) * 1e4) / 1e4 : 0;
  return t;
}

/** B 서식·바꾸기 판정의 셈(문서마다 judgedB = { 갈래: newStats 꼴 })을 갈래마다 더한다: { 갈래: { total, ok, reasons: { 까닭: { count, ratio } } } } */
export function refusalTableB(docs) {
  const out = {};
  for (const d of docs) {
    for (const [kind, j] of Object.entries(d.judgedB ?? {})) {
      const t = (out[kind] ??= { total: 0, ok: 0, reasons: {} });
      t.total += j.total;
      t.ok += j.ok;
      for (const [r, n] of Object.entries(j.refusals ?? {})) t.reasons[r] = { count: (t.reasons[r]?.count ?? 0) + n, ratio: 0 };
    }
  }
  for (const t of Object.values(out)) for (const v of Object.values(t.reasons)) v.ratio = t.total ? Math.round((v.count / t.total) * 1e4) / 1e4 : 0;
  return out;
}

const esc = (s) => String(s ?? "").replaceAll("|", "\\|").replaceAll("\n", " ");
const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(1)}%` : "—");

function criterionSection([k, label], s, docs) {
  const row = s.per[k];
  const lines = [`## ${label}`, "", `- 통과 ${row.pass} · 실패 ${row.fail} · 기록 ${row.record} · 표본 없음 ${row.none} · 건수 ${row.count}`];
  if (row.failDocs.length) lines.push(`- 실패 문서: ${row.failDocs.map(esc).join(", ")}`);
  const notes = docs.flatMap((d) => (d.criteria?.[k]?.note ? [`  - ${esc(d.name)}: ${esc(d.criteria[k].note)}`] : []));
  if (notes.length) lines.push("- 문서별 기록:", ...notes.slice(0, 80));
  return [...lines, ""];
}

function refusalLines(t) {
  const rows = Object.entries(t.reasons).sort((a, b) => b[1].count - a[1].count).map(([r, v]) => `| ${r} | ${v.count} | ${pct(v.count, t.total)} |`);
  const blocks = Object.entries(t.blocks).sort((a, b) => b[1] - a[1]).map(([b, n]) => `| blocked: ${esc(b)} | ${n} | ${pct(n, t.total)} |`);
  return [`판정 ${t.total} · 받음 ${t.ok}(${pct(t.ok, t.total)})`, "", "| 까닭 | 건수 | 비율 |", "|---|---|---|", ...rows, ...blocks, ""];
}

function refusalLinesB(t) {
  const rows = Object.entries(t ?? {}).flatMap(([kind, v]) => [
    `| ${kind} | 받음 | ${v.ok} | ${pct(v.ok, v.total)} |`,
    ...Object.entries(v.reasons).sort((a, b) => b[1].count - a[1].count).map(([r, x]) => `| ${kind} | ${esc(r)} | ${x.count} | ${pct(x.count, v.total)} |`),
  ]);
  return ["| 갈래 | 까닭 | 건수 | 비율 |", "|---|---|---|---|", ...rows, ""];
}

function docTable(docs, criteria = LINE_CRITERIA) {
  const keys = criteria.map(([k]) => k);
  const head = `| 문서 | 쪽 | ${keys.join(" | ")} | 판정 | 이유 |`;
  const cell = (c) => (c ? `${c.status === "PASS" ? "통과" : c.status === "FAIL" ? "**실패**" : c.status === "RECORD" ? "기록" : "—"}${c.count ? ` ${c.count}` : ""}` : "—");
  return [head, `|${"---|".repeat(keys.length + 4)}`, ...docs.map((d) => `| ${esc(d.name)} | ${d.pageCount ?? "—"} | ${keys.map((k) => cell(d.criteria?.[k])).join(" | ")} | ${d.status} | ${esc(d.reason).slice(0, 200)} |`)].join("\n");
}

export function linesMarkdown(report) {
  const s = report.summary;
  const out = [
    `# 4단계 A·B·C 글 편집·서식·찾아 바꾸기·새 글자 검증 ${report.date}${report.only ? " (--only)" : ""}`,
    "",
    `- 문서 ${s.docs}: 통과 ${s.pass} · 실패 ${s.fail} · 돌리지 못함(SKIP) ${s.skip} · 종료 코드 ${report.exitCode} · ${Math.round(report.elapsedMs / 1000)}초 · 자식 RSS 최대 ${Math.round((report.maxRss ?? 0) / 2 ** 20)}MiB`,
    ...(s.floorFails?.length ? ["", `- **전역 하한 실패: ${s.floorFails.join(", ")}** — 어느 문서에서도 PASS 가 없다(재지 못한 채 통과로 나오지 않게)`] : []),
    "",
    ...LINE_CRITERIA.flatMap((c) => criterionSection(c, s, report.docs)),
    ...B_CRITERIA.flatMap((c) => criterionSection(c, s, report.docs)),
    ...C_CRITERIA.flatMap((c) => criterionSection(c, s, report.docs)),
    "## C 기록의 합",
    "",
    "```json",
    JSON.stringify(report.cTotals ?? {}, null, 2),
    "```",
    "",
    "## B 서식 판정의 거절 — 갈래·까닭별",
    "",
    ...refusalLinesB(report.refusalsB),
    "## 판정의 거절 — 까닭별(7③ 포함, 고른 모든 편집)",
    "",
    ...refusalLines(report.refusals),
    "## 실패 목록",
    "",
    ...(s.failures.length ? s.failures.slice(0, 200).map((f) => `- ${esc(f.doc)} · ${f.criterion} · 쪽 ${f.page ?? "—"} · 줄 ${f.line ?? "—"} · ${esc(f.reason)}`) : ["없음"]),
    "",
    "## 그 밖의 측정",
    "",
    "```json",
    JSON.stringify(report.extra ?? {}, null, 2).slice(0, 20000),
    "```",
    "",
    "## 문서별",
    "",
    docTable(report.docs),
    "",
    "## 문서별(B)",
    "",
    docTable(report.docs, B_CRITERIA),
    "",
    "## 문서별(C)",
    "",
    docTable(report.docs, C_CRITERIA),
    "",
  ];
  return out.join("\n");
}
